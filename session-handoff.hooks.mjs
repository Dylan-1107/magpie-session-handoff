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
import { mkdirSync, readFileSync, appendFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { hasTools, opensTurn, firstWords, firstUserText, lastUserTurn, inputTokens } from "./turn.mjs";
import { modelWatched, bareModel, assess, pressureBlock, rank } from "./pressure.mjs";
import { atomicJSON, commands, effectiveOptions, stateFile, updateCommands, workDir } from "./storage.mjs";

const isObj = (v) => v !== null && typeof v === "object";
const sha = (s) => createHash("sha1").update(s).digest("hex").slice(0, 12);

const store = new Map(); // key -> conversation state
const baseLatest = new Map(); // base -> most recent key
let loaded = false;
let dirty = false;

function statePath(o) {
  return stateFile(o);
}

function ensureLoaded(o) {
  if (loaded) return;
  loaded = true;
  try {
    const raw = readFileSync(statePath(o), "utf8");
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

function flush(o) {
  if (!dirty) return;
  dirty = false;
  try {
    const cutoff = Date.now() - 48 * 3600 * 1000;
    const rows = [...store.values()]
      .filter((st) => (st.updatedAt ?? 0) >= cutoff)
      .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
      .slice(0, 500);
    const path = statePath(o);
    mkdirSync(dirname(path), { recursive: true });
    atomicJSON(path, rows);
  } catch {
    // A lost state file only loses counts, never a request.
  }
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

export async function onRequest(body, ctx = {}) {
  let o;
  try {
    if (!isObj(body)) return undefined;
    o = effectiveOptions(ctx.options);
    if (!o.enabled) return undefined;
    const protocol = ctx.protocol ?? detectProtocol(body);
    const model = bareModel(ctx.model ?? body.model ?? "");
    if (!modelWatched(model, o)) return undefined;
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

    const command = commands(o)[key];
    let st = store.get(key);
    if (command?.action === "mute" || command?.action === "handled") {
      if (st) { st.status = command.action === "handled" ? "handled" : "muted"; dirty = true; }
      return undefined;
    }
    if (!st) {
      st = {
        key,
        base,
        turns: 0,
        steps: 0,
        lastInputTokens: 0,
        model,
        cwd: ctx.cwd ?? "",
        title: "",
        agent: ctx.agent ?? "",
        status: "active",
        lastInjectedRank: 0,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      store.set(key, st);
    }
    const title = firstUserText(body, protocol).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    if (!st.title && title) st.title = [...title].slice(0, 80).join("");
    if (ctx.agent) st.agent = ctx.agent;
    if (ctx.cwd) st.cwd = ctx.cwd;
    st.status = "active";
    st.steps += 1;
    const opens = opensTurn(body, protocol);
    if (opens) st.turns += 1;
    if (model) st.model = model;
    st.updatedAt = Date.now();
    dirty = true;
    if (ctx.state) ctx.state.sessionHandoff = { key };

    const force = command?.action === "force" && !command.consumedAt;
    const a = assess(st, o);
    if (force) a.level = "urgent";
    st.level = a.level;
    st.ratio = a.ratio;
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
      return undefined;
    }
    turn.append("\n\n" + pressureBlock(st, a, o));
    st.lastInjectedRank = r;
    try {
      mkdirSync(workDir(o), { recursive: true });
      appendFileSync(join(workDir(o), "events.jsonl"), JSON.stringify({
        ts: Date.now(), key, level: a.level, steps: st.steps, turns: st.turns, ratio: a.ratio, kind: "inject",
      }) + "\n", { mode: 0o600 });
    } catch {}
    if (force) {
      try {
        updateCommands(o, (all) => {
          if (all[key]?.action === "force" && all[key].updatedAt === command.updatedAt)
            all[key] = { ...all[key], consumedAt: Date.now() };
        });
      } catch {}
    }
    debug(o, { key, model: st.model, level: a.level, steps: st.steps, turns: st.turns, ratio: a.ratio });
    return clone;
  } catch {
    return undefined;
  } finally {
    if (o) flush(o);
  }
}

export async function onResponse(reply, ctx = {}) {
  try {
    const key = ctx.state?.sessionHandoff?.key;
    if (!key) return undefined;
    const st = store.get(key);
    if (!st) return undefined;
    const protocol = ctx.protocol ?? "chat";
    const tokens = inputTokens(reply, protocol);
    if (tokens > 0) st.lastInputTokens = tokens;
    st.updatedAt = Date.now();
    dirty = true;
    const o = effectiveOptions(ctx.options);
    const a = assess(st, o);
    st.ratio = a.ratio;
    st.level = a.level;
    flush(o);
  } catch {
    // Observation only; never disturb the reply.
  }
  return undefined;
}
