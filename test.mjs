// Self-test: synthetic conversations through the hooks, no gateway needed.
// Run: node test.mjs
import assert from "node:assert";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("./verification/tmp/", import.meta.url));
mkdirSync(root, { recursive: true });
const dir = mkdtempSync(join(root, "hooks-"));
process.env.MAGPIE_HANDOFF_WORKDIR = dir;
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

// 新增行为沿用同一批合成会话，不向真实网关或模型发请求。
{
  const rows = () => JSON.parse(readFileSync(statePath, "utf8"));
  const a = rows().find((s) => s.key.includes("sess-a"));
  assert.equal(a.title, "start the job");
  assert.equal(a.agent, "codex");
  const events = readFileSync(join(dir, "events.jsonl"), "utf8").trim().split("\n").map(JSON.parse);
  assert.ok(events.some((e) => e.key === a.key && e.level === "watch" && e.kind === "inject"));
  assert.ok(events.every((e) => typeof e.ts === "number" && typeof e.ratio === "number"));

  const commandPath = join(dir, "commands.json");
  const request = chatBody([{ role: "user", content: "start the job" }]);
  const before = a.steps;
  writeFileSync(commandPath, JSON.stringify({ [a.key]: { action: "mute", updatedAt: 1 } }));
  assert.equal(await onRequest(request, ctx(optsA, { session: "sess-a" })), undefined);
  assert.equal(rows().find((s) => s.key === a.key).steps, before, "mute 不计数");
  assert.equal(rows().find((s) => s.key === a.key).status, "muted");
  writeFileSync(commandPath, JSON.stringify({ [a.key]: { action: "handled", updatedAt: 2 } }));
  await onRequest(request, ctx(optsA, { session: "sess-a" }));
  assert.equal(rows().find((s) => s.key === a.key).status, "handled");

  const quiet = { ...optsA, stepsWatch: 999, stepsSoft: 999, stepsUrgent: 999 };
  writeFileSync(commandPath, JSON.stringify({ [a.key]: { action: "force", updatedAt: 3 } }));
  assert.equal(await onRequest({ messages: request.messages }, ctx(quiet, { session: "sess-a" })), undefined, "无工具不消费 force");
  assert.ok(!JSON.parse(readFileSync(commandPath, "utf8"))[a.key].consumedAt);
  const forced = await onRequest(request, ctx(quiet, { session: "sess-a" }));
  assert.ok(JSON.stringify(forced).includes('level=\\"urgent\\"'), "force 无条件 urgent");
  assert.ok(JSON.parse(readFileSync(commandPath, "utf8"))[a.key].consumedAt, "force 留下消费时间");
  assert.equal(await onRequest(request, ctx(quiet, { session: "sess-a" })), undefined, "force 只消费一次");

  const overridePath = join(dir, "overrides.json");
  writeFileSync(overridePath, JSON.stringify({ stepsWatch: 1, stepsSoft: 500, stepsUrgent: 999 }));
  assert.ok(await onRequest(request, ctx(quiet, { session: "sess-a" })), "文件覆盖 ctx.options");
  writeFileSync(overridePath, JSON.stringify({ enabled: false }));
  const current = rows().find((s) => s.key === a.key).steps;
  assert.equal(await onRequest(request, ctx(quiet, { session: "sess-a" })), undefined);
  assert.equal(rows().find((s) => s.key === a.key).steps, current, "总开关立即生效");
  writeFileSync(overridePath, "broken");
  await onRequest(request, ctx(quiet, { session: "sess-a" }));
  assert.equal(rows().find((s) => s.key === a.key).steps, current + 1, "坏 overrides 回退 ctx 配置");

  const thread = ctx(quiet, { protocol: "responses", session: "title-thread" });
  await onRequest({ tools: TOOLS, client_metadata: { thread_id: "thread-id" }, input: [{ role: "user", content: "# AGENTS.md instructions\n系统内容" }, { role: "user", content: [{ type: "input_text", text: "真实标题".repeat(40) }] }] }, thread);
  const titled = rows().find((s) => s.key.includes("title-thread"));
  assert.equal([...titled.title].length, 80);
  assert.ok(titled.title.startsWith("真实标题"), "标题不使用 thread id 或指令块");

  // 补齐四协议保护，模型名单外不产生行。
  for (const protocol of ["anthropic", "gemini"]) {
    const c = ctx({ ...quiet, stepsWatch: 1 }, { protocol, session: `proto-${protocol}` });
    const b = protocol === "gemini" ? { tools: [{ functionDeclarations: [{ name: "shell" }] }], contents: [{ role: "user", parts: [{ text: "协议验收" }] }] } : { system: "agent", tools: [{ name: "shell" }], messages: [{ role: "user", content: "协议验收" }] };
    const output = await onRequest(b, c);
    assert.ok(JSON.stringify(output).includes("session-pressure"));
    assert.ok(!JSON.stringify(b).includes("session-pressure"));
  }
}

console.log("all hook tests passed（原有用例 + overrides/commands/events/title/agent/四协议）");
