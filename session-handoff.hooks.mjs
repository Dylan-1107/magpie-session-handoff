// v0.5：在请求边界数 assistant 历史、压缩或由插件落盘交接。
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, renameSync, appendFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { firstWords, firstUserText, opensTurn, inputTokens } from "./turn.mjs";
import { resolveOptions, modelWatched, bareModel, assess, decideAction } from "./pressure.mjs";
import { countAssistantReplies, applyCompaction, planCompaction, makeProjection } from "./history.mjs";
import { requestSummary, writeHandoff, localStamp } from "./handoff.mjs";

const store = new Map();
const locks = new Map();
let loadedPath = "", adminOptions = null;
const sha = (value) => createHash("sha256").update(value).digest("hex").slice(0, 16);
const statePath = (o) => o.statePath || join(homedir(), ".config", "magpie", "plugin-work", "session-handoff", "state.json");
const sidePath = (o, name) => join(dirname(statePath(o)), name);
const snapshotPath = (o, key) => sidePath(o, join("sessions", `${sha(key)}.json`));
function writeAtomic(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, typeof value === "string" ? value : JSON.stringify(value), { mode: 0o600 });
  renameSync(tmp, path);
}
function load(o) {
  const path = statePath(o);
  if (loadedPath === path) return;
  loadedPath = path;
  store.clear();
  try {
    for (const st of JSON.parse(readFileSync(path, "utf8"))) {
      if (typeof st?.key !== "string") continue;
      // 旧的 force/muted 不再驱动任何提醒；旧状态保留为可读历史。
      st.neverHandoff = st.neverHandoff === true;
      st.status = st.status === "handedoff" ? "handedoff" : "active";
      delete st.force;
      store.set(st.key, st);
    }
  } catch {}
}
function flush(o) { writeAtomic(statePath(o), [...store.values()]); }
function append(o, file, entry) {
  const path = sidePath(o, file);
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, JSON.stringify({ ts: Date.now(), at: localStamp(), ...entry }) + "\n", { mode: 0o600 });
}
function event(o, st, kind, extra = {}) {
  append(o, "events.jsonl", { key: st.key, level: st.level, replies: st.replies, compactions: st.compactions, kind, ...extra });
}
function sample(o, st) {
  append(o, "samples.jsonl", { key: st.key, replies: st.replies, steps: st.steps, turns: st.turns, ratio: st.ratio, level: st.level });
}
function rememberCwd(o, cwd) {
  if (!cwd) return;
  let cwds = [];
  try { cwds = JSON.parse(readFileSync(sidePath(o, "cwds.json"), "utf8")); } catch {}
  if (!cwds.includes(cwd)) writeAtomic(sidePath(o, "cwds.json"), [...cwds, cwd]);
}
async function serial(key, fn) {
  const previous = locks.get(key) ?? Promise.resolve();
  const work = previous.catch(() => {}).then(fn);
  locks.set(key, work);
  try { return await work; } finally { if (locks.get(key) === work) locks.delete(key); }
}
function detectProtocol(body) {
  if (body.input !== undefined) return "responses";
  if (body.system !== undefined) return "anthropic";
  return "chat";
}
function keyOf(body, protocol, ctx) {
  const thread = body.client_metadata?.thread_id || body.metadata?.thread_id;
  if (thread) return `t:${thread}`;
  const first = firstWords(body, protocol);
  // 宿主仅提供 subagent 标志时，按各自首任务分开，不与主线程或其他任务共用开关。
  const base = ctx.session ? `s:${ctx.session}` : ctx.agent || ctx.cwd ? `a:${ctx.agent || ""}|${ctx.cwd || ""}` : "";
  if (!base) return "";
  return ctx.session ? `${base}|${ctx.kind || "main"}${ctx.kind === "subagent" ? `#${sha(first)}` : ""}` : `${base}#${sha(first)}`;
}
async function handoff(st, o, reason) {
  if (st.status === "handedoff") return { ok: true, key: st.key, status: st.status, path: st.handoffPath };
  let snapshot;
  try { snapshot = JSON.parse(readFileSync(snapshotPath(o, st.key), "utf8")); }
  catch { throw new Error("没有保存该会话请求历史，不能生成交接"); }
  const result = await writeHandoff(st, snapshot, reason, o);
  st.status = "handedoff";
  st.handoffPath = result.path;
  st.handedoffAt = Date.now();
  st.updatedAt = Date.now();
  st.lastError = "";
  Object.assign(st, assess(st, o));
  event(o, st, "handoff", { reason, path: result.path });
  flush(o);
  return { ok: true, key: st.key, status: st.status, ...result };
}

export async function onRequest(body, ctx = {}) {
  try {
    if (!body || typeof body !== "object") return undefined;
    // 本插件的摘要请求没有工具且有专用标记，避免配置为被监测模型时递归。
    if (body.metadata?.magpie_handoff_internal === "1") return undefined;
    const o = resolveOptions(ctx.options);
    const protocol = ctx.protocol ?? detectProtocol(body);
    const fullModel = String(ctx.model ?? body.model ?? "");
    if (!o.enabled || !["chat", "responses", "anthropic"].includes(protocol) || !modelWatched(fullModel, o)) return undefined;
    const key = keyOf(body, protocol, ctx);
    if (!key) return undefined;
    load(o);
    return await serial(key, async () => {
      let st = store.get(key);
      if (!st) {
        st = { key, base: ctx.session ? `s:${ctx.session}` : key, turns: 0, steps: 0, replies: 0,
          compactions: 0, neverHandoff: false, status: "active", createdAt: Date.now() };
        store.set(key, st);
      }
      st.model = bareModel(fullModel);
      st.modelId = fullModel;
      st.agent = ctx.agent || st.agent || "";
      st.cwd = ctx.cwd || st.cwd || "";
      st.title ||= [...firstUserText(body, protocol).replace(/\s+/g, " ").trim()].slice(0, 80).join("");
      st.updatedAt = Date.now();
      st.steps++;
      if (opensTurn(body, protocol)) st.turns++;
      st.rawReplies = countAssistantReplies(body, protocol);
      if (ctx.state) ctx.state.sessionHandoff = { key };
      rememberCwd(o, st.cwd);
      writeAtomic(snapshotPath(o, key), { protocol, request: body, at: localStamp() });
      let effective = applyCompaction(body, protocol, st.projection);
      if (st.projection && !effective) {
        st.projection = null;
        event(o, st, "history-reset");
      }
      effective ||= body;
      st.replies = countAssistantReplies(effective, protocol);
      Object.assign(st, assess(st, o));
      const action = decideAction(st, o);
      if (action === "handoff") {
        await handoff(st, o, "累计压缩次数达到上限后再次达到回复阈值");
      } else if (action === "compact") {
        const before = st.replies;
        try {
          const plan = planCompaction(effective, protocol, o.keepRecent);
          const summary = await requestSummary(plan.prefix, o, ctx.signal);
          if (ctx.signal?.aborted) throw new Error("宿主已取消请求，未提交压缩结果");
          const projection = makeProjection(body, protocol, plan, summary);
          const compacted = applyCompaction(body, protocol, projection);
          const after = countAssistantReplies(compacted, protocol);
          if (after >= o.replyThreshold || after >= before) throw new Error("压缩后回复数未降到阈值以下");
          st.projection = projection;
          st.compactions++;
          st.replies = after;
          st.lastError = "";
          effective = compacted;
          event(o, st, "compact", { before, after, compactions: st.compactions });
        } catch (error) {
          st.lastError = String(error.message);
          event(o, st, "compact-failed", { before, error: st.lastError });
          if (!st.neverHandoff) await handoff(st, o, "压缩重试后仍失败：" + st.lastError);
        }
      }
      Object.assign(st, assess(st, o));
      sample(o, st);
      flush(o);
      return effective === body ? undefined : effective;
    });
  } catch (error) {
    // 宿主异步 hook 不支持拒绝请求；错误留证，不能假报压缩或交接成功。
    try {
      const o = resolveOptions(ctx.options);
      const st = store.get(ctx.state?.sessionHandoff?.key);
      if (st) { st.lastError = String(error.message); event(o, st, "error", { error: st.lastError }); flush(o); }
    } catch {}
    return undefined;
  }
}

export async function onResponse(reply, ctx = {}) {
  try {
    const key = ctx.state?.sessionHandoff?.key;
    if (!key) return;
    const o = resolveOptions(ctx.options);
    await serial(key, async () => {
      const st = store.get(key);
      if (!st) return;
      st.lastInputTokens = inputTokens(reply, ctx.protocol ?? "chat") || st.lastInputTokens || 0;
      // 回复数不在这里累加；下次只看请求重新携带的历史。
      Object.assign(st, assess(st, o));
      st.updatedAt = Date.now();
      try {
        const snapshot = JSON.parse(readFileSync(snapshotPath(o, key), "utf8"));
        snapshot.lastResponse = reply;
        snapshot.responseSuccess = ctx.success !== false;
        snapshot.responseAt = localStamp();
        writeAtomic(snapshotPath(o, key), snapshot);
      } catch {}
      flush(o);
    });
  } catch {}
}

export function adminInit(rawOptions = {}) {
  adminOptions = resolveOptions(rawOptions);
  load(adminOptions);
  return adminOptions;
}

export async function adminAction(key, action, rawOptions) {
  try {
    const o = rawOptions ? resolveOptions(rawOptions) : adminOptions ?? resolveOptions({});
    load(o);
    return await serial(key, async () => {
      const st = store.get(key);
      if (!st) return { ok: false, error: "找不到该会话" };
      if (action === "handoff") return await handoff(st, o, "主人点击立即交接");
      if (action === "never") st.neverHandoff = true;
      else if (action === "allow") st.neverHandoff = false;
      else if (action === "resume") st.status = "active";
      else return { ok: false, error: "未知操作" };
      st.updatedAt = Date.now();
      event(o, st, action);
      flush(o);
      return { ok: true, key, action, status: st.status, neverHandoff: st.neverHandoff };
    });
  } catch (error) { return { ok: false, error: String(error.message) }; }
}
export function adminSnapshot() { return [...store.values()]; }
