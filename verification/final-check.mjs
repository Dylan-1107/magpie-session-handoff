// 收尾检查可重复运行：门禁原文哈希、版本/选项/打包文件、证据齐全及工作区红线。
import assert from "node:assert/strict";
import { readFileSync, existsSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { localStamp } from "../handoff.mjs";
const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const gateDir = "./gate-codex-2026-12-05T18-58-57/";
const gate = json(gateDir + "result.json");
assert.equal(gate.verdict, "PASS");
for (const group of [gate.long, gate.short]) {
  const hash = (suffix) => createHash("sha256").update(readFileSync(new URL(gateDir + group.name + suffix, import.meta.url))).digest("hex");
  assert.equal(hash(".request.json"), group.requestSha256);
  assert.equal(hash(".response.txt"), group.responseSha256);
}
const pkg = json("../package.json");
assert.equal(pkg.version, "0.5.0");
for (const old of Object.keys(pkg.magpie.options)) assert.ok(!/^(steps|turns|context)(Watch|Soft|Urgent)$/.test(old));
assert.deepEqual(pkg.magpie.options.models, ["gpt-6.1-sol", "gpt-6.2-sol", "gpt-6.2-astra", "gpt-6.1-astra"]);
assert.equal(pkg.magpie.options.replyThreshold, 85);
assert.equal(pkg.magpie.options.autoCompact, true);
assert.equal(pkg.magpie.options.maxCompactions, 3);
const live = json("./live-compact-2026-12-05T19-23-58-160-08-00/result.json");
assert.equal(live.pass, true); assert.equal(live.after, 6);
assert.equal(json("./ui-acceptance.json").pass, true);
assert.equal(json("./ui-doc-acceptance.json").pass, true);
for (const artifact of ["test-v05.txt", "service-v05.txt", "ui-v05.txt", "ui-doc-v05.txt", "screenshots/v05-settings-light.png", "screenshots/v05-settings-dark.png", "screenshots/v05-settings-narrow.png", "screenshots/v05-handedoff-light.png"]) assert.ok(existsSync(new URL(artifact, import.meta.url)));
const packed = json("./pack-v05.json")[0];
for (const file of ["main.mjs", "server.mjs", "session-handoff.hooks.mjs", "history.mjs", "handoff.mjs", "pressure.mjs", "page/ui.js"]) assert.ok(packed.files.some((item) => item.path === file), `发布包缺文件 ${file}`);
assert.ok(!packed.files.some((item) => /verification\/|\.fixture\/|\.codex-gate\//.test(item.path)));
const git = (...args) => execFileSync("git", args, { encoding: "utf8", windowsHide: true }).trim();
assert.equal(git("branch", "--show-current"), "Dylan-1107/handoff-v05");
// 原始日志须按字节留证：CRLF 和 SSE 结束空行不能为格式检查而改写。
// 源码/文档同时检查工作区和暂存区，避免暂存后只检查到空差异。
const sourcePaths = [".", ":(exclude)verification/gate-*/**", ":(exclude)verification/live-compact-*/**", ":(exclude)verification/*-v05.txt", ":(exclude)verification/ui-click-handoff.*"];
git("diff", "--check", "--", ...sourcePaths);
git("diff", "--cached", "--check", "--", ...sourcePaths);
const indexedPaths = new Set(git("ls-files", "--cached").split("\n"));
let indexHashCount = 0;
for (const group of [gate.long, gate.short]) {
  for (const [suffix, expected] of [[".request.json", group.requestSha256], [".response.txt", group.responseSha256]]) {
    const path = `verification/gate-codex-2026-12-05T18-58-57/${group.name}${suffix}`;
    if (!indexedPaths.has(path)) continue;
    const bytes = execFileSync("git", ["show", `:${path}`], { windowsHide: true });
    assert.equal(createHash("sha256").update(bytes).digest("hex"), expected, `暂存原文哈希不一致：${path}`);
    indexHashCount++;
  }
}
assert.equal(git("diff", "f33cda8", "--", "summary.mjs", "main.mjs", "turn.mjs"), "");
const files = git("ls-files", "--cached", "--others", "--exclude-standard").split("\n").filter((path) => path !== "package-lock.json");
const suspicious = files.filter((path) => /\.(mjs|js|json|jsonl|md|txt|toml)$/i.test(path) && /(?:sk-[a-zA-Z0-9]{20,}|Bearer\s+[a-zA-Z0-9_-]{30,})/.test(readFileSync(path, "utf8")));
assert.deepEqual(suspicious, [], "发现疑似完整密钥，只报告文件名，需人工核对后才可提交");
const result = { at: localStamp(), pass: true, version: pkg.version, branch: git("branch", "--show-current"), base: "f33cda8", rawGateHashes: "PASS (4 SHA-256)", rawGateIndexHashes: `${indexHashCount} verified`, sourceWhitespace: "PASS (working tree + index; byte-exact evidence excluded)", oldThresholdFields: "removed", watchedModels: 4, packageFiles: packed.files.length, scannedFiles: files.length, r2Transport: "summary.mjs unchanged", secretPatternScan: "no matches" };
writeFileSync(new URL("./final-check.json", import.meta.url), JSON.stringify(result, null, 2) + "\n");
console.log(JSON.stringify(result, null, 2));
