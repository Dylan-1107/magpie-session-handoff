// Self-test: synthetic conversations through the hooks, no gateway needed.
// Run: node test.mjs
import assert from "node:assert";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "msh-test-"));
const statePath = join(dir, "state.json");
const debugLog = join(dir, "debug.log");

const { onRequest, onResponse, adminInit, adminAction } = await import("./session-handoff.hooks.mjs");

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

// --- force / mute / handled, title and samples ---------------------------
const optsC = {
  ...baseOpts,
  models: ["gpt-6.1-sol", "xingchiapi/*"],
  stepsWatch: 99, stepsSoft: 99, stepsUrgent: 99,
  contextWatch: 0.99, contextSoft: 0.99, contextUrgent: 0.99,
  modelWindows: { "gpt-6.1-sol": 1000000 },
};
{
  const S = "sess-cmd";
  const hist = [{ role: "user", content: "a command session" }];
  let c = ctx(optsC, { session: S, model: "xingchiapi/gpt-6.1-sol" });
  c.state = {};
  assert.equal(await onRequest(chatBody(hist), c), undefined, "command session starts low");
  const key = c.state.sessionHandoff?.key;
  assert.ok(key, "the hook tells the host its key");

  // A force asks for one urgent block even at a low level.
  let r = adminAction(key, "force", optsC);
  assert.ok(r.ok && r.force, "force is accepted");
  hist.push(
    { role: "assistant", content: "", tool_calls: [{ id: "c1" }] },
    { role: "tool", content: "r" },
    { role: "user", content: "next after force" },
  );
  c = ctx(optsC, { session: S, model: "xingchiapi/gpt-6.1-sol" });
  c.state = {};
  const forced = await onRequest(chatBody(hist), c);
  assert.ok(forced, "force injects");
  assert.ok(textOf(forced.messages.at(-1)).includes('level="urgent"'), "force uses the urgent block");

  // Muted and handled sessions stop counting and never inject.
  r = adminAction(key, "mute", optsC);
  assert.equal(r.status, "muted");
  let rows = JSON.parse(readFileSync(statePath, "utf8"));
  let row = rows.find((x) => x.key === key);
  assert.ok(row, "the command session is in state");
  assert.equal(row.title, "a command session", "title is the first user message");
  assert.equal(row.agent, "codex", "agent is recorded");
  assert.equal(row.modelId, "xingchiapi/gpt-6.1-sol", "the routed model id is recorded");
  const stepsMuted = row.steps;
  const muted = await onRequest(
    chatBody([...hist, { role: "user", content: "while muted" }]),
    ctx(optsC, { session: S }),
  );
  assert.equal(muted, undefined, "a muted session passes through untouched");
  rows = JSON.parse(readFileSync(statePath, "utf8"));
  assert.equal(rows.find((x) => x.key === key).steps, stepsMuted, "muted sessions do not count");

  r = adminAction(key, "resume", optsC);
  assert.equal(r.status, "active");
  c = ctx(optsC, { session: S });
  c.state = {};
  await onRequest(chatBody([...hist, { role: "user", content: "after resume" }]), c);
  await onResponse(reply(100), c);
  rows = JSON.parse(readFileSync(statePath, "utf8"));
  assert.equal(rows.find((x) => x.key === key).steps, stepsMuted + 1, "resume counts again");

  r = adminAction(key, "handled", optsC);
  assert.equal(r.status, "handled");
  const handled = await onRequest(
    chatBody([...hist, { role: "user", content: "after handled" }]),
    ctx(optsC, { session: S }),
  );
  assert.equal(handled, undefined, "a handled session passes through untouched");

  assert.equal(adminAction(key, "bogus", optsC).ok, false, "an unknown action is refused");
  assert.equal(adminAction("s:nope#x", "mute", optsC).ok, false, "an unknown session is refused");

  const events = readFileSync(join(dir, "events.jsonl"), "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  for (const kind of ["force", "mute", "resume", "handled"]) {
    assert.ok(events.some((e) => e.key === key && e.kind === kind), `events.jsonl has ${kind}`);
  }
  assert.ok(readFileSync(join(dir, "samples.jsonl"), "utf8").trim().length > 0, "samples.jsonl is written");
}

// --- provider wildcards and a bounded title -------------------------------
{
  assert.ok(
    await onRequest(
      chatBody([{ role: "user", content: "wildcard model" }]),
      ctx({ ...optsC, models: ["xingchiapi/*"] }, { session: "sess-wild", model: "xingchiapi/gpt-6.1-sol" }),
    ) === undefined,
    "a provider wildcard starts low",
  );
  const long = "这是一条很长的第一条用户消息".repeat(12);
  const S = "sess-title";
  const c = ctx(optsC, { session: S });
  c.state = {};
  await onRequest(chatBody([{ role: "user", content: long }]), c);
  await onResponse(reply(10), c);
  const rows = JSON.parse(readFileSync(statePath, "utf8"));
  const row = rows.find((x) => x.base === `s:${S}`);
  assert.ok(row && row.title, "a long first message gets a title");
  assert.ok([...row.title].length <= 80, `title is at most 80 characters, got ${[...row.title].length}`);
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
