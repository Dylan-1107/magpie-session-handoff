// 仅显式运行时调用本机真实摘要模型；合成历史、请求和响应均留仓作证。
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";
import { onRequest, adminSnapshot } from "../session-handoff.hooks.mjs";
import { countAssistantReplies } from "../history.mjs";
import { DEFAULTS } from "../pressure.mjs";
import { localStamp } from "../handoff.mjs";

const dir = resolve("verification", `live-compact-${localStamp().replace(/[:+.]/g, "-")}`);
mkdirSync(join(dir, "work"), { recursive: true });
const save = (name, value) => writeFileSync(join(dir, name), typeof value === "string" ? value : JSON.stringify(value, null, 2) + "\n");
const originalFetch = globalThis.fetch;
let attempts = 0;
globalThis.fetch = async (url, init) => {
  const attempt = ++attempts;
  save(`summary-${attempt}-request.json`, JSON.parse(init.body));
  const response = await originalFetch(url, init);
  save(`summary-${attempt}-response.txt`, await response.clone().text());
  save(`summary-${attempt}-status.json`, { status: response.status, at: localStamp() });
  return response;
};
const messages = [{ role: "user", content: "合成验证任务：给三个文件编号。已完成读取和编号；尚未保存。决定按文件名升序。下一步保存，再检查三个编号。" }];
for (let i = 1; i <= 85; i++) messages.push({ role: "assistant", content: `合成记录 ${i}：已读文件，未执行保存。` }, { role: "user", content: "继续记录，保留未保存状态。" });
const body = { model: "xingchiapi/gpt-6.1-sol", messages };
save("input.json", body);
const started = Date.now();
const output = await onRequest(body, { protocol: "chat", session: "v05-live-verification", agent: "verification", cwd: join(dir, "work"), options: { ...DEFAULTS, statePath: join(dir, "state.json") }, state: {} });
save("output.json", output ?? null);
const state = adminSnapshot()[0];
const result = { at: localStamp(), elapsedMs: Date.now() - started, model: DEFAULTS.compactModel, attempts, before: 85, after: output ? countAssistantReplies(output) : 85, compactions: state.compactions, status: state.status, error: state.lastError || "", pass: !!output && countAssistantReplies(output) === 6 && state.compactions === 1 };
save("result.json", result);
console.log(JSON.stringify({ ...result, evidence: dir }, null, 2));
assert.ok(result.pass, "真实摘要未成功压缩，查看证据并修正，不能报验收完成");
