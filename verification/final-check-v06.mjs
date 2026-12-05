// 交付检查：只读产品与原始证据；暂存后再次运行会核对Git中的原文字节。
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { localStamp } from "../handoff.mjs";
import { verifyProductSource } from "./source-proof-v06.mjs";
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const read = (path) => readFileSync(path, "utf8");
const json = (path) => JSON.parse(read(path));
const git = (...args) => execFileSync("git", args, { windowsHide: true, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 }).trim();
const branch = git("branch", "--show-current"); assert.equal(branch, "Dylan-1107/handoff-v06");
const pkg = json("package.json"); assert.equal(pkg.version, "0.6.0");
assert.equal(pkg.magpie.middleware, "./session-handoff.middleware.mjs");
assert.equal(pkg.magpie.hooks, "./session-handoff.hooks.mjs");
assert.equal(pkg.magpie.options.replyThreshold, 85); assert.equal(pkg.magpie.options.outputItemThreshold, null);
assert.equal(pkg.magpie.options.compressionStrategy, "native-first");
assert.equal(pkg.magpie.options.maxCompactions, 3);
assert.deepEqual(pkg.magpie.options.models, ["gpt-6.1-sol", "gpt-6.2-sol", "gpt-6.2-astra", "gpt-6.1-astra"]);
const gate = json("verification/gate-v06-results.json"); assert.equal(gate.clients.length, 4);
assert.equal(gate.clients.filter((c) => c.verdict === "信号可用").length, 2);
assert.equal(gate.clients.filter((c) => c.verdict === "未查明").length, 2);
const liveDir = "verification/gate-native-product-codex-2026-12-06T00-57-43.928+08-00";
const live = json(`${liveDir}/result.json`); assert.equal(live.pass, true); assert.equal(json(`${liveDir}/verified.json`).pass, true);
const sourceProof = verifyProductSource(process.cwd(), liveDir, live.sourceHashes);
assert.equal(json("verification/ui-acceptance-v06.json").pass, true);
assert.equal(json("verification/ui-native-status-v06.json").pass, true);
assert.equal(json("verification/ui-acceptance-v06.json").records.filter((r) => r.screenshot).length, 17);
assert.equal(json("verification/ui-acceptance-v06.json").records.at(-1).result.entries.length, 0);
assert.equal(json("verification/ui-native-status-v06.json").console.entries.length, 0);
assert.ok(read("verification/test-v06.txt").includes("all tests passed (22 checks)"));
assert.ok(read("verification/test-v06.txt").includes("native v0.6 tests passed (16 groups)"));
assert.ok(read("verification/test-v06.txt").includes("全部通过 7 项"));
assert.ok(read("verification/service-v06.txt").includes("service smoke passed (4 groups)"));
if (existsSync("package-lock.json")) assert.equal(sha(readFileSync("package-lock.json")), "0f9ff84f57349064abbb166143de7580e4e96c5f1e1e7a0d8e4e1c6e43fedabd");
assert.equal(git("ls-files", "--", "package-lock.json"), "");
assert.equal(git("diff", "1cd5c9e", "--", "summary.mjs", "main.mjs", "turn.mjs", "handoff.mjs", "history.mjs"), "");
const packed = json("verification/pack-v06.json")[0];
for (const path of ["native.mjs", "state.mjs", "session-handoff.middleware.mjs", "session-handoff.hooks.mjs", "page/ui.js", "summary.mjs"]) assert.ok(packed.files.some((f) => f.path === path));
assert.equal(packed.files.some((f) => /^(verification|\.fixture|\.upstream)\//.test(f.path)), false);
const ledger = json("verification/model-call-budget.json"); assert.ok(ledger.used <= ledger.approved); assert.equal(ledger.used, 21);
// 原始定位/研究输出及隔离配置的 CRLF 必须保真，另查字节哈希；代码仍查格式。
const rawPreflightPaths = ["claude-locator.json", "client-research-sources.json", "dsh-gate-isolated.patch.yml"]
  .map((file) => `verification/preflight-v06/${file}`);
const sourcePaths = [".", ":(exclude)verification/gate-*/**", ":(exclude)verification/live-compact-*/**", ":(exclude)verification/*.txt", ":(exclude)verification/ui-click-handoff*",
  ...rawPreflightPaths.map((path) => `:(exclude)${path}`)];
git("diff", "--check", "--", ...sourcePaths); git("diff", "--cached", "--check", "--", ...sourcePaths);
const files = git("ls-files", "--cached", "--others", "--exclude-standard").split("\n").filter(Boolean);
const suspicious = files.filter((path) => path !== "package-lock.json" && /\.(mjs|js|json|jsonl|md|txt|toml|ya?ml|ps1|cmd|py|html|css)$/i.test(path) &&
  /(?:sk-[a-zA-Z0-9]{20,}|Bearer\s+[a-zA-Z0-9_-]{30,}|\b\d{8,12}:[A-Za-z0-9_-]{30,})/.test(read(path)));
assert.deepEqual(suspicious, [], "发现疑似完整密钥（仅报告文件名），需核对后才能提交");
const indexed = new Set(git("ls-files", "--cached").split("\n")); let rawIndexChecks = 0;
let rawSourceIndexChecks = 0;
let rawPreflightIndexChecks = 0;
for (const path of indexed) {
  if (!path.startsWith("verification/preflight-v06/")) continue;
  assert.equal(sha(execFileSync("git", ["show", `:${path}`], { windowsHide: true })), sha(readFileSync(path)), `预检原件暂存字节改变：${path}`);
  rawPreflightIndexChecks++;
}
for (const [file, expected] of Object.entries(live.sourceHashes)) {
  const path = `${liveDir}/product-source/${file}`;
  if (indexed.has(path)) { assert.equal(sha(execFileSync("git", ["show", `:${path}`], { windowsHide: true })), expected); rawSourceIndexChecks++; }
}
for (const capture of live.captures) {
  for (const [suffix, field] of [["request.json", "requestSha256"], ["upstream.response.txt", "upstreamResponseSha256"], ["downstream.response.txt", "downstreamResponseSha256"]]) {
    const path = `${liveDir}/${String(capture.sequence).padStart(2, "0")}.${suffix}`;
    assert.equal(sha(readFileSync(path)), capture[field]);
    if (indexed.has(path)) { assert.equal(sha(execFileSync("git", ["show", `:${path}`], { windowsHide: true })), capture[field]); rawIndexChecks++; }
  }
}
for (const path of ["DELIVERY-v0.6.md", "UPDATE_LOG.md", "verification/GATE-v0.6.md", "verification/screenshots/v06-native-status-dark.png"]) assert.ok(existsSync(path));
const result = { at: localStamp(), pass: true, version: pkg.version, branch, baseline: "1cd5c9e", testGroups: { legacy: 22, native: 16, state: 7, service: 4 },
  modelCalls: `${ledger.used}/${ledger.approved}`, packageFiles: packed.files.length, uiScreenshots: 19,
  sourceUnchangedSinceLive: true, sourceProof, sourceWhitespace: "PASS", rawLiveIndexHashes: rawIndexChecks, rawProductSourceIndexHashes: rawSourceIndexChecks, rawPreflightIndexHashes: rawPreflightIndexChecks,
  legacyLockfile: existsSync("package-lock.json") ? "原字节保留且未暂存" : "原有未跟踪文件未纳入交付", secretPatternScan: "未匹配", r2Transport: "summary.mjs原样保留", scannedFiles: files.length };
writeFileSync("verification/final-check-v06.json", JSON.stringify(result, null, 2) + "\n"); console.log(JSON.stringify(result, null, 2));
