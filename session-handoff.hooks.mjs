// v0.6：按真实门禁选择原生信号或网关摘要；计数与资料分开持久化。
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { firstWords, firstUserText, opensTurn, inputTokens } from "./turn.mjs";
import { resolveOptions, modelWatched, bareModel, assess, decideAction } from "./pressure.mjs";
import { countAssistantReplies, applyCompaction, planCompaction, makeProjection } from "./history.mjs";
import { requestSummary, writeHandoff, localStamp } from "./handoff.mjs";
import { SIGNAL_MARKER, isNativeCompaction, nativeWindow, turnMetadata, windowHistory, countOutputItems, responseOutputItems, selectStrategy, signalDelivered } from "./native.mjs";
import { ensureState, withSessionLock, readSession, writeSession, readSessions, statePaths, writeAtomic, appendBounded } from "./state.mjs";

let adminOptions = null;
const sha = (value) => createHash("sha256").update(value).digest("hex");
const countersOf = (st) => Object.fromEntries(["version", "epoch", "attempts", "replies", "outputAttempts", "outputs", "compactions", "steps", "turns", "signalAttempts", "lifetimeAttempts", "lifetimeOutputItems"].map((key) => [key, key === "version" ? 6 : Number(st[key]) || 0]));
const save = (o, st) => writeSession(o, st, countersOf(st));
const event = (o, st, kind, extra = {}) => appendBounded(o, "events.jsonl", { ts: Date.now(), at: localStamp(), key: st.key, level: st.level, replies: st.replies, outputs: st.outputs, compactions: st.compactions, kind, ...extra }, 2000);
const sample = (o, st) => appendBounded(o, "samples.jsonl", { ts: Date.now(), at: localStamp(), key: st.key, replies: st.replies, outputs: st.outputs, steps: st.steps, turns: st.turns, ratio: st.ratio, strategy: st.strategy, level: st.level }, 5000);
function detectProtocol(body) { return body.input !== undefined ? "responses" : body.system !== undefined ? "anthropic" : "chat"; }
function keyOf(body, protocol, ctx) {
  const meta = turnMetadata(body), thread = meta.thread_id;
  if (thread) return `t:${thread}`;
  // 各客户端的稳定 session 都由真实请求元数据或宿主提供，不从身份猜测。
  const base = ctx.session ? `s:${ctx.session}` : ctx.agent || ctx.cwd ? `a:${ctx.agent || ""}|${ctx.cwd || ""}` : "";
  if (!base) return "";
  const first = firstWords(body, protocol);
  return ctx.session ? `${base}|${ctx.kind || "main"}${ctx.kind === "subagent" ? `#${sha(first).slice(0, 16)}` : ""}` : `${base}#${sha(first).slice(0, 16)}`;
}
function loadSnapshot(o, key) { try { return JSON.parse(readFileSync(statePaths(o, key).snapshot, "utf8")); } catch { return null; } }
async function handoff(st, o, reason) {
  if (st.status === "handedoff") return { ok: true, key: st.key, status: st.status, path: st.handoffPath };
  const snapshot = loadSnapshot(o, st.key);
  if (!snapshot) throw new Error("没有保存该会话请求历史，不能生成交接");
  const result = await writeHandoff(st, snapshot, reason, o);
  Object.assign(st, { status: "handedoff", handoffPath: result.path, handedoffAt: Date.now(), updatedAt: Date.now(), lastError: "" }, assess({ ...st, status: "handedoff" }, o));
  await event(o, st, "handoff", { reason, path: result.path }); save(o, st);
  return { ok: true, key: st.key, status: st.status, ...result };
}
function resetCounts(st, body, protocol) {
  st.epoch++;
  st.replies = st.attempts = countAssistantReplies(windowHistory(body, protocol), protocol);
  st.outputs = st.outputAttempts = countOutputItems(body, protocol);
  st.signalAttempts = 0;
  st.nativePending = false; st.nativeCompleted = false; st.nativeSignalAt = 0;
}
function safePlan(body, protocol, o) {
  const limit = o.outputItemThreshold ?? o.replyThreshold;
  for (let keep = o.keepRecent; keep >= 1; keep--) {
    const plan = planCompaction(body, protocol, keep);
    const tail = { [protocol === "responses" ? "input" : "messages"]: plan.tail };
    if (limit === 0 || countOutputItems(tail, protocol) < limit) return plan;
  }
  throw new Error("保留完整工具配对后，输出项仍压不回副阈值");
}
async function gatewayCompact(body, protocol, st, o, ctx) {
  const before = st.replies, outputBefore = st.outputs;
  try {
    if (ctx.signal?.aborted) throw new Error("宿主已取消压缩请求");
    const plan = safePlan(body, protocol, o);
    // 宿主的信号只管本次钩子等待，超时后仍会观察这个 Promise。
    // 已启动的摘要用自身超时跑完并持久化；当前请求来不及改写时，下次应用投影。
    const summary = await requestSummary(plan.prefix, o);
    const raw = loadSnapshot(o, st.key)?.request || body;
    const projection = makeProjection(raw, protocol, plan, summary);
    const compacted = applyCompaction(raw, protocol, projection);
    if (!compacted) throw new Error("摘要前缀与当前历史不一致");
    const after = countAssistantReplies(windowHistory(compacted, protocol), protocol), outputAfter = countOutputItems(compacted, protocol);
    const outputLimit = o.outputItemThreshold ?? o.replyThreshold;
    if (after >= o.replyThreshold || after >= before && outputAfter >= outputBefore || outputLimit > 0 && outputAfter >= outputLimit) throw new Error("压缩后计数未降到阈值以下");
    st.projection = projection; st.compactions++; st.epoch++;
    st.replies = st.attempts = after; st.outputs = st.outputAttempts = outputAfter;
    st.signalAttempts = 0; st.nativePending = false; st.lastError = "";
    await event(o, st, "compact", { before, after, outputBefore, outputAfter, strategy: "gateway" });
    return compacted;
  } catch (error) {
    st.lastError = String(error.message);
    await event(o, st, "compact-failed", { before, outputBefore, error: st.lastError });
    if (!st.neverHandoff) await handoff(st, o, "压缩重试后仍失败：" + st.lastError);
    return body;
  }
}

export async function onRequest(body, ctx = {}) {
  let key, o;
  try {
    if (!body || typeof body !== "object" || body.metadata?.magpie_handoff_internal === "1") return;
    o = resolveOptions(ctx.options); adminOptions = o;
    const protocol = ctx.protocol ?? detectProtocol(body), fullModel = String(ctx.model ?? body.model ?? "");
    if (!o.enabled || !["chat", "responses", "anthropic"].includes(protocol) || !modelWatched(fullModel, o)) return;
    key = keyOf(body, protocol, ctx); if (!key) return;
    await ensureState(o);
    return await withSessionLock(o, key, async () => {
      const saved = readSession(o, key);
      if (isNativeCompaction(body, ctx)) {
        // 客户端自己的摘要不占尝试、不覆盖原会话快照，也不能再次打用量信号。
        if (ctx.state && saved.record) ctx.state.sessionHandoff = { key, native: true, epoch: saved.counters.epoch };
        return;
      }
      const st = { ...(saved.record || { key, base: ctx.session ? `s:${ctx.session}` : key, status: "active", neverHandoff: false, createdAt: Date.now() }), ...saved.counters };
      st.model = bareModel(fullModel); st.modelId = fullModel;
      st.agent = ctx.caller?.agent || ctx.agent || st.agent || ""; st.cwd = ctx.cwd || st.cwd || "";
      st.title ||= [...firstUserText(body, protocol).replace(/\s+/g, " ").trim()].slice(0, 80).join("");
      st.updatedAt = Date.now();
      const window = nativeWindow(body, protocol), windowId = window.id ? sha(window.id) : "";
      if (windowId && windowId !== st.nativeWindowId && (st.nativeWindowId || st.steps > 0)) {
        const old = st.replies;
        resetCounts(st, body, protocol); st.projection = null; st.compactions++;
        await event(o, st, "native-compact", { before: old, after: st.replies });
      }
      if (windowId) st.nativeWindowId = windowId;
      let effective = applyCompaction(body, protocol, st.projection);
      if (st.projection && !effective) {
        st.projection = null;
        // 有稳定窗口标识时，编辑前缀不代表压缩完成；无标识旧客户端仅兼容历史确实缩短的重置。
        if (!windowId && countAssistantReplies(windowHistory(body, protocol), protocol) < Number(st.rawReplies || 0)) resetCounts(st, body, protocol);
        await event(o, st, "history-reset");
      }
      effective ||= body;
      st.rawReplies = countAssistantReplies(windowHistory(body, protocol), protocol);
      const observed = countAssistantReplies(windowHistory(effective, protocol), protocol), observedOutputs = countOutputItems(effective, protocol);
      st.outputAttempts = Math.max(st.outputAttempts, observedOutputs);
      st.replies = Math.max(st.attempts, observed); st.outputs = st.outputAttempts;
      const strategy = selectStrategy(st.agent, protocol, o);
      st.strategy = st.nativeDisabled ? "gateway" : strategy.mode; st.strategyVerdict = strategy.verdict;
      st.steps++; if (opensTurn(body, protocol)) st.turns++;
      // 在任何磁盘快照、摘要或交接动作之前持久预留，动作抛错也不能丢失本次尝试。
      st.attempts = st.replies + 1; st.lifetimeAttempts++;
      if (ctx.state) ctx.state.sessionHandoff = { key, epoch: st.epoch, protocol, requestNumber: st.lifetimeAttempts };
      save(o, st);
      // 快照保留原始请求；资料与纯数字计数分文件，不将临时信号标记写入历史。
      writeAtomic(statePaths(o, key).snapshot, { protocol, request: body, at: localStamp() });
      Object.assign(st, assess(st, o));
      const action = decideAction(st, o);
      let armed = false;
      if (action === "handoff") await handoff(st, o, "累计压缩次数达到上限后再次达到计数阈值");
      else if (action === "compact") {
        if (st.strategy === "native" && (st.signalAttempts >= o.nativeSignalAttempts || st.nativeSignalAt && Date.now() - st.nativeSignalAt > o.nativeSignalTimeoutMs)) {
          st.nativeDisabled = true; st.strategy = "gateway"; st.nativePending = false;
          await event(o, st, "native-fallback", { reason: "信号重试或等待上限内没有新窗口，改用网关摘要" });
        }
        if (st.strategy === "native") {
          // 发信次数只在成功完成响应真正下发信号后增加，失败采样只占普通尝试。
          armed = true;
        } else effective = await gatewayCompact(effective, protocol, st, o, ctx);
      }
      st.attempts = st.replies + 1;
      Object.assign(st, assess(st, o));
      if (ctx.state) ctx.state.sessionHandoff = { key, epoch: st.epoch, armed, protocol, requestNumber: st.lifetimeAttempts };
      const snapshot = loadSnapshot(o, key);
      if (snapshot) writeAtomic(statePaths(o, key).snapshot, { ...snapshot, requestNumber: st.lifetimeAttempts });
      await sample(o, st); save(o, st);
      if (st.strategy === "native" && st.status !== "handedoff" && o.autoCompact &&
          (st.compactions < o.maxCompactions || st.neverHandoff) && st.signalAttempts < o.nativeSignalAttempts) {
        // marker 由随后运行的 middleware 消费并剥离，永不送给供应商。
        return { ...effective, [SIGNAL_MARKER]: { allowed: true, due: armed, replies: st.replies, outputs: st.outputs,
          replyThreshold: o.replyThreshold, outputItemThreshold: o.outputItemThreshold ?? o.replyThreshold } };
      }
      return effective === body ? undefined : effective;
    });
  } catch (error) {
    // hooks 无法拒绝客户端请求；留诊断，不能假报摘要或交接成功。
    try { if (key && o) await appendBounded(o, "events.jsonl", { ts: Date.now(), at: localStamp(), key, kind: "error", error: String(error.message) }, 2000); } catch {}
    return;
  }
}

export async function onResponse(reply, ctx = {}) {
  const run = ctx.state?.sessionHandoff;
  if (!run || run.responded) return;
  run.responded = true;
  try {
    const o = resolveOptions(ctx.options);
    await withSessionLock(o, run.key, async () => {
      const saved = readSession(o, run.key); if (!saved.record) return;
      const st = { ...saved.record, ...saved.counters };
      if (run.native) {
        if (run.epoch !== st.epoch) return;
        if (ctx.success !== false && reply && !reply.error && reply.status !== "failed") st.nativeCompleted = true;
        else { st.lastError = "客户端原生压缩未成功完成"; await event(o, st, "native-compact-failed"); }
        save(o, st); return;
      }
      const protocol = ctx.protocol ?? run.protocol ?? "chat";
      if (run.epoch === st.epoch) {
        const outputs = responseOutputItems(reply, protocol);
        st.outputAttempts += outputs; st.outputs = Math.max(st.outputs, st.outputAttempts); st.lifetimeOutputItems += outputs;
        if (ctx.success !== false && signalDelivered(reply, protocol)) {
          st.signalAttempts++;
          await event(o, st, "native-signal", { attempt: st.signalAttempts, duringResponse: !run.armed });
          st.nativePending = true; st.nativeSignalAt = Date.now();
        }
        const tokens = inputTokens(reply, protocol);
        if (tokens > 0 && tokens < 1000000000) st.lastInputTokens = tokens;
        Object.assign(st, assess(st, o)); st.updatedAt = Date.now();
      }
      // 旧窗口的迟到回调不能覆盖新窗口快照或给新计数加数。
      if (run.epoch === st.epoch) {
        const snapshot = loadSnapshot(o, run.key);
        if (snapshot?.requestNumber === run.requestNumber) writeAtomic(statePaths(o, run.key).snapshot, { ...snapshot, lastResponse: reply, responseSuccess: ctx.success !== false, responseAt: localStamp() });
      }
      save(o, st);
    });
  } catch {}
}
export function adminInit(rawOptions = {}) { adminOptions = resolveOptions(rawOptions); return adminOptions; }
export async function adminAction(key, action, rawOptions) {
  try {
    const o = rawOptions ? resolveOptions(rawOptions) : adminOptions ?? resolveOptions({}); adminOptions = o;
    await ensureState(o);
    return await withSessionLock(o, key, async () => {
      const saved = readSession(o, key);
      if (!saved.record) return { ok: false, error: "找不到该会话" };
      const st = { ...saved.record, ...saved.counters };
      if (action === "handoff") return await handoff(st, o, "主人点击立即交接");
      if (action === "never") st.neverHandoff = true;
      else if (action === "allow") st.neverHandoff = false;
      else if (action === "resume") st.status = "active";
      else return { ok: false, error: "未知操作" };
      st.updatedAt = Date.now(); await event(o, st, action); save(o, st);
      return { ok: true, key, action, status: st.status, neverHandoff: st.neverHandoff };
    });
  } catch (error) { return { ok: false, error: String(error.message) }; }
}
export function adminSnapshot() { return readSessions(adminOptions ?? resolveOptions({})); }
