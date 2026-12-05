// 保留 v0.5 的 22 个场景，重试语义按 v0.6 的持久尝试计数更新。
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, existsSync } from "node:fs";
import { resolve, join } from "node:path";
import { onRequest, onResponse, adminAction, adminSnapshot } from "./session-handoff.hooks.mjs";
import { countAssistantReplies, planCompaction } from "./history.mjs";
import { resolveOptions, decideAction, assess, modelWatched } from "./pressure.mjs";
import { normalizeOptions, sessionViews } from "./store.mjs";
import { createService } from "./server.mjs";
import { SECTIONS } from "./handoff.mjs";
import { readSessions } from "./state.mjs";

const runtime = resolve("verification/.runtime");
mkdirSync(runtime, { recursive: true });
const dir = mkdtempSync(join(runtime, "test-"));
const statePath = join(dir, "state.json");
const work = join(dir, "work");
mkdirSync(work, { recursive: true });
const summary = SECTIONS.map((section) => `## ${section}\n合成测试资料：${section}。`).join("\n\n");
let calls = 0, mode = "ok", failedOnce = false;
const gateway = createServer(async (req, res) => {
  const parts = [];
  for await (const part of req) parts.push(part);
  const body = JSON.parse(Buffer.concat(parts).toString());
  assert.equal(req.url, "/v1/chat/completions");
  assert.equal(body.metadata.magpie_handoff_internal, "1");
  calls++;
  if (mode === "fail" || (mode === "once" && !failedOnce)) {
    failedOnce = true;
    res.writeHead(503, { "content-type": "application/json" });
    res.end('{"error":{"message":"合成失败"}}');
  } else {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ choices: [{ message: { content: mode === "empty" ? "" : summary } }] }));
  }
});
await new Promise((done) => gateway.listen(0, "127.0.0.1", done));
process.env.MSH_GATEWAY = `http://127.0.0.1:${gateway.address().port}`;
const options = { ...resolveOptions(), compressionStrategy: "gateway", statePath, compactTimeoutMs: 1000 };
const ctx = (session, protocol = "chat", extra = {}) => ({
  session, protocol, model: "xingchiapi/gpt-6.1-sol", agent: "codex", cwd: work,
  options, state: {}, ...extra,
});
const history = (n, protocol = "chat", tools = false) => {
  const items = [{ role: "user", content: "合成任务：整理文件，保留验证证据。" }];
  for (let i = 1; i <= n; i++) {
    if (tools && protocol === "chat") items.push({ role: "assistant", content: null, tool_calls: [{ id: `c${i}`, type: "function", function: { name: "read", arguments: "{}" } }] }, { role: "tool", tool_call_id: `c${i}`, content: `读取 ${i}` });
    else if (tools && protocol === "anthropic") items.push({ role: "assistant", content: [{ type: "tool_use", id: `c${i}`, name: "read", input: {} }] }, { role: "user", content: [{ type: "tool_result", tool_use_id: `c${i}`, content: `读取 ${i}` }] });
    else if (tools && protocol === "responses") items.push({ type: "reasoning", id: `r${i}`, summary: [] }, { type: "function_call", call_id: `c${i}`, name: "read", arguments: "{}" }, { type: "function_call_output", call_id: `c${i}`, output: `读取 ${i}` });
    else items.push({ role: "assistant", content: `已记录 ${i}。` }, { role: "user", content: `继续 ${i}。` });
  }
  return { model: "xingchiapi/gpt-6.1-sol", stream: true, ...(protocol === "responses" ? { input: items, instructions: "保留系统要求" } : { messages: items, ...(protocol === "anthropic" ? { system: "保留系统要求", max_tokens: 100 } : {}) }) };
};
const row = (session) => adminSnapshot().find((st) => st.key.startsWith(`s:${session}|`));
let passed = 0;
async function check(name, fn) { await fn(); passed++; console.log(`PASS ${String(passed).padStart(2,"0")} ${name}`); }
let service;
try {
  for (const protocol of ["chat", "responses", "anthropic"]) {
    await check(`${protocol} 历史回复计数，含工具循环`, async () => {
      assert.equal(countAssistantReplies(history(101, protocol), protocol), 101);
      assert.equal(countAssistantReplies(history(85, protocol, true), protocol), 85);
      assert.equal(countAssistantReplies(protocol === "responses" ? { input: "只有用户" } : { messages: [{ role: "user", content: "只有用户" }] }, protocol), 0);
    });
  }
  await check("Responses 文本块、并行工具调用、reasoning 与工具输出不重复计数", async () => {
    const input = [{ type: "reasoning" }, { type: "function_call", call_id: "a" }, { type: "function_call", call_id: "b" }, { type: "function_call_output", call_id: "a" }, { type: "function_call_output", call_id: "b" }, { type: "message", role: "assistant", content: [{ type: "output_text", text: "完成" }, { type: "output_text", text: "两个块" }] }];
    assert.equal(countAssistantReplies({ input }, "responses"), 2);
    assert.equal(countAssistantReplies({ input: [{ role: "assistant", content: "描述" }, { type: "function_call" }, { type: "function_call_output" }] }, "responses"), 1);
  });
  await check("84 不动作、85 压缩；steps/turns/context 永不触发", async () => {
    assert.equal(decideAction({ replies: 84 }, options), "none");
    assert.equal(decideAction({ replies: 85 }, options), "compact");
    assert.equal(assess({ replies: 1, steps: 999999, turns: 999999, lastInputTokens: 99999999, model: "gpt-6.1-sol" }, options).action, "none");
    const old = normalizeOptions({ stepsWatch: 1, turnsUrgent: 1, contextUrgent: 0.01 });
    assert.equal("stepsWatch" in old, false);
    assert.equal("turnsUrgent" in old, false);
    assert.equal("contextUrgent" in old, false);
  });
  await check("同一历史失败重试持久累计；onResponse 不重复增加回复尝试", async () => {
    const body = history(4);
    for (let i = 0; i < 160; i++) {
      const c = ctx("retry", "chat", { options: { ...options, autoCompact: false } });
      assert.equal(await onRequest(body, c), undefined);
      if (i === 0) await onResponse({ usage: { prompt_tokens: 99999999 } }, c);
    }
    assert.equal(row("retry").replies, 163);
    assert.equal(row("retry").attempts, 164);
    assert.equal(row("retry").steps, 160);
    assert.equal(calls, 0);
  });
  for (const protocol of ["chat", "responses", "anthropic"]) {
    await check(`${protocol} 85 条触发真实 hook 压缩，保留近期工具配对及系统要求`, async () => {
      const original = history(85, protocol, true);
      if (protocol !== "anthropic") original[protocol === "responses" ? "input" : "messages"].unshift({ role: "developer", content: "此项约束必须原样保留，不能被摘要替代。" });
      const before = structuredClone(original);
      const out = await onRequest(original, ctx(protocol, protocol));
      assert.ok(out);
      assert.equal(countAssistantReplies(out, protocol), 6);
      assert.deepEqual(original, before);
      assert.equal(out.model, original.model);
      assert.equal(out.stream, original.stream);
      if (protocol === "responses") assert.equal(out.instructions, before.instructions);
      if (protocol === "anthropic") assert.equal(out.system, before.system);
      else assert.deepEqual(out[protocol === "responses" ? "input" : "messages"][0], before[protocol === "responses" ? "input" : "messages"][0]);
      const beforeCalls = calls;
      const retry = await onRequest(original, ctx(protocol, protocol));
      assert.equal(countAssistantReplies(retry, protocol), 6);
      assert.equal(calls, beforeCalls);
      assert.equal(row(protocol).compactions, 1);
    });
  }
  await check("同会话并发请求只压缩一次", async () => {
    const before = calls;
    const out = await Promise.all([onRequest(history(85), ctx("concurrent")), onRequest(history(85), ctx("concurrent"))]);
    assert.equal(calls, before + 1);
    assert.equal(row("concurrent").compactions, 1);
    assert.ok(out.every((body) => countAssistantReplies(body) === 6));
  });
  await check("累计压缩三次后再次达到 85，自动六节交接落盘", async () => {
    for (const count of [85, 164, 243]) {
      const out = await onRequest(history(count), ctx("repeat"));
      assert.equal(countAssistantReplies(out), 6);
    }
    assert.equal(row("repeat").compactions, 3);
    const before = calls;
    await onRequest(history(322), ctx("repeat"));
    const st = row("repeat");
    assert.equal(st.status, "handedoff");
    assert.equal(calls, before);
    const text = readFileSync(st.handoffPath, "utf8");
    for (const section of SECTIONS) assert.ok(text.includes(`## ${section}\n`));
    assert.ok(existsSync(st.handoffPath.replace(/\.md$/, ".history.json")));
  });
  await check("压缩调用重试两次失败后立即交接，无需会话模型写文档", async () => {
    mode = "fail";
    const before = calls;
    await onRequest(history(85), ctx("failed"));
    assert.equal(calls, before + 2);
    assert.equal(row("failed").status, "handedoff");
    assert.equal(row("failed").compactions, 0);
    mode = "ok";
  });
  await check("一次摘要失败后重试成功，压缩次数只加一", async () => {
    mode = "once"; failedOnce = false;
    const before = calls;
    await onRequest(history(85), ctx("retry-summary"));
    assert.equal(calls, before + 2);
    assert.equal(row("retry-summary").compactions, 1);
    assert.equal(row("retry-summary").status, "active");
    mode = "ok";
  });
  await check("空摘要重试失败会交接；宿主取消不提交压缩结果", async () => {
    mode = "empty";
    const before = calls;
    await onRequest(history(85), ctx("empty-summary"));
    assert.equal(calls, before + 2);
    assert.equal(row("empty-summary").status, "handedoff");
    mode = "ok";
    const controller = new AbortController(); controller.abort();
    const cancelledCalls = calls;
    await onRequest(history(85), ctx("cancelled", "chat", { signal: controller.signal }));
    assert.equal(calls, cancelledCalls);
    assert.equal(row("cancelled").compactions, 0);
  });
  await check("重启进程后摘要投影、压缩次数和永不交接开关仍生效", async () => {
    const body = history(85);
    await onRequest(body, ctx("restart"));
    await adminAction(row("restart").key, "never", options);
    const script = `import {onRequest,adminSnapshot} from './session-handoff.hooks.mjs'; import {countAssistantReplies} from './history.mjs'; const c=${JSON.stringify(ctx("restart"))}; const out=await onRequest(${JSON.stringify(body)},c); const s=adminSnapshot().find(s=>s.key==='s:restart|main'); console.log(JSON.stringify({replies:countAssistantReplies(out),compactions:s.compactions,neverHandoff:s.neverHandoff}));`;
    const before = calls;
    const result = JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", script], { cwd: process.cwd(), windowsHide: true, encoding: "utf8", timeout: 5000 }));
    assert.deepEqual(result, { replies: 6, compactions: 1, neverHandoff: true });
    assert.equal(calls, before);
  });
  await check("永不交接：超过三次仍压缩，失败也不自动交接，手动仍可交接", async () => {
    await onRequest(history(2), ctx("never"));
    const key = row("never").key;
    assert.equal((await adminAction(key, "never", options)).neverHandoff, true);
    for (const n of [85, 164, 243, 322]) await onRequest(history(n), ctx("never"));
    assert.equal(row("never").compactions, 4);
    mode = "fail";
    await onRequest(history(401), ctx("never"));
    assert.equal(row("never").status, "active");
    assert.ok(row("never").lastError.includes("503"));
    assert.equal((await adminAction(key, "handoff", options)).status, "handedoff");
    mode = "ok";
  });
  await check("关闭自动压缩只停压缩，不新增交接触发条件；次数上限仍有效", async () => {
    const before = calls;
    await onRequest(history(85), ctx("off", "chat", { options: { ...options, autoCompact: false } }));
    assert.equal(row("off").status, "active");
    assert.equal(calls, before);
    assert.equal(decideAction({ replies: 85, compactions: 3 }, { ...options, autoCompact: false }), "handoff");
    assert.equal(decideAction({ replies: 85, neverHandoff: true }, { ...options, autoCompact: false }), "none");
  });
  await check("子线程按自身历史独立计数和压缩次数", async () => {
    const a = history(85); a.client_metadata = { thread_id: "child-a" };
    const b = history(3); b.client_metadata = { thread_id: "child-b" };
    await onRequest(a, ctx("parent")); await onRequest(b, ctx("parent"));
    assert.equal(adminSnapshot().find((st) => st.key === "t:child-a").compactions, 1);
    assert.equal(adminSnapshot().find((st) => st.key === "t:child-b").replies, 3);
    const c = history(2); c.messages[0].content = "子线程 C 的独立任务";
    const d = history(3); d.messages[0].content = "子线程 D 的独立任务";
    await onRequest(c, ctx("parent", "chat", { kind: "subagent" }));
    await onRequest(d, ctx("parent", "chat", { kind: "subagent" }));
    const children = adminSnapshot().filter((st) => st.key.startsWith("s:parent|subagent#"));
    assert.equal(children.length, 2);
    assert.deepEqual(children.map((st) => st.replies), [2, 3]);
  });
  await check("客户端自行压缩或编辑历史后不误套旧摘要", async () => {
    await onRequest(history(85), ctx("reset"));
    const original = history(2); original.messages[0].content = "客户端新摘要";
    assert.equal(await onRequest(original, ctx("reset")), undefined);
    assert.equal(row("reset").replies, 2);
    assert.equal(row("reset").compactions, 1);
    assert.equal(row("reset").projection, null);
  });
  await check("只监测指定四个模型，缺失 cwd 不谎报已交接", async () => {
    assert.equal(modelWatched("xingchiapi/other", { models: ["xingchiapi/*"] }), false);
    assert.equal(await onRequest(history(85), ctx("skip", "chat", { model: "other" })), undefined);
    await onRequest(history(1), ctx("no-cwd", "chat", { cwd: "" }));
    const result = await adminAction(row("no-cwd").key, "handoff", options);
    assert.equal(result.ok, false);
    assert.equal(row("no-cwd").status, "active");
  });
  await check("立即交接 HTTP 后端入口真实生成文件；永不交接入口有效", async () => {
    const body = history(4);
    body.messages.unshift({ role: "user", content: "# AGENTS.md instructions\n这是合成环境上下文，不能当任务目标。" });
    await onRequest(body, ctx("http"));
    const key = row("http").key;
    service = createService(options, null, { standalone: true });
    await service.listen(0);
    const base = `http://127.0.0.1:${service.server.address().port}`;
    const post = async (action) => {
      const response = await fetch(base + "/api/action", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key, action }) });
      return { status: response.status, body: await response.json() };
    };
    assert.equal((await post("never")).body.neverHandoff, true);
    const result = await post("handoff");
    assert.equal(result.status, 200);
    assert.equal(result.body.status, "handedoff");
    assert.ok(existsSync(result.body.path));
    assert.ok(readFileSync(result.body.path, "utf8").includes("## 目标\n合成任务：整理文件，保留验证证据。"));
    assert.equal((await post("force")).status, 400);
  });
  await check("UI 与落盘事件只由回复数分档，压缩前后与北京时间可追溯", async () => {
    const views = sessionViews({ rows: [{ key: "read-only", replies: 3, steps: 50000, turns: 50000, ratio: 2, status: "active" }], options });
    assert.equal(views[0].level, "low");
    const events = readFileSync(join(dir, "events.jsonl"), "utf8").trim().split("\n").map(JSON.parse);
    const compact = events.find((event) => event.kind === "compact");
    assert.equal(compact.before, 85); assert.equal(compact.after, 6);
    assert.ok(compact.at.endsWith("+08:00"));
    assert.ok(readSessions(options).some((row) => row.neverHandoff));
  });
  console.log(`all tests passed (${passed} checks)`);
  console.log(`证据目录：${dir}`);
} finally {
  if (service) await service.close();
  gateway.close(); gateway.closeAllConnections();
}
