// 用真实 hook 和本机摘要替身演示 85 -> 6，不调用真实网关或付费模型。
import { resolve } from "node:path";
import { onRequest, adminSnapshot } from "../session-handoff.hooks.mjs";
import { startMockGateway } from "./mock-servers.mjs";
import { DEFAULTS } from "../pressure.mjs";
const gateway = await startMockGateway(0);
process.env.MSH_GATEWAY = `http://127.0.0.1:${gateway.port}`;
try {
  const messages = [{ role: "user", content: "实时演示：85 条回复压缩到 6 条" }];
  for (let i = 0; i < 85; i++) messages.push({ role: "assistant", content: `合成进度 ${i + 1}` }, { role: "user", content: "继续" });
  await onRequest({ model: "xingchiapi/gpt-6.1-sol", messages }, { protocol: "chat", session: "fixture-live", agent: "codex", cwd: resolve(".fixture/work/orion"), options: { ...DEFAULTS, statePath: resolve(".fixture/state/state.json") }, state: {} });
  const row = adminSnapshot().find((st) => st.key === "s:fixture-live|main");
  console.log(JSON.stringify({ replies: row.replies, rawReplies: row.rawReplies, compactions: row.compactions, status: row.status }, null, 2));
} finally { gateway.close(); gateway.closeAllConnections(); }
