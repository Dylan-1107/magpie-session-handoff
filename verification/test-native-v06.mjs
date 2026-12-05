// v0.6 专项回归：产品 hooks/middleware 与本机摘要替身，不调用付费模型。
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { resolve, join } from "node:path";
import * as hooks from "../session-handoff.hooks.mjs";
import * as middleware from "../session-handoff.middleware.mjs";
import { SIGNAL_MARKER, SIGNAL_TOKENS, selectStrategy, countOutputItems, isNativeCompaction } from "../native.mjs";
import { resolveOptions, decideAction } from "../pressure.mjs";
import { withSessionLock, readSession, writeSession, statePaths } from "../state.mjs";
import { countAssistantReplies } from "../history.mjs";
import { SECTIONS } from "../handoff.mjs";

const runtime = resolve("verification/.runtime"); mkdirSync(runtime, { recursive: true });
const root = mkdtempSync(join(runtime, "native-tests-"));
const options = { ...resolveOptions(), statePath: join(root, "state.json"), compactTimeoutMs: 500 };
let summaryCalls = 0;
const gateway = createServer(async (req, res) => {
  for await (const part of req) void part;
  summaryCalls++;
  res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ choices: [{ message: { content: SECTIONS.map((s) => `## ${s}\n合成测试 ${s}`).join("\n\n") } }] }));
});
await new Promise((done) => gateway.listen(0, "127.0.0.1", done));
process.env.MSH_GATEWAY = `http://127.0.0.1:${gateway.address().port}`;
function history(n, protocol = "responses", window = "w0") {
  const items = [{ role: "user", content: "合成原生压缩测试" }];
  for (let i = 0; i < n; i++) items.push({ role: "assistant", content: `输出 ${i}` }, { role: "user", content: "继续" });
  return { model: "xingchiapi/gpt-6.1-sol", stream: true,
    ...(protocol === "responses" ? { input: items, client_metadata: { window_id: window } } : { messages: items, system: "合成测试" }) };
}
const ctx = (session, protocol = "responses", extra = {}) => ({ session, protocol, model: "xingchiapi/gpt-6.1-sol", agent: "codex", cwd: root, state: {}, options, ...extra });
const row = (s) => hooks.adminSnapshot().find((r) => r.key === `s:${s}|main`);
const completed = (count = 1) => ({ status: "completed", output: Array.from({ length: count }, (_, i) => ({ type: "message", role: "assistant", content: [{ type: "output_text", text: String(i) }] })), usage: { input_tokens: 100, output_tokens: 10, total_tokens: 110 } });
async function finish(body, c, reply = completed()) {
  const out = await hooks.onRequest(body, c);
  const m = { protocol: c.protocol, agent: c.agent, caller: c.caller, options: c.options, state: {}, status: 200 };
  const clean = middleware.onRequest(out || body, m) || out || body;
  const event = { type: "response.completed", response: reply };
  const sent = middleware.onEvent(event, m) || event;
  await hooks.onResponse(sent.response, { ...c, success: true });
  return { clean, sent: sent.response, out };
}
let passed = 0;
async function check(name, fn) { await fn(); console.log(`PASS ${String(++passed).padStart(2, "0")} ${name}`); }
try {
  await check("四家按客户端与协议选择：Codex/ZCode原生，Claude/DSH兜底", async () => {
    for (const [agent, protocol, mode] of [["codex", "responses", "native"], ["zcode", "anthropic", "native"], ["claude", "anthropic", "gateway"], ["dsh", "chat", "gateway"], ["zcode", "responses", "gateway"], ["codex", "chat", "gateway"]]) {
      assert.equal(selectStrategy(agent, protocol, options).mode, mode);
      const c = ctx(`strategy-${agent}-${protocol}`, protocol, { agent });
      await hooks.onRequest(history(1, protocol), c);
      assert.equal(row(c.session).strategy, mode);
    }
    assert.equal(selectStrategy("codex", "responses", { compressionStrategy: "gateway" }).mode, "gateway");
    assert.equal(selectStrategy("zcode", "anthropic", { clientStrategies: { zcode: "gateway" } }).mode, "gateway");
  });
  await check("副阈值独立、默认跟随、0关闭；输出项不等于回复数", async () => {
    const body = history(0); body.input.push({ type: "reasoning" }, { type: "function_call" }, { type: "function_call" }, { type: "function_call_output" }, { role: "assistant", content: "完成" });
    assert.equal(countOutputItems(body, "responses"), 4);
    assert.equal(countAssistantReplies(body, "responses"), 2);
    assert.equal(countOutputItems({ messages: [{ role: "assistant", content: [{ type: "thinking" }, { type: "text" }, { type: "tool_use" }, { type: "tool_result" }] }] }, "anthropic"), 3);
    assert.equal(countOutputItems({ messages: [{ role: "assistant", content: "完成", reasoning_content: "思考", tool_calls: [{}, {}] }] }, "chat"), 4);
    assert.equal(decideAction({ replies: 1, outputs: 3 }, resolveOptions({ outputItemThreshold: 3 })), "compact");
    assert.equal(decideAction({ replies: 1, outputs: 85 }, resolveOptions()), "compact");
    assert.equal(decideAction({ replies: 1, outputs: 900 }, resolveOptions({ outputItemThreshold: 0 })), "none");
    const c = ctx("output-signal", "responses", { options: { ...options, outputItemThreshold: 3 } });
    const run = await finish(history(1), c, completed(3));
    assert.equal(run.sent.usage.total_tokens, SIGNAL_TOKENS);
    assert.equal(row(c.session).outputs, 4);
  });
  await check("完成响应跨主阈值只改total_tokens，正文与计费用量不变", async () => {
    const response = completed(); const before = structuredClone(response);
    const c = ctx("threshold"); const run = await finish(history(84), c, response);
    assert.equal(run.sent.usage.total_tokens, SIGNAL_TOKENS);
    assert.equal(SIGNAL_MARKER in run.clean, false);
    const restored = structuredClone(run.sent); restored.usage.total_tokens = before.usage.total_tokens;
    assert.deepEqual(restored, before); assert.deepEqual(response, before);
    assert.equal(row("threshold").signalAttempts, 1);
  });
  await check("Anthropic仅成功最终message_delta的input_tokens可发信号", async () => {
    const c = ctx("anthropic", "anthropic", { agent: "zcode", options: { ...options, outputItemThreshold: 2 } });
    const out = await hooks.onRequest(history(0, "anthropic"), c);
    const m = { protocol: "anthropic", agent: "zcode", options: c.options, state: {} };
    middleware.onRequest(out, m);
    assert.equal(middleware.onEvent({ type: "message_start", message: { usage: { input_tokens: 50 } } }, m), undefined);
    for (const type of ["thinking", "tool_use"]) middleware.onEvent({ type: "content_block_start", content_block: { type } }, m);
    const last = { type: "message_delta", delta: { stop_reason: "tool_use" }, usage: { input_tokens: 50, output_tokens: 20 } };
    const signaled = middleware.onEvent(last, m); assert.equal(signaled.usage.input_tokens, SIGNAL_TOKENS);
    signaled.usage.input_tokens = 50; assert.deepEqual(signaled, last);
    assert.equal(middleware.onEvent({ ...last, delta: {} }, m), undefined);
  });
  await check("错误、不完整响应和失败采样不打信号、不消耗信号重试", async () => {
    const c = ctx("failure"); const out = await hooks.onRequest(history(85), c);
    const m = { protocol: "responses", agent: "codex", options, state: {}, status: 500 };
    middleware.onRequest(out, m);
    assert.equal(middleware.onResponse(completed(), m), undefined);
    assert.equal(middleware.onEvent({ type: "response.completed", response: { ...completed(), status: "incomplete" } }, m), undefined);
    middleware.onEvent({ type: "error" }, m);
    assert.equal(middleware.onEvent({ type: "response.completed", response: completed() }, m), undefined);
    await hooks.onResponse(null, { ...c, success: false });
    assert.equal(row("failure").signalAttempts, 0);
    assert.equal(row("failure").attempts, 86);
  });
  await check("持久计数与本次历史取大，失败重试继续占尝试", async () => {
    const c = ctx("reconcile", "responses", { options: { ...options, autoCompact: false } });
    await hooks.onRequest(history(4), c);
    await hooks.onResponse(null, { ...c, success: false });
    await hooks.onRequest(history(2), ctx("reconcile", "responses", { options: c.options }));
    assert.equal(row("reconcile").replies, 5);
    await hooks.onRequest(history(12), ctx("reconcile", "responses", { options: c.options }));
    assert.equal(row("reconcile").replies, 12); assert.equal(row("reconcile").attempts, 13);
  });
  await check("原生压缩请求不计数、不发信号、不覆盖普通快照", async () => {
    const c = ctx("native-exclude"); await finish(history(84), c);
    const before = row(c.session), path = statePaths(options, before.key).snapshot, raw = readFileSync(path, "utf8");
    const compact = history(100); compact.client_metadata.request_kind = "compaction";
    const next = ctx(c.session); assert.equal(await hooks.onRequest(compact, next), undefined);
    assert.equal(row(c.session).attempts, before.attempts); assert.equal(row(c.session).steps, before.steps);
    await hooks.onResponse(completed(), next); assert.equal(readFileSync(path, "utf8"), raw);
    const m = { protocol: "responses", agent: "codex", options, state: {} };
    const clean = middleware.onRequest({ ...compact, [SIGNAL_MARKER]: { allowed: true, due: true } }, m);
    assert.equal(SIGNAL_MARKER in clean, false); assert.equal(middleware.onEvent({ type: "response.completed", response: completed() }, m), undefined);
    assert.ok(isNativeCompaction({ messages: [{ role: "user", content: "You are now acting as a compaction engine for this AI coding assistant.\n合成" }] }));
    assert.ok(isNativeCompaction({ messages: [{ role: "user", content: "CRITICAL: Respond with TEXT ONLY. Do NOT call any tools. Your task is to create a detailed summary of the conversation so far, an <analysis> block followed by a <summary> block" }] }));
  });
  await check("原生新窗口重算一次，重复提交与迟到回调不重复压缩", async () => {
    const old = ctx("windows"); await finish(history(84), old);
    const first = ctx("windows"); await hooks.onRequest(history(2, "responses", "w1"), first);
    assert.equal(row("windows").compactions, 1); assert.equal(row("windows").replies, 2);
    await hooks.onRequest(history(2, "responses", "w1"), ctx("windows"));
    assert.equal(row("windows").compactions, 1); assert.equal(row("windows").replies, 3);
    old.state.sessionHandoff.responded = false;
    await hooks.onResponse(completed(20), old); assert.equal(row("windows").outputs, 2);
  });
  await check("摘要前缀切窗口，不把摘要前旧回复重复计入", async () => {
    const body = history(80, "anthropic");
    body.messages.push({ role: "user", content: "This session is being continued from a previous conversation that ran out of context. 合成摘要" }, { role: "assistant", content: "新窗口" });
    await hooks.onRequest(body, ctx("boundary", "anthropic", { agent: "zcode" }));
    assert.equal(row("boundary").replies, 1); assert.equal(row("boundary").outputs, 1);
  });
  await check("两次有效信号仍无新窗口，第三次转网关摘要", async () => {
    const initial = summaryCalls;
    await finish(history(85), ctx("fallback"));
    await finish(history(85), ctx("fallback"));
    assert.equal(row("fallback").signalAttempts, 2);
    const result = await hooks.onRequest(history(85), ctx("fallback"));
    assert.equal(summaryCalls, initial + 1); assert.equal(row("fallback").strategy, "gateway");
    assert.equal(row("fallback").nativeDisabled, true); assert.equal(countAssistantReplies(result, "responses"), 6);
  });
  await check("等待超时转网关；上限后不在完成响应偷发信号", async () => {
    await finish(history(85), ctx("timeout"));
    const s = row("timeout");
    await withSessionLock(options, s.key, () => { const saved = readSession(options, s.key); saved.record.nativeSignalAt = Date.now() - 121000; writeSession(options, saved.record, saved.counters); });
    await hooks.onRequest(history(85), ctx("timeout")); assert.equal(row("timeout").nativeDisabled, true);
    await hooks.onRequest(history(84), ctx("limit")); const st = row("limit");
    await withSessionLock(options, st.key, () => { const saved = readSession(options, st.key); saved.counters.compactions = 3; saved.counters.attempts = 84; writeSession(options, saved.record, saved.counters); });
    const run = await finish(history(84), ctx("limit")); assert.equal(SIGNAL_MARKER in (run.out || {}), false); assert.equal(run.sent.usage.total_tokens, 110);
    await hooks.onRequest(history(85), ctx("limit")); assert.equal(row("limit").status, "handedoff");
  });
  await check("网关副触发会真正压低输出项；不可安全压回时自动交接", async () => {
    const o = { ...options, compressionStrategy: "gateway", outputItemThreshold: 5 };
    const body = history(5); body.input = body.input.flatMap((i) => i.role === "assistant" ? [{ type: "reasoning" }, i, { type: "function_call", call_id: String(i.content) }, { type: "function_call_output", call_id: String(i.content), output: "结果" }] : [i]);
    const result = await hooks.onRequest(body, ctx("output-gateway", "responses", { options: o }));
    assert.ok(countOutputItems(result, "responses") < 5); assert.equal(row("output-gateway").compactions, 1);
    const impossible = history(1); impossible.input.push(...Array.from({ length: 7 }, () => ({ type: "reasoning" })));
    await hooks.onRequest(impossible, ctx("output-impossible", "responses", { options: o }));
    assert.equal(row("output-impossible").status, "handedoff");
  });
  await check("同请求回调幂等，同窗口旧回调不覆盖最新请求快照", async () => {
    const first = ctx("late"), second = ctx("late");
    await hooks.onRequest(history(1), first); await hooks.onRequest(history(2), second);
    await hooks.onResponse(completed(2), first); await hooks.onResponse(completed(2), first);
    const st = row("late"); assert.equal(st.outputs, 4);
    const snap = JSON.parse(readFileSync(statePaths(options, st.key).snapshot, "utf8")); assert.equal(snap.lastResponse, undefined);
    await hooks.onResponse(completed(), second);
    assert.equal(JSON.parse(readFileSync(statePaths(options, st.key).snapshot, "utf8")).lastResponse.output.length, 1);
  });
  await check("计数文件只有版本与数字，文件名SHA256，根文件不夹历史", async () => {
    assert.deepEqual(JSON.parse(readFileSync(options.statePath, "utf8")), { version: 6 });
    for (const name of readdirSync(join(root, "counters"))) {
      assert.match(name, /^[a-f0-9]{64}\.json$/);
      const counters = JSON.parse(readFileSync(join(root, "counters", name), "utf8"));
      for (const value of Object.values(counters)) assert.equal(typeof value, "number");
    }
  });
  await check("历史输出项对账不会回退；交接落盘失败仍持久计入尝试", async () => {
    const o = { ...options, autoCompact: false };
    await hooks.onRequest(history(1), ctx("output-reconcile", "responses", { options: o }));
    await hooks.onRequest(history(100), ctx("output-reconcile", "responses", { options: o }));
    await hooks.onRequest(history(1), ctx("output-reconcile", "responses", { options: o }));
    assert.equal(row("output-reconcile").outputs, 100); assert.equal(row("output-reconcile").outputAttempts, 100);
    await hooks.onRequest(history(84), ctx("handoff-io", "responses", { cwd: "", options: o }));
    const st = row("handoff-io");
    await withSessionLock(options, st.key, () => { const s = readSession(options, st.key); s.counters.compactions = 3; writeSession(options, s.record, s.counters); });
    for (let i = 0; i < 2; i++) await hooks.onRequest(history(85), ctx("handoff-io", "responses", { cwd: "", options: o }));
    assert.equal(row("handoff-io").attempts, 87); assert.equal(row("handoff-io").lifetimeAttempts, 3);
    assert.equal(row("handoff-io").status, "active");
  });
  await check("稳定原生窗口内仅修订前缀，不清空持久尝试或伪造压缩完成", async () => {
    const o = { ...options, compressionStrategy: "gateway" };
    const original = history(85); await hooks.onRequest(original, ctx("edited-prefix", "responses", { options: o }));
    const st = row("edited-prefix");
    await withSessionLock(options, st.key, () => { const s = readSession(options, st.key); s.counters.attempts = 80; writeSession(options, s.record, s.counters); });
    const edited = structuredClone(original); edited.input[0].content += "，修订文本";
    await hooks.onRequest(edited, ctx("edited-prefix", "responses", { options: { ...o, autoCompact: false } }));
    assert.equal(row("edited-prefix").epoch, st.epoch); assert.equal(row("edited-prefix").compactions, 1);
    assert.equal(row("edited-prefix").attempts, 86);
  });
  console.log(`native v0.6 tests passed (${passed} groups)`);
} finally { gateway.close(); gateway.closeAllConnections(); }
