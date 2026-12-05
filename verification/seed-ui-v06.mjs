// 给项目独立夹具补充明确标为合成的新策略状态，复用文件锁与原子写。
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { withSessionLock, writeSession } from "../state.mjs";
const root = resolve(".fixture");
assert.equal(root, resolve(import.meta.dirname, "../.fixture"));
const options = { statePath: resolve(root, "state/state.json") };
for (const [id, agent, extra] of [
  ["native-pending", "codex", { strategy: "native", nativePending: true, signalAttempts: 1, outputs: 92 }],
  ["native-active", "zcode", { strategy: "native", nativePending: false, signalAttempts: 0, outputs: 14 }],
  ["native-fallback", "dsh", { strategy: "gateway", nativeDisabled: true, nativePending: false, signalAttempts: 2, outputs: 87 }],
]) {
  const key = `s:v06-ui-${id}|main`;
  await withSessionLock(options, key, () => writeSession(options, {
    key, title: `v0.6 合成验收 · ${id}`, agent, model: "gpt-6.1-sol", modelId: "xingchiapi/gpt-6.1-sol",
    cwd: resolve(root, "work/orion"), status: "active", createdAt: Date.now(), updatedAt: Date.now(),
    strategyVerdict: agent === "dsh" ? "未查明" : "信号可用", ...extra,
  }, { version: 6, attempts: 12, replies: 12, outputs: extra.outputs, outputAttempts: extra.outputs, signalAttempts: extra.signalAttempts, compactions: 1, lifetimeAttempts: 20 }));
}
console.log("PASS 独立夹具已加入3种明确标记为合成的v0.6策略状态");
