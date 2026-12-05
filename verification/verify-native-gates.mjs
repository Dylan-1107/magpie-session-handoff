// 独立读取原始证据，核对哈希、同线程压缩顺序、窗口推进与记忆保留。
import assert from "node:assert/strict";
import { readFile, writeFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { project, sha, stamp } from "./native-gate-kit.mjs";
const dir = join(project, "verification/gate-native-codex-2026-12-06T00-27-32.906+08-00");
const result = JSON.parse(await readFile(join(dir, "result.json"), "utf8"));
const requests = [];
for (const c of result.captures) {
  const base = `${String(c.sequence).padStart(2, "0")}-${c.phase}`;
  for (const [suffix, field] of [["request.json", "requestSha256"], ["upstream.response.txt", "upstreamResponseSha256"], ["downstream.response.txt", "downstreamResponseSha256"]]) {
    const raw = await readFile(join(dir, `${base}.${suffix}`)); assert.equal(sha(raw), c[field]);
  }
  const req = JSON.parse(await readFile(join(dir, `${base}.request.json`), "utf8"));
  requests.push(JSON.parse(req.client_metadata["x-codex-turn-metadata"]));
}
for (const [phase, obj] of [["01-signal", result.first], ["02-resume", result.resume]]) {
  assert.equal(sha(await readFile(join(dir, `${phase}.stdout.jsonl`))), obj.stdoutSha256);
  assert.equal(sha(await readFile(join(dir, `${phase}.stderr.txt`))), obj.stderrSha256); assert.equal(obj.exit, 0);
}
assert.deepEqual(requests.map((r) => r.request_kind), ["turn", "compaction", "turn"]);
assert.ok(requests.every((r) => r.thread_id === result.thread));
assert.equal(requests[1].compaction.trigger, "auto"); assert.equal(requests[1].compaction.phase, "pre_turn");
assert.equal(requests[2].window_number, requests[0].window_number + 1);
assert.notEqual(requests[2].context_window_id, requests[0].context_window_id);
assert.ok(result.resume.rows.some((r) => r.item?.text === "V06-NATIVE-MEMORY"));
assert.ok(result.captures.every((c) => c.status === 200));
assert.equal(result.captures[1].upstreamResponseSha256, result.captures[1].downstreamResponseSha256);
const verified = { checkedAt: stamp(), client: result.client, verdict: "信号可用", nativeCompaction: true,
  signal: "Responses 成功 response.completed.response.usage.total_tokens", evidence: dir,
  checks: "9 份请求/响应、4 份客户端输出哈希；同 thread 自动 pre_turn 压缩；window 0→1；继续回答保留标记；压缩响应原样" };
await writeFile(join(dir, "verified.json"), JSON.stringify(verified, null, 2) + "\n");
console.log(JSON.stringify(verified, null, 2));
// 其他真实客户端：逐字节复验，不能把一次 skipped 当作成功。
const all = [verified];
for (const name of (await readdir(join(project, "verification"))).filter((n) => /^gate-native-(zcode|dsh)-/.test(n))) {
  const where = join(project, "verification", name);
  const run = JSON.parse(await readFile(join(where, "result.json"), "utf8"));
  for (const capture of run.captures) {
    const stem = String(capture.sequence).padStart(2, "0");
    for (const [suffix, field] of [["request.json", "requestSha256"], ["upstream.response.txt", "upstreamResponseSha256"], ["downstream.response.txt", "downstreamResponseSha256"]])
      assert.equal(sha(await readFile(join(where, `${stem}.${suffix}`))), capture[field]);
  }
  if (run.deltaOnly) {
    assert.equal(run.resume.exit, 0); assert.equal(run.captures.length, 4);
    assert.equal(run.captures[1].signalChanges, 1);
    const events = (raw) => raw.split(/\r?\n/).filter((l) => l.startsWith("data: ")).map((l) => JSON.parse(l.slice(6)));
    const before = events(await readFile(join(where, "02.upstream.response.txt"), "utf8"));
    const after = events(await readFile(join(where, "02.downstream.response.txt"), "utf8"));
    for (let i = 0; i < before.length; i++) if (before[i].type === "message_delta") {
      assert.ok(before[i].delta?.stop_reason); assert.equal(after[i].usage.input_tokens, 1000000000);
      after[i].usage.input_tokens = before[i].usage.input_tokens;
    }
    assert.deepEqual(after, before);
    const rows = run.resume.stdout.trim().split(/\r?\n/).map(JSON.parse);
    const done = rows.find((r) => r.payload?.operationId?.startsWith("cmp_") && r.payload.status === "completed");
    assert.equal(done.payload.trigger, "auto"); assert.equal(done.payload.phase, "pre_request");
    assert.equal(rows.find((r) => r.type === "result").response.trim(), "V06-ZCODE-MEMORY");
    assert.ok(run.captures[2].finishedAt < run.captures[3].at);
    assert.equal(run.captures[2].upstreamResponseSha256, run.captures[2].downstreamResponseSha256);
    const z = { checkedAt: stamp(), client: run.client, verdict: "信号可用", nativeCompaction: true,
      signal: "Anthropic 成功 message_delta.usage.input_tokens（不改 message_start）", evidence: name, desktopTested: false };
    await writeFile(join(where, "verified.json"), JSON.stringify(z, null, 2) + "\n"); all.push(z);
  } else if (run.safeSignal) {
    assert.equal(run.first.exit, 0); assert.equal(run.resume.exit, 0);
    assert.equal(run.captures.length, 2);
    assert.ok(run.resume.stdout.includes("V06-DSH-MEMORY"));
    all.push({ checkedAt: stamp(), client: run.client, verdict: "未查明", nativeCompaction: true, signal: "Chat prompt_tokens=900000 未产生原生压缩；1e9 先触发 SDK 溢出后原生摘要，但会话以错误结束", evidence: name,
      reason: "默认保留区使短合成会话不能证明提前压缩成功；按网关摘要兜底" });
  }
}
all.push({ checkedAt: stamp(), client: "Claude Code", verdict: "未查明", nativeCompaction: "本机 CLI 未能定位，未实测", signal: "未实测", evidence: "preflight-v06/claude-locator.json", reason: "扫描找到 Claude 桌面版，不能冒充 Code CLI；保留网关摘要" });
assert.equal(all.length, 4);
await writeFile(join(project, "verification/gate-v06-results.json"), JSON.stringify({ checkedAt: stamp(), clients: all }, null, 2) + "\n");
console.log("PASS 四家门禁证据与策略结论已写 verification/gate-v06-results.json");
