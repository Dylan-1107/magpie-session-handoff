// 实测源码原件按字节核验；当前源码只允许 Git 换行转换造成的差异。
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const normalizeNewlines = (bytes) => bytes.toString("utf8").replace(/\r\n/g, "\n");

export function verifyProductSource(projectDir, evidenceDir, sourceHashes) {
  for (const [file, expected] of Object.entries(sourceHashes)) {
    const original = readFileSync(join(evidenceDir, "product-source", file));
    assert.equal(sha(original), expected, `实测源码原件哈希不符：${file}`);
    assert.equal(normalizeNewlines(readFileSync(join(projectDir, file))), normalizeNewlines(original),
      `实测后源码发生改变（已排除 CRLF/LF 差异）：${file}`);
  }
  return { files: Object.keys(sourceHashes).length, originalSha256Verified: true,
    comparison: "实测原件逐字节SHA256；当前源码仅统一CRLF→LF后逐字比较" };
}
