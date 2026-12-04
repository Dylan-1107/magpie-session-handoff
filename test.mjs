// 合成对话直接经过钩子，不调用模型；运行 npm test。
import assert from "node:assert";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from 'node:url';
import { command, readEvents, readJSON, paths, atomicJSON } from './lib/storage.mjs';
import { modelWatched, resolveOptions } from './pressure.mjs';
import { firstUserTitle } from './turn.mjs';

const runtime = fileURLToPath(new URL('./verification/runtime/', import.meta.url));
mkdirSync(runtime, { recursive: true });
const dir = mkdtempSync(join(runtime, 'hooks-'));
const statePath = join(dir, "state.json");
const debugLog = join(dir, "debug.log");

const { onRequest, onResponse } = await import("./session-handoff.hooks.mjs");

const baseOpts = {
  enabled: true,
  models: ["gpt-6.1-sol"],
  turnsWatch: 99,
  turnsSoft: 99,
  turnsUrgent: 99,
  handoffDir: ".magpie/handoffs",
  language: "zh",
  statePath,
  debugLog,
};
// Conversation A: steps drive the level. 2=watch, 4=recommended, 6=urgent.
const optsA = {
  ...baseOpts,
  stepsWatch: 2, stepsSoft: 4, stepsUrgent: 6,
  contextWatch: 0.99, contextSoft: 0.99, contextUrgent: 0.99,
  modelWindows: { "gpt-6.1-sol": 1000000 },
};
// Conversation B: context ratio drives the level (window 1000).
const optsB = {
  ...baseOpts,
  stepsWatch: 99, stepsSoft: 99, stepsUrgent: 99,
  contextWatch: 0.4, contextSoft: 0.6, contextUrgent: 0.85,
  modelWindows: { "gpt-6.1-sol": 1000 },
};

const ctx = (options, extra = {}) => ({
  protocol: "chat",
  model: "gpt-6.1-sol",
  agent: "codex",
  cwd: "/tmp/work",
  options,
  state: {},
  ...extra,
});
const textOf = (m) => typeof m?.content === "string" ? m.content : JSON.stringify(m?.content ?? "");
const TOOLS = [{ type: "function", function: { name: "shell" } }];
const chatBody = (messages) => ({ model: "gpt-6.1-sol", tools: TOOLS, messages });
const reply = (tokens, toolCall = false) => ({
  choices: [{ finish_reason: toolCall ? "tool_calls" : "stop", message: toolCall ? {} : { content: "ok" } }],
  usage: { prompt_tokens: tokens },
});

// --- Guards ---------------------------------------------------------------
{
  const c = ctx(optsA, { model: "deepseek-v4.1-flash", session: "sess-x" });
  assert.equal(await onRequest(chatBody([{ role: "user", content: "hi" }]), c), undefined, "unlisted model passes through");
  const c2 = ctx(optsA, { session: "sess-x" });
  assert.equal(
    await onRequest({ model: "gpt-6.1-sol", messages: [{ role: "user", content: "hi" }] }, c2),
    undefined,
    "tool-less request passes through",
  );
}

// --- Conversation A: steps -----------------------------------------------
{
  const S = "sess-a";
  const hist = [{ role: "system", content: "agent" }];

  // step 1: first user turn, low.
  hist.push({ role: "user", content: "start the job" });
  let c = ctx(optsA, { session: S });
  assert.equal(await onRequest(chatBody(hist), c), undefined, "step 1 is low");
  await onResponse(reply(100, true), c);

  // step 2: a new user turn at watch -> inject, original untouched.
  hist.push(
    { role: "assistant", content: "", tool_calls: [{ id: "1" }] },
    { role: "tool", content: "r" },
    { role: "user", content: "keep going" },
  );
  c = ctx(optsA, { session: S });
  const body = chatBody(hist);
  const out = await onRequest(body, c);
  assert.ok(out, "watch injects on a user turn");
  assert.ok(textOf(out.messages.at(-1)).includes('<session-pressure level="watch"'), "watch block present");
  assert.ok(!JSON.stringify(body).includes("session-pressure"), "original untouched");
  await onResponse(reply(120, true), c);

  // step 3: tool step, same level -> re-injected with fresh numbers (the
  // client resends a clean history, so the block must ride every request).
  hist.push(
    { role: "assistant", content: "", tool_calls: [{ id: "2" }] },
    { role: "tool", content: "r2" },
  );
  c = ctx(optsA, { session: S });
  const out3 = await onRequest(chatBody(hist), c);
  assert.ok(out3, "same level tool step re-injects");
  const users3 = out3.messages.filter((m) => m.role === "user");
  assert.ok(textOf(users3.at(-1)).includes('steps="3"'), "fresh step count in the block");
  await onResponse(reply(130, true), c);

  // step 4: tool step, level rises to recommended -> inject into last user turn.
  hist.push(
    { role: "assistant", content: "", tool_calls: [{ id: "3" }] },
    { role: "tool", content: "r3" },
  );
  c = ctx(optsA, { session: S });
  const out4 = await onRequest(chatBody(hist), c);
  assert.ok(out4, "level rise injects even mid-turn");
  const userTurns = out4.messages.filter((m) => m.role === "user");
  assert.ok(textOf(userTurns.at(-1)).includes('level="recommended"'), "recommended block on last user turn");
  await onResponse(reply(140, false), c);
}

// --- Conversation B: context ratio ----------------------------------------
{
  const S = "sess-b";
  const hist = [{ role: "user", content: "long task" }];
  let c = ctx(optsB, { session: S });
  assert.equal(await onRequest(chatBody(hist), c), undefined, "no usage yet, low");
  await onResponse(reply(700, true), c); // ratio 0.70 -> recommended
  hist.push(
    { role: "assistant", content: "", tool_calls: [{ id: "1" }] },
    { role: "tool", content: "r" },
    { role: "user", content: "next part" },
  );
  c = ctx(optsB, { session: S });
  const out = await onRequest(chatBody(hist), c);
  assert.ok(out, "context-driven level injects on next user turn");
  assert.ok(textOf(out.messages.at(-1)).includes('level="recommended"'), "recommended from ratio");
  await onResponse(reply(710, false), c);
}

// --- Responses protocol ----------------------------------------------------
{
  const mk = () => ctx(optsA, { protocol: "responses", session: "sess-c" });
  let c = mk();
  assert.equal(
    await onRequest({ model: "gpt-6.1-sol", tools: [{ type: "function", name: "shell" }], input: "do the thing" }, c),
    undefined,
    "responses step 1 low",
  );
  await onResponse({ status: "completed", output: [], usage: { input_tokens: 10 } }, c);
  c = mk();
  const out = await onRequest(
    { model: "gpt-6.1-sol", tools: [{ type: "function", name: "shell" }], input: "do the thing" },
    c,
  );
  assert.ok(out && typeof out.input === "string" && out.input.includes("<session-pressure"), "responses string input appended");
}

// --- Provider-prefixed model ids (what the gateway actually hands over) ---
{
  const S = "sess-p";
  const hist = [{ role: "user", content: "prefixed model test" }];
  let c = ctx(optsA, { session: S, model: "xingchiapi/gpt-6.1-sol" });
  assert.equal(await onRequest(chatBody(hist), c), undefined, "prefixed step 1 low");
  await onResponse(reply(100, true), c);
  hist.push({ role: "user", content: "again" });
  c = ctx(optsA, { session: S, model: "xingchiapi/gpt-6.1-sol" });
  const out = await onRequest(chatBody(hist), c);
  assert.ok(out, "provider-prefixed model id is watched and injected");
}

// --- Garbage never throws ---------------------------------------------------
{
  const c = ctx(optsA, { session: "sess-a" });
  assert.equal(await onRequest(null, c), undefined);
  assert.equal(await onRequest("nope", c), undefined);
  assert.equal(await onRequest({}, c), undefined);
  assert.equal(await onResponse(null, c), undefined);
}

// --- State persisted ---------------------------------------------------------
{
  const rows = JSON.parse(readFileSync(statePath, "utf8"));
  assert.ok(Array.isArray(rows) && rows.length >= 3, `state persisted, got ${rows.length}`);
  const a = rows.find((r) => r.key.includes("sess-a"));
  assert.ok(a && a.steps >= 4, `conversation A counted steps, got ${a?.steps}`);
}

// 新增：首条用户标题与客户端，排除 Codex 的环境块与线程 ID。
{
  const body = { tools: TOOLS, client_metadata: { thread_id: 'test-thread' }, input: [
    { role: 'user', content: [{ type: 'input_text', text: '<environment_context>test</environment_context>' }] },
    { role: 'user', content: [{ type: 'input_text', text: '把会话交接做好。'.repeat(15) }] },
  ] };
  const expected = '把会话交接做好。'.repeat(15).slice(0, 80);
  assert.equal(firstUserTitle(body, 'responses'), expected);
  const c = ctx(optsA, { session: 'title-case', protocol: 'responses', agent: 'claude-code', cwd: dir });
  await onRequest(body, c);
  const row = readJSON(statePath, []).find(s => s.key.startsWith('s:title-case#'));
  assert.equal(row.title, expected); assert.equal(row.agent, 'claude-code'); assert.equal(row.cwd, dir);
}

// 新增：另外两种协议保持请求形状、缓存 token 语义与连续工具轮次。
for (const protocol of ['anthropic', 'gemini']) {
  const options = { ...optsB, models: ['test-provider/*'], modelWindows: { 'test-provider/test-model': 1000 } };
  const body = protocol === 'anthropic'
    ? { model: 'test-model', system: '测试', tools: [{ name: 'shell', input_schema: {} }], messages: [{ role: 'user', content: [{ type: 'text', text: '协议测试任务' }] }] }
    : { tools: [{ functionDeclarations: [{ name: 'shell' }] }], contents: [{ role: 'user', parts: [{ text: '协议测试任务' }] }] };
  const c = ctx(options, { protocol, model: 'test-provider/test-model', session: 'protocol-' + protocol });
  assert.equal(await onRequest(body, c), undefined);
  const reply = protocol === 'anthropic'
    ? { usage: { input_tokens: 200, cache_read_input_tokens: 300, cache_creation_input_tokens: 200 } }
    : { usageMetadata: { promptTokenCount: 700 } };
  await onResponse(reply, c);
  const withTools = structuredClone(body);
  if (protocol === 'anthropic') withTools.messages.push({ role: 'assistant', content: [] }, { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'one', content: '完成' }] });
  else withTools.contents.push({ role: 'model', parts: [{ functionCall: { name: 'shell', args: {} } }] }, { role: 'user', parts: [{ functionResponse: { name: 'shell', response: {} } }] });
  const original = JSON.stringify(withTools);
  const out = await onRequest(withTools, ctx(options, { protocol, model: 'test-provider/test-model', session: 'protocol-' + protocol }));
  assert.ok(JSON.stringify(out).includes('level=\\"recommended\\"'));
  assert.equal(JSON.stringify(withTools), original);
  const row = readJSON(statePath, []).find(s => s.key.startsWith('s:protocol-' + protocol));
  assert.equal(row.turns, 1); assert.equal(row.steps, 2); assert.equal(row.lastInputTokens, 700);
  assert.equal(row.samples.at(-1).ratio, .7);
}

// 新增：全供应商与单模型范围互不串扰。
{
  const o = resolveOptions({ models: ['vendor-a/*', 'vendor-b/model-one'] });
  assert.equal(modelWatched('magpie/vendor-a/any-model', o), true);
  assert.equal(modelWatched('vendor-b/model-one', o), true);
  assert.equal(modelWatched('vendor-c/model-one', o), false);
  assert.equal(modelWatched('vendor-b/model-two', o), false);
}

// 新增：立即提醒只消费一次；忽略、接手均零计数零注入，恢复后继续。
{
  const o = { ...optsA, stepsWatch: 60, stepsSoft: 80, stepsUrgent: 92 };
  const context = () => ctx(o, { session: 'commands', cwd: dir });
  const body = chatBody([{ role: 'user', content: '命令测试任务' }]);
  await onRequest(body, context());
  const key = readJSON(statePath, []).find(s => s.key.startsWith('s:commands#')).key;
  const before = readEvents(o, key).length;
  const forced = command(o, key, 'force');
  const out = await onRequest(body, context());
  assert.ok(textOf(out.messages[0]).includes('level="urgent"'));
  assert.equal(readJSON(statePath, []).find(s => s.key === key).forceConsumed, forced.force);
  assert.equal(await onRequest(body, context()), undefined);
  assert.equal(readEvents(o, key).length, before + 1);
  for (const action of ['mute', 'handled']) {
    command(o, key, action);
    const start = readJSON(statePath, []).find(s => s.key === key);
    for (let i = 0; i < 3; i++) assert.equal(await onRequest(body, context()), undefined);
    const end = readJSON(statePath, []).find(s => s.key === key);
    assert.equal(end.steps, start.steps); assert.equal(end.turns, start.turns); assert.equal(end.updatedAt, start.updatedAt);
  }
  command(o, key, 'resume'); await onRequest(body, context());
  const row = readJSON(statePath, []).find(s => s.key === key);
  assert.equal(row.status, 'active'); assert.equal(row.steps, 4); assert.equal(row.samples.length, 4);
}

// 新增：目录窗口缓存优先于旧配置；名单外和无工具请求不能创建状态。
{
  atomicJSON(join(paths(optsA).root, 'model-windows.json'), { 'cache/model': 2000 });
  const options = { ...optsB, models: ['cache/*'], modelWindows: { 'cache/model': 1000 } };
  const c = ctx(options, { model: 'cache/model', session: 'window-cache' });
  await onRequest(chatBody([{ role: 'user', content: '缓存测试' }]), c);
  await onResponse(reply(500), c);
  assert.equal(readJSON(statePath, []).find(s => s.key.startsWith('s:window-cache#')).samples.at(-1).ratio, .25);
  const before = readFileSync(statePath, 'utf8');
  await onRequest(chatBody([{ role: 'user', content: '旁路' }]), ctx(options, { model: 'other/model', session: 'must-not-exist' }));
  await onRequest({ messages: [{ role: 'user', content: '旁路' }] }, c);
  await onRequest(chatBody([{ role: 'user', content: '旁路' }]), ctx({ ...options, enabled: false }, { model: 'cache/model' }));
  assert.equal(readFileSync(statePath, 'utf8'), before);
}

// 新增：重复块不追加；坏命令文件和无法落盘都不让请求报错。
{
  const o = { ...optsA, stepsWatch: 1 };
  const body = chatBody([{ role: 'user', content: '已有提示\n<session-pressure level="watch">旧提示</session-pressure>' }]);
  const original = JSON.stringify(body);
  assert.equal(await onRequest(body, ctx(o, { session: 'already-present' })), undefined);
  assert.equal(JSON.stringify(body), original);
  writeFileSync(paths(o).commands, '{bad');
  assert.ok(await onRequest(chatBody([{ role: 'user', content: '坏命令文件' }]), ctx(o, { session: 'broken-command' })));
  const impossible = join(dir, 'a-file'); writeFileSync(impossible, '占位');
  const isolated = await import('./session-handoff.hooks.mjs?unwritable');
  const out = await isolated.onRequest(chatBody([{ role: 'user', content: '只读落盘失败' }]), ctx({ ...o, statePath: join(impossible, 'state.json') }, { session: 'unwritable' }));
  assert.ok(out);
}

console.log('原有用例全部通过；新增标题、四协议、范围、命令、事件、曲线采样、目录缓存与异常旁路全部通过。');
