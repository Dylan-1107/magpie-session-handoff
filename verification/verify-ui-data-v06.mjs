// 页面数据回归：不调用模型，不修改共享配置。
import assert from "node:assert/strict";
import { normalizeOptions, sanitizedOptions, sessionViews, sessionDetail, buildLocalSummary, sortSessions } from "../store.mjs";

for (const outputItemThreshold of [null, 0, 120]) {
  const options = normalizeOptions({ outputItemThreshold, compressionStrategy: "gateway", clientStrategies: { codex: "gateway", zcode: "auto" } });
  const saved = sanitizedOptions(options);
  assert.equal(saved.outputItemThreshold, outputItemThreshold);
  assert.equal(saved.compressionStrategy, "gateway");
  assert.equal(saved.clientStrategies.codex, "gateway");
  assert.equal(saved.clientStrategies.zcode, "auto");
  assert.deepEqual(normalizeOptions(saved), normalizeOptions(options));
}
console.log("PASS 页面配置：副阈值跟随/关闭/独立、全局策略、客户端策略往返保留");

const now = Date.now(), options = normalizeOptions({ outputItemThreshold: 10 });
const rows = [
  { key: "ui:output", replies: 2, outputs: 11, strategy: "native", nativePending: true, signalAttempts: 1 },
  { key: "ui:reply", replies: 84, outputs: 2, strategy: "gateway", nativeDisabled: true, lastError: "信号未生效" },
].map((row) => ({ ...row, model: "gpt-6.1-sol", agent: "codex", status: "active", createdAt: now, updatedAt: now, cwd: "D:/synthetic" }));
const events = [{ key: rows[0].key, ts: now, kind: "native-compact" }];
const samples = [{ key: rows[0].key, ts: now, replies: 2, outputs: 11 }];
const sessions = sessionViews({ rows, options, events, samples });
const first = sortSessions(sessions)[0];
assert.equal(first.key, rows[0].key);
assert.equal(first.outputItemThreshold, 10);
assert.equal(first.outputs, 11);
assert.equal(first.nativePending, true);
assert.equal(first.signalAttempts, 1);
assert.equal(first.todayReminders, 1);
assert.equal(sessions[1].nativeDisabled, true);
assert.equal(sessionDetail({ session: first, events, samples }).samples[0].outputs, 11);
const summary = buildLocalSummary({ sessions, docs: [], events, options, machine: "synthetic" });
assert.equal(summary.todayReminders, 1);
assert.equal(summary.top[0].outputs, 11);
assert.equal(summary.top[0].strategy, "native");
assert.equal("lastError" in summary.top[0], false);
assert.equal("cwd" in summary.top[0], false);
assert.equal(sessionViews({ rows, options: { outputItemThreshold: 0 } })[0].outputItemThreshold, 0);
console.log("PASS 页面数据：输出项压力排序、策略与信号状态、原生事件统计、双曲线数据、汇总隐私边界");
console.log("ui data regression passed (2 groups)");
