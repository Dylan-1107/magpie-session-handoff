// Self-test: synthetic conversations through the hooks, no gateway needed.
// Run: node test.mjs
import assert from "node:assert";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "msh-test-"));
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

console.log("all tests passed");
