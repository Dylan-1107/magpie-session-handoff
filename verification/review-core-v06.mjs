// 核心审查复现：只调用本机产品函数，不访问网关或付费模型。
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import * as hooks from "../session-handoff.hooks.mjs";
import * as middleware from "../session-handoff.middleware.mjs";
import { SIGNAL_MARKER } from "../native.mjs";
import { makeProjection } from "../history.mjs";
import { readSession, writeSession, withSessionLock, statePaths } from "../state.mjs";

const stamp = () => new Date(Date.now() + 8 * 3600000).toISOString().replace("Z", "+08:00");
const project = resolve(import.meta.dirname, "..");
const runtime = join(project, "verification/.runtime", `review-core-${randomUUID()}`);
mkdirSync(runtime, { recursive: true });
const results = { at: stamp(), modelCalls: 0, runtime, hashes: {}, cases: [] };
for (const name of ["native.mjs", "session-handoff.hooks.mjs", "session-handoff.middleware.mjs", "pressure.mjs"])
  results.hashes[name] = createHash("sha256").update(readFileSync(join(project, name))).digest("hex");
const options = (id, more = {}) => ({ statePath: join(runtime, id, "state.json"), replyThreshold: 85, outputItemThreshold: 0, ...more });
const body = (id, outputs = 0) => ({ model: "gpt-6.2-sol", metadata: { thread_id: id }, input: [{ role: "user", content: "审查任务" }, ...Array.from({ length: outputs }, (_, n) => ({ type: "reasoning", id: `r${n}`, summary: [] }))] });
const context = (o) => ({ agent: "codex", protocol: "responses", options: o, state: {} });
async function seed(id, o, values) {
  const key = `t:${id}`;
  await withSessionLock(o, key, () => writeSession(o, { key, status: "active", neverHandoff: false, ...values.record }, { ...readSession(o, key).counters, ...values.counters }));
}
async function check(name, fn) {
  try { const evidence = await fn(); results.cases.push({ name, ...evidence }); }
  catch (error) { results.cases.push({ name, harnessError: String(error.stack) }); }
  console.log(JSON.stringify(results.cases.at(-1)));
}
await check("cap-crossing-signal", async () => {
  const id = "cap", o = options(id);
  await seed(id, o, { counters: { attempts: 84, replies: 84, compactions: 3 } });
  const ctx = context(o), out = await hooks.onRequest(body(id), ctx);
  assert.equal(out?.[SIGNAL_MARKER], undefined);
  return { status: "已修复验证通过", marker: false, stored: readSession(o, `t:${id}`).counters };
});
await check("output-reconciliation-persistence", async () => {
  const id = "outputs", o = options(id);
  await seed(id, o, { counters: { attempts: 1, replies: 1, outputAttempts: 1, outputs: 1 } });
  const first = context(o);
  await hooks.onRequest(body(id, 100), first);
  const afterHigh = readSession(o, `t:${id}`).counters;
  await hooks.onResponse({ status: "completed", output: [{ role: "assistant", content: "完成" }] }, { ...first, success: true });
  await hooks.onRequest(body(id, 1), context(o));
  const afterShort = readSession(o, `t:${id}`).counters;
  return { status: afterShort.outputs >= 100 ? "通过" : "确认缺陷", afterHigh, afterShort, expected: "同epoch持久outputs不可从100降至2" };
});
await check("same-epoch-response-snapshot", async () => {
  const id = "concurrent", o = options(id), a = context(o), b = context(o);
  await hooks.onRequest({ ...body(id), input: [{ role: "user", content: "请求A" }] }, a);
  await hooks.onRequest({ ...body(id), input: [{ role: "user", content: "请求B" }] }, b);
  await hooks.onResponse({ status: "completed", id: "response-B", output: [] }, { ...b, success: true });
  await hooks.onResponse({ status: "completed", id: "response-A", output: [] }, { ...a, success: true });
  const snapshot = JSON.parse(readFileSync(statePaths(o, `t:${id}`).snapshot, "utf8"));
  assert.equal(snapshot.lastResponse.id, "response-B");
  return { status: "已修复验证通过", request: snapshot.request.input[0].content, response: snapshot.lastResponse.id };
});
await check("failed-signal-does-not-spend-budget", async () => {
  const id = "failed-signal", o = options(id);
  await seed(id, o, { counters: { attempts: 85, replies: 85 } });
  const ctx = context(o);
  await hooks.onRequest(body(id), ctx);
  await hooks.onResponse(null, { ...ctx, success: false });
  const counters = readSession(o, `t:${id}`).counters;
  assert.equal(counters.signalAttempts, 0);
  assert.equal(counters.attempts, 86);
  return { status: "已修复验证通过", counters };
});
await check("handoff-failure-reserves-attempt", async () => {
  const id = "handoff-failed", o = options(id);
  await seed(id, o, { counters: { attempts: 85, replies: 85, compactions: 3 } });
  await hooks.onRequest(body(id), context(o));
  const afterFirst = readSession(o, `t:${id}`).counters;
  await hooks.onRequest(body(id), context(o));
  const afterRetry = readSession(o, `t:${id}`).counters;
  return { status: afterRetry.attempts >= 87 ? "通过" : "确认缺陷", afterFirst, afterRetry, expected: "没有cwd导致handoff失败时，两次普通请求仍需将attempts从85升为87" };
});
await check("same-window-projection-mismatch-preserves-attempts", async () => {
  const id = "projection-mismatch", o = options(id), original = { ...body(id), client_metadata: { window_id: "window-0" } };
  original.input.push({ role: "assistant", content: "旧回复" }, { role: "user", content: "继续" });
  const projection = makeProjection(original, "responses", { tail: original.input.slice(1) }, "已压缩摘要");
  await seed(id, o, { counters: { attempts: 80, replies: 80, steps: 1, epoch: 1, compactions: 1 }, record: { projection, nativeWindowId: createHash("sha256").update("window-0").digest("hex") } });
  const modified = structuredClone(original); modified.input[0].content += "（客户端修订）";
  await hooks.onRequest(modified, context(o));
  const counters = readSession(o, `t:${id}`).counters;
  return { status: counters.attempts >= 81 ? "通过" : "确认缺陷", counters, expected: "同一window_id只因前缀内容变化，不得把80次持久尝试重置到1再加1" };
});
await check("middleware-success-only", async () => {
  const o = options("middleware"), ctx = { ...context(o), status: 500 };
  middleware.onRequest({ ...body("middleware"), [SIGNAL_MARKER]: { allowed: true, due: true, replies: 85, outputs: 0, replyThreshold: 85, outputItemThreshold: 0 } }, ctx);
  const errorJSON = middleware.onResponse({ status: "completed", usage: { total_tokens: 4 } }, ctx);
  const failedEvent = middleware.onEvent({ type: "response.completed", response: { status: "failed", usage: { total_tokens: 4 } } }, ctx);
  assert.equal(errorJSON, undefined); assert.equal(failedEvent, undefined);
  return { status: "通过" };
});
results.finishedAt = stamp();
writeFileSync(join(project, "verification/review-core-v06-results.json"), JSON.stringify(results, null, 2) + "\n");
console.log(`审查完成 ${results.finishedAt}，模型调用 ${results.modelCalls}`);
