// magpie-session-handoff: pressure-aware session handoff for the Magpie
// gateway. Watches every agent conversation that passes through the
// gateway, counts its turns / steps / context usage, and — once the
// conversation nears the upstream session cap — appends a
// <session-pressure> block to the current user turn so the model itself
// writes a handoff document at its next durable checkpoint and announces
// it. A fresh session (opened by the user, or by the fleet dispatcher)
// then takes over from that document.
//
// Concept and pressure model ported from dsh-handoff-session
// (BlueOcean3214, MIT), which does the same job inside DeepSeek Harness;
// this plugin moves the watching to the gateway, so every client that
// routes through Magpie — DSH, Codex, Claude Code, ZCode — is covered,
// including conversations the user drives by hand.
//
// Hard rules, borrowed from the fleet notify hook's discipline:
// nothing here throws, and a failure anywhere means the request passes
// through untouched. Counting is best-effort; injection is opt-in per
// model via the `models` option, and models not on the list see no
// change at all.

import { createHash } from "node:crypto";
import {
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
  appendFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

import { hasTools, opensTurn, firstWords, firstUserText, lastUserTurn, inputTokens } from "./turn.mjs";
import { resolveOptions, modelWatched, bareModel, assess, pressureBlock, rank } from "./pressure.mjs";

const isObj = (v) => v !== null && typeof v === "object";
const sha = (s) => createHash("sha1").update(s).digest("hex").slice(0, 12);

const store = new Map(); // key -> conversation state
const baseLatest = new Map(); // base -> most recent key
const knownCwds = new Set(); // working directories seen, for the document list
let loadedPath = "";
let dirty = false;
let adminOptions = null;

const SAMPLE_GAP_MS = 10 * 1000; // one curve sample per session per 10s
const TITLE_MAX = 80;

function statePath(o) {
  if (o.statePath) return o.statePath;
  return join(homedir(), ".config", "magpie", "plugin-work", "session-handoff", "state.json");
}

function sidePath(o, name) {
  return join(dirname(statePath(o)), name);
}

function ensureLoaded(o) {
  const path = statePath(o);
  if (loadedPath === path) return;
  loadedPath = path;
  store.clear();
  baseLatest.clear();
  knownCwds.clear();
  try {
    const rows = JSON.parse(readFileSync(sidePath(o, "cwds.json"), "utf8"));
    if (Array.isArray(rows)) for (const cwd of rows) if (typeof cwd === "string" && cwd) knownCwds.add(cwd);
  } catch {}
  try {
    const raw = readFileSync(path, "utf8");
    const rows = JSON.parse(raw);
    if (Array.isArray(rows)) {
      for (const st of rows) {
        if (isObj(st) && typeof st.key === "string") {
          store.set(st.key, st);
          if (typeof st.base === "string") baseLatest.set(st.base, st.key);
        }
      }
    }
  } catch {
    // No state yet, or unreadable: start empty. Counting restarts, the
    // gateway never breaks.
  }
}

function writeAtomic(path, text) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, text);
  try {
    renameSync(tmp, path);
  } catch {
    writeFileSync(path, text);
  }
}

// The document view keeps every working directory ever watched, not only
// the sessions still in state.json: a handoff written three days ago is
// still a document on this computer.
function rememberCwd(o, cwd) {
  if (!cwd || knownCwds.has(cwd)) return;
  knownCwds.add(cwd);
  try {
    writeAtomic(sidePath(o, "cwds.json"), JSON.stringify([...knownCwds].slice(-200)));
  } catch {}
}

function flush(o) {
  if (!dirty) return;
  dirty = false;
  try {
    const cutoff = Date.now() - 48 * 3600 * 1000;
    const rows = [...store.values()]
      .filter((st) => (st.updatedAt ?? 0) >= cutoff)
      .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
      .slice(0, 500);
    writeAtomic(statePath(o), JSON.stringify(rows));
  } catch {
    // A lost state file only loses counts, never a request.
  }
}

function appendJSONL(path, entry) {
  try {
    mkdirSync(dirname(path), { recursive: true });
    appendFileSync(path, JSON.stringify(entry) + "\n");
  } catch {}
}

function appendEvent(o, st, kind, extra = {}) {
  appendJSONL(sidePath(o, "events.jsonl"), {
    ts: Date.now(),
    key: st.key,
    level: st.level ?? "low",
    steps: st.steps ?? 0,
    turns: st.turns ?? 0,
    ratio: st.ratio ?? 0,
    kind,
    ...extra,
  });
}

// One point on the session's pressure curve. Written at most once each
// 10 seconds, and at once when the level changes, so a day-long
// conversation stays a few hundred points rather than one per request.
function maybeSample(o, st) {
  const now = Date.now();
  const last = st.lastSampleAt ?? 0;
  if (last && now - last < SAMPLE_GAP_MS && st.sampleLevel === st.level) return;
  st.lastSampleAt = now;
  st.sampleLevel = st.level;
  appendJSONL(sidePath(o, "samples.jsonl"), {
    ts: now,
    key: st.key,
    steps: st.steps ?? 0,
    turns: st.turns ?? 0,
    ratio: st.ratio ?? 0,
    level: st.level ?? "low",
  });
}

function debug(o, entry) {
  if (!o.debugLog) return;
  try {
    mkdirSync(dirname(o.debugLog), { recursive: true });
    appendFileSync(o.debugLog, JSON.stringify({ ts: new Date().toISOString(), ...entry }) + "\n");
  } catch {}
}

function detectProtocol(body) {
  if (Array.isArray(body.contents)) return "gemini";
  if (body.input !== undefined) return "responses";
  if (body.system !== undefined && Array.isArray(body.messages)) return "anthropic";
  return "chat";
}

// titleOf: the first user message, flattened to one line, at most 80
// characters. This is what the 会话 page shows, so it must be the user's
// words rather than a thread id or a tool result.
function titleOf(body, protocol) {
  const text = firstUserText(body, protocol)
    .replace(/\s+/g, " ")
    .replace(/^[#>*\-\s]+/, "")
    .trim();
  const chars = Array.from(text);
  return chars.length > TITLE_MAX ? chars.slice(0, TITLE_MAX).join("") : text;
}

function statusOf(st) {
  return st.status === "muted" || st.status === "handled" ? st.status : "active";
}

export async function onRequest(body, ctx = {}) {
  try {
    if (!isObj(body)) return undefined;
    const o = resolveOptions(ctx.options);
    if (!o.enabled) return undefined;
    const protocol = ctx.protocol ?? detectProtocol(body);
    const fullModel = String(ctx.model ?? body.model ?? "");
    const model = bareModel(fullModel);
    if (!modelWatched(fullModel || model, o)) return undefined;
    if (!hasTools(body, protocol)) return undefined;

    const base = ctx.session
      ? `s:${ctx.session}`
      : ctx.agent || ctx.cwd
        ? `a:${ctx.agent ?? ""}|${ctx.cwd ?? ""}`
        : "";
    if (!base) return undefined;

    ensureLoaded(o);
    const first = firstWords(body, protocol);
    let key;
    if (first) {
      key = `${base}#${sha(first)}`;
      baseLatest.set(base, key);
    } else {
      key = baseLatest.get(base) ?? `${base}#`;
    }

    let st = store.get(key);
    if (!st) {
      st = {
        key,
        base,
        turns: 0,
        steps: 0,
        lastInputTokens: 0,
        model,
        modelId: fullModel,
        agent: ctx.agent ?? "",
        cwd: ctx.cwd ?? "",
        title: titleOf(body, protocol),
        status: "active",
        force: false,
        level: "low",
        ratio: 0,
        lastInjectedRank: 0,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      store.set(key, st);
    }
    rememberCwd(o, ctx.cwd);

    // Muted and handled sessions are visible in the page but do nothing:
    // no request counted, no turn opened, no block injected.
    if (statusOf(st) !== "active") {
      st.lastSeenAt = Date.now();
      return undefined;
    }

    st.steps += 1;
    const opens = opensTurn(body, protocol);
    if (opens) st.turns += 1;
    if (model) st.model = model;
    if (fullModel) st.modelId = fullModel;
    if (ctx.agent) st.agent = ctx.agent;
    if (ctx.cwd) st.cwd = ctx.cwd;
    if (!st.title) st.title = titleOf(body, protocol);
    st.updatedAt = Date.now();
    dirty = true;
    if (ctx.state) ctx.state.sessionHandoff = { key };

    let a = assess(st, o);
    const forced = st.force === true;
    if (forced) a = { ...a, level: "urgent" };
    st.level = a.level;
    st.ratio = a.ratio;
    maybeSample(o, st);
    if (a.level === "low") return undefined;
    const r = rank(a.level);
    // Inject on EVERY request once the level is at watch or above. The
    // client owns the conversation history and resends its own clean
    // copy each time, so a block appended to one request does not ride
    // along in later ones — it must be re-appended (with fresh numbers)
    // to every request, exactly like the original DSH plugin does. The
    // contains-guard below still protects clients that do persist a
    // gateway-modified history.

    let clone;
    try {
      clone = structuredClone(body);
    } catch {
      return undefined;
    }
    const turn = lastUserTurn(clone, protocol);
    if (!turn) return undefined;
    if (turn.text.includes("<session-pressure")) {
      st.lastInjectedRank = r;
      if (forced) {
        st.force = false;
        st.forceConsumedAt = Date.now();
        appendEvent(o, st, "force-consumed");
      }
      return undefined;
    }
    turn.append("\n\n" + pressureBlock(st, a, o));
    st.lastInjectedRank = r;
    if (forced) {
      st.force = false;
      st.forceConsumedAt = Date.now();
    }
    appendEvent(o, st, forced ? "force" : "inject");
    debug(o, { key, model: st.model, level: a.level, steps: st.steps, turns: st.turns, ratio: a.ratio });
    return clone;
  } catch {
    return undefined;
  }
}

export async function onResponse(reply, ctx = {}) {
  try {
    const key = ctx.state?.sessionHandoff?.key;
    if (!key) return undefined;
    const st = store.get(key);
    if (!st) return undefined;
    if (statusOf(st) !== "active") return undefined;
    const o = resolveOptions(ctx.options);
    const protocol = ctx.protocol ?? "chat";
    const tokens = inputTokens(reply, protocol);
    if (tokens > 0) st.lastInputTokens = tokens;
    const a = assess(st, o);
    st.level = a.level;
    st.ratio = a.ratio;
    st.updatedAt = Date.now();
    maybeSample(o, st);
    dirty = true;
    flush(o);
  } catch {
    // Observation only; never disturb the reply.
  }
  return undefined;
}

// ---- commands from the page ------------------------------------------------
// The page's service and these hooks share one Bun host process, so the
// service calls these functions directly (ESM caches this module once).
// mute/handled stop counting and injection; force asks for one urgent
// block on the session's next eligible request and is marked consumed.

export function adminInit(rawOptions = {}) {
  adminOptions = resolveOptions(rawOptions);
  ensureLoaded(adminOptions);
  return adminOptions;
}

export function adminAction(key, action, rawOptions) {
  try {
    const o = rawOptions ? resolveOptions(rawOptions) : adminOptions ?? resolveOptions({});
    adminOptions = o;
    ensureLoaded(o);
    const st = store.get(key);
    if (!st) return { ok: false, error: "unknown session" };
    const now = Date.now();
    switch (action) {
      case "force":
        if (statusOf(st) !== "active") return { ok: false, error: "session is not active" };
        st.force = true;
        st.forceAt = now;
        break;
      case "mute":
        st.status = "muted";
        st.force = false;
        st.mutedAt = now;
        break;
      case "handled":
        st.status = "handled";
        st.force = false;
        st.handledAt = now;
        break;
      case "resume":
      case "unmute":
      case "unhandle":
        st.status = "active";
        st.resumedAt = now;
        break;
      default:
        return { ok: false, error: "unknown action" };
    }
    st.updatedAt = now;
    dirty = true;
    st.level = st.level ?? "low";
    appendEvent(o, st, action);
    flush(o);
    return { ok: true, key, action, status: statusOf(st), force: st.force === true };
  } catch (e) {
    return { ok: false, error: String(e?.message ?? e) };
  }
}

export function adminSnapshot() {
  return [...store.values()];
}
