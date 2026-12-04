// Push one synthetic conversation over the watch line against the frame
// state, so the page can be seen changing while it is open. It calls the
// real hooks, not the gateway.
//
// Usage: node tools/simulate-traffic.mjs [steps]

import { resolve } from "node:path";

const steps = Math.max(61, Number(process.argv[2] || 96));
const statePath = resolve(".fixture/state/state.json");

const { onRequest, onResponse } = await import("../session-handoff.hooks.mjs");

const options = {
  enabled: true,
  models: ["gpt-6.1-sol"],
  stepsWatch: 60,
  stepsSoft: 80,
  stepsUrgent: 92,
  turnsWatch: 30,
  turnsSoft: 50,
  turnsUrgent: 70,
  contextWatch: 0.4,
  contextSoft: 0.6,
  contextUrgent: 0.85,
  modelWindows: { "gpt-6.1-sol": 1050000 },
  handoffDir: ".magpie/handoffs",
  language: "zh",
  statePath,
};
const ctx = { protocol: "chat", model: "xingchiapi/gpt-6.1-sol", agent: "codex", cwd: resolve(".fixture/work/orion"), options, state: {} };
const tools = [{ type: "function", function: { name: "shell" } }];
const history = [
  { role: "system", content: "fixture agent" },
  { role: "user", content: "实时验证：把请求数刷过留意档，观察页面是否跟着变" },
];
let injected = 0;
for (let i = 1; i <= steps; i++) {
  if (i > 1) {
    history.push(
      { role: "assistant", content: "", tool_calls: [{ id: String(i) }] },
      { role: "tool", content: "ok" },
    );
  }
  const body = { model: "xingchiapi/gpt-6.1-sol", tools, messages: history };
  ctx.state = {};
  const out = await onRequest(body, ctx);
  if (out) {
    injected++;
    const last = [...(out.messages || [])].reverse().find((m) => m.role === "user");
    const text = typeof last?.content === "string" ? last.content : JSON.stringify(last?.content ?? "");
    const level = /level="([^"]+)"/.exec(text)?.[1] || "?";
    if (i === 30 || i === 60 || i === 80 || i === 92 || i === steps) console.log(`step ${i}: injected ${level}`);
  }
  await onResponse({ choices: [{ finish_reason: "tool_calls", message: {} }], usage: { prompt_tokens: 12000 + i * 14000 } }, ctx);
}
console.log(`done: ${steps} requests, ${injected} injections, session in ${statePath}`);
