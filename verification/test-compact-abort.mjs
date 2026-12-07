// 本地假摘要服务验证取消边界；不调用真实模型，不接触默认状态目录。
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { onRequest } from "../session-handoff.hooks.mjs";
import { countAssistantReplies } from "../history.mjs";
import { readSession } from "../state.mjs";
import { resolveOptions } from "../pressure.mjs";

const runtime = resolve("verification/.runtime");
mkdirSync(runtime, { recursive: true });
const root = mkdtempSync(join(runtime, "compact-abort-"));
let mode = "ok", calls = 0, passed = 0;
const gateway = createServer(async (req, res) => {
  for await (const _chunk of req) {}
  calls++;
  await new Promise((done) => setTimeout(done, mode === "slow" ? 300 : 100));
  if (res.destroyed) return;
  res.writeHead(mode === "fail" ? 503 : 200, { "content-type": "application/json" });
  res.end(JSON.stringify({ choices: [{ message: { content: "## 目标\n隔离测试。\n## 已完成\n无业务任务。\n## 剩余\n验取消边界。\n## 关键上下文\n假摘要。\n## 已定的决策\n不改阈值。\n## 下一步\n核对持久化。" } }] }));
});
await new Promise((done) => gateway.listen(0, "127.0.0.1", done));
const priorGateway = process.env.MSH_GATEWAY;
process.env.MSH_GATEWAY = `http://127.0.0.1:${gateway.address().port}`;
const body = { model: "xingchiapi/gpt-6.1-sol", messages: [{ role: "user", content: "无业务价值的隔离验证。" }] };
for (let i = 0; i < 85; i++) body.messages.push({ role: "assistant", content: `记录${i}` }, { role: "user", content: "继续。" });
const context = (id, extra = {}) => ({ protocol: "chat", agent: "claude", session: id, cwd: join(root, id), options: { statePath: join(root, id, "state.json"), compactTimeoutMs: 1000 }, state: {}, ...extra });
const row = (ctx) => readSession(ctx.options, `s:${ctx.session}|main`);
const events = (ctx) => readFileSync(join(root, ctx.session, "events.jsonl"), "utf8").trim().split("\n").map(JSON.parse);
async function check(name, run) { await run(); passed++; console.log(`PASS ${name}`); }
try {
  await check("独立摘要默认60秒、两次上限，显式短超时仍有效且不受30秒钩子预算夹断", async () => {
    assert.equal(resolveOptions().compactTimeoutMs, 60000);
    assert.equal(resolveOptions({ compactTimeoutMs: 60000, gatewayTimeoutMs: 1000 }).compactTimeoutMs, 60000);
    assert.equal(resolveOptions({ compactTimeoutMs: 80 }).compactTimeoutMs, 80);
    assert.equal(resolveOptions().compactAttempts, 2);
  });
  await check("摘要启动后宿主取消仍完成，下一次请求应用持久投影且不重复摘要", async () => {
    const ctl = new AbortController(), ctx = context("after-start", { signal: ctl.signal });
    const before = calls;
    const pending = onRequest(body, ctx);
    const timer = setTimeout(() => ctl.abort(), 40);
    let out;
    try { out = await pending; } finally { clearTimeout(timer); }
    assert.equal(ctl.signal.aborted, true);
    assert.equal(countAssistantReplies(out), 6);
    assert.equal(row(ctx).counters.compactions, 1);
    assert.equal(row(ctx).record.status, "active");
    assert.deepEqual(events(ctx).map((item) => item.kind), ["compact"]);
    const retry = await onRequest(body, context("after-start"));
    assert.equal(countAssistantReplies(retry), 6);
    assert.equal(calls, before + 1);
    assert.equal(row(ctx).counters.compactions, 1);
  });
  await check("摘要开始前已取消不发送模型请求，不提交压缩", async () => {
    const ctl = new AbortController(); ctl.abort();
    const ctx = context("before-start", { signal: ctl.signal }), before = calls;
    await onRequest(body, ctx);
    assert.equal(calls, before);
    assert.equal(row(ctx).counters.compactions, 0);
    assert.equal(events(ctx).find((item) => item.kind === "compact-failed").error, "宿主已取消压缩请求");
  });
  await check("脱离宿主取消后仍受摘要自身超时约束，两次失败才交接", async () => {
    mode = "slow";
    const ctx = context("own-timeout"); ctx.options.compactTimeoutMs = 80;
    const before = calls, started = performance.now();
    await onRequest(body, ctx);
    assert.equal(calls, before + 2);
    assert.ok(performance.now() - started < 2000);
    assert.equal(row(ctx).counters.compactions, 0);
    assert.equal(row(ctx).record.status, "handedoff");
    assert.deepEqual(events(ctx).map((item) => item.kind), ["compact-failed", "handoff"]);
  });
  await check("宿主取消后模型真实失败仍按原有两次重试与失败交接处理", async () => {
    mode = "fail";
    const ctl = new AbortController(), ctx = context("real-failure", { signal: ctl.signal }), before = calls;
    const pending = onRequest(body, ctx), timer = setTimeout(() => ctl.abort(), 40);
    try { await pending; } finally { clearTimeout(timer); }
    assert.equal(calls, before + 2);
    assert.equal(row(ctx).counters.compactions, 0);
    assert.equal(row(ctx).record.status, "handedoff");
    assert.equal(events(ctx).find((item) => item.kind === "compact-failed").error, "摘要调用 HTTP 503");
  });
  console.log(`取消专项全部通过 ${passed} 组；真实模型调用0次。证据目录：${root}`);
} finally {
  if (priorGateway === undefined) delete process.env.MSH_GATEWAY;
  else process.env.MSH_GATEWAY = priorGateway;
  gateway.close(); gateway.closeAllConnections();
}
