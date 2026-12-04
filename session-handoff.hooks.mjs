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

import { hasTools, opensTurn, firstWords, firstUserTitle, lastUserTurn, inputTokens } from "./turn.mjs";
import { resolveOptions, modelWatched, bareModel, assess, pressureBlock, rank } from "./pressure.mjs";
import { paths, readJSON, atomicJSON } from './lib/storage.mjs';

const isObj = (v) => v !== null && typeof v === "object";
const sha = (s) => createHash("sha1").update(s).digest("hex").slice(0, 12);

const store = new Map(); // key -> conversation state
const baseLatest = new Map(); // base -> most recent key
let loaded = false;
let dirty = false;

function statePath(o) {
  return paths(o).state;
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
    atomicJSON(statePath(o), rows);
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

function event(o, entry) {
  try {
    const file = paths(o).events;
    mkdirSync(dirname(file), { recursive: true });
    appendFileSync(file, JSON.stringify({ at: Date.now(), type: 'injection', ...entry }) + '\n', { mode: 0o600 });
  } catch { /* 事件留档失败不能阻断请求。 */ }
}

function sample(st, o) {
  const a = assess(st, o);
  const samples = st.samples ||= [];
  const row = { at: Date.now(), steps: st.steps, turns: st.turns, ratio: a.ratio, level: a.level };
  if (samples.at(-1)?.steps === st.steps) samples[samples.length - 1] = row;
  else samples.push(row);
  st.samples = samples.slice(-120);
}

function detectProtocol(body) {
  if (Array.isArray(body.contents)) return "gemini";
  if (body.input !== undefined) return "responses";
  if (body.system !== undefined && Array.isArray(body.messages)) return "anthropic";
  return "chat";
}

export async function onRequest(body, ctx = {}) {
  try {
    if (!isObj(body)) return undefined;
    const o = resolveOptions(ctx.options);
    if (!o.enabled) return undefined;
    const protocol = ctx.protocol ?? detectProtocol(body);
    const modelId = ctx.model ?? body.model ?? '';
    const model = bareModel(modelId);
    if (!modelWatched(modelId, o)) return undefined;
    if (!hasTools(body, protocol)) return undefined;

    const base = ctx.session
      ? `s:${ctx.session}`
      : ctx.agent || ctx.cwd
        ? `a:${ctx.agent ?? ""}|${ctx.cwd ?? ""}`
        : "";
    if (!base) return undefined;

    ensureLoaded(o);
    // 目录由页面服务读取；钩子只读本机缓存，绝不在请求途中访问网络。
    o.modelWindows = { ...o.modelWindows, ...readJSON(join(paths(o).root, 'model-windows.json'), {}) };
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
        modelId,
        title: firstUserTitle(body, protocol),
        agent: ctx.agent || '',
        cwd: ctx.cwd ?? "",
        lastInjectedRank: 0,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      store.set(key, st);
    }
    const command = readJSON(paths(o).commands, {})[key];
    st.status = command?.status || st.status || 'active';
    if (st.status === 'muted' || st.status === 'handled') {
      dirty = true;
      flush(o);
      return undefined;
    }
    st.steps += 1;
    const opens = opensTurn(body, protocol);
    if (opens) st.turns += 1;
    if (model) st.model = model;
    st.modelId = modelId;
    st.agent = ctx.agent || st.agent || '';
    if (!st.title) st.title = firstUserTitle(body, protocol);
    st.updatedAt = Date.now();
    dirty = true;
    if (ctx.state) ctx.state.sessionHandoff = { key };

    sample(st, o);
    flush(o);
    const forced = Boolean(command?.force && command.force !== st.forceConsumed);
    const a = forced ? { ...assess(st, o), level: 'urgent' } : assess(st, o);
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
    if (forced) st.forceConsumed = command.force;
    dirty = true;
    flush(o);
    event(o, { key, model: st.model, agent: st.agent, level: a.level, steps: st.steps, turns: st.turns, ratio: a.ratio, forced });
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
    const protocol = ctx.protocol ?? "chat";
    const tokens = inputTokens(reply, protocol);
    if (tokens > 0) st.lastInputTokens = tokens;
    st.updatedAt = Date.now();
    const o = resolveOptions(ctx.options);
    o.modelWindows = { ...o.modelWindows, ...readJSON(join(paths(o).root, 'model-windows.json'), {}) };
    sample(st, o);
    dirty = true;
    flush(resolveOptions(ctx.options));
  } catch {
    // Observation only; never disturb the reply.
  }
  return undefined;
}
