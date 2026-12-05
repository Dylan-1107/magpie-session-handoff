// 独立复核真宿主产物：只读已有请求、响应和客户端输出，不发送模型请求。
import assert from "node:assert/strict";
import { readFile, writeFile, readdir } from "node:fs/promises";
import { join, basename } from "node:path";
import { project, sha, stamp } from "./native-gate-kit.mjs";
import { turnMetadata, SIGNAL_TOKENS } from "../native.mjs";
import { verifyProductSource } from "./source-proof-v06.mjs";
const parent = join(project, "verification");
const name = process.argv[2] || (await readdir(parent)).filter((n) => n.startsWith("gate-native-product-codex-")).sort().at(-1);
assert.ok(name); const dir = join(parent, basename(name));
const result = JSON.parse(await readFile(join(dir, "result.json"), "utf8"));
assert.equal(result.pass, true); assert.ok(result.cleanup); assert.equal(result.cleanupError, undefined);
assert.equal(result.captures.length, 4);
const requests = [], responses = [];
for (const capture of result.captures) {
  const stem = String(capture.sequence).padStart(2, "0");
  for (const [suffix, key] of [["request.json", "requestSha256"], ["upstream.response.txt", "upstreamResponseSha256"], ["downstream.response.txt", "downstreamResponseSha256"]]) {
    assert.equal(sha(await readFile(join(dir, `${stem}.${suffix}`))), capture[key]);
  }
  // 透明记录器绝不承担信号注入，网关下发字节与客户端接收字节相同。
  assert.equal(capture.upstreamResponseSha256, capture.downstreamResponseSha256); assert.equal(capture.signalChanges, undefined);
  requests.push(turnMetadata(JSON.parse(await readFile(join(dir, `${stem}.request.json`), "utf8"))));
  const events = (await readFile(join(dir, `${stem}.downstream.response.txt`), "utf8")).split(/\r?\n/).flatMap((line) => {
    if (!line.startsWith("data: ")) return []; try { return [JSON.parse(line.slice(6))]; } catch { return []; }
  });
  assert.equal(events.some((e) => ["error", "response.failed"].includes(e.type)), false);
  const response = events.find((e) => e.type === "response.completed")?.response;
  assert.equal(response?.status, "completed"); responses.push(response);
}
assert.deepEqual(requests.map((r) => r.request_kind), ["turn", "turn", "compaction", "turn"]);
assert.ok(requests.every((r) => r.thread_id === result.thread));
assert.equal(requests[2].compaction.trigger, "auto"); assert.equal(requests[2].compaction.phase, "pre_turn");
assert.equal(requests[3].window_number, requests[1].window_number + 1);
assert.notEqual(requests[3].context_window_id, requests[1].context_window_id);
assert.equal(responses[1].usage.total_tokens, SIGNAL_TOKENS);
assert.ok(responses[2].usage.total_tokens < SIGNAL_TOKENS); assert.ok(responses[3].usage.total_tokens < SIGNAL_TOKENS);
for (const phase of result.phases) {
  for (const suffix of ["stdout.jsonl", "stderr.txt"]) assert.equal(sha(await readFile(join(dir, `${phase.name}.${suffix}`))), phase[suffix.startsWith("stdout") ? "stdoutSha256" : "stderrSha256"]);
  assert.equal(phase.exit, 0);
}
const stdout = await readFile(join(dir, "03-native-resume.stdout.jsonl"), "utf8");
assert.ok(stdout.split(/\r?\n/).some((line) => { try { return JSON.parse(line).item?.text?.trim() === "V06-PRODUCT-MEMORY"; } catch { return false; } }));
const sourceProof = verifyProductSource(project, dir, result.sourceHashes);
assert.equal(result.state[0].compactions, 1); assert.equal(result.state[0].epoch, 1); assert.equal(result.state[0].lifetimeAttempts, 3);
assert.equal(result.state[0].signalAttempts, 0); assert.equal(result.state[0].attempts, 1);
const traces = (await readFile(join(dir, "hooks.trace.jsonl"), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
assert.equal(traces.filter((r) => r.hook === "onRequest" && r.run.native).length, 1);
const verification = { at: stamp(), pass: true, evidence: name, sourceHashes: result.sourceHashes, sourceProof,
  checked: "12份请求/上下游响应、6份客户端输出哈希；记录器零注入；产品完成响应信号；同thread原生auto/pre_turn；window0→1；记忆正确；attempts重置1、生命周期尝试3、压缩1次；测试插件已移除" };
await writeFile(join(dir, "verified.json"), JSON.stringify(verification, null, 2) + "\n");
console.log(`PASS ${verification.checked}`);
