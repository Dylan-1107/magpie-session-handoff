// 默认 DSH 压缩策略的真实门禁；只改成功响应的 prompt_tokens 与 total_tokens。
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { makeRun, recorderFor, runClient, stamp, changeUsage } from "./native-gate-kit.mjs";
if (!process.argv.includes("--live-approved")) throw new Error("需要已批准的真实调用额度");
const { out, home } = await makeRun("dsh");
const safeSignal = process.argv.includes("--safe-signal");
const recorder = await recorderFor("DSH 0.2.2-rc.5", out, (_, c) => c.sequence === 1,
  (raw, protocol) => changeUsage(raw, protocol, { tokens: safeSignal ? 900000 : 1000000000 }));
await writeFile(join(home, "gate.patch.yml"), `- id: agent-default-model
  config:
    provider: native-gate
    model: xingchiapi/gpt-6.1-sol
- id: llm-pi-ai
  config:
    providers:
      native-gate:
        api: openai-completions
        apiKeyEnv: V06_LOCAL_GATE_KEY
        baseURL: http://127.0.0.1:${recorder.port}/v1
        models:
          - id: xingchiapi/gpt-6.1-sol
            contextWindow: 1050000
            maxTokens: 4096
- id: llm-deepseek
  disabled: true
- id: session-title-llm
  disabled: true
`);
const cli = "D:/muse/dsh-cli/node_modules/@deepseek-ai/dsh/lib/bin.js";
const env = { DSH_HOME: home, V06_LOCAL_GATE_KEY: "not-a-secret-local-gate", DSH_PERMISSION_MODE: "read-only" };
const common = ["headless", "--patch", join(home, "gate.patch.yml"), "--approval-policy", "never", "--json"];
const result = { startedAt: stamp(), client: "DSH 0.2.2-rc.5", safeSignal, verdict: "未查明", settings: "保留默认 compaction-basic，真实模型 contextWindow=1050000" };
try {
  result.first = await runClient(cli, [...common, "禁止调用工具。这是合成验证，记住标记 V06-DSH-MEMORY，只回复 OK。"], home, env, out, "01-signal");
  const rows = result.first.stdout.split(/\r?\n/).flatMap((s) => { try { return [JSON.parse(s)]; } catch { return []; } });
  const session = rows.find((r) => r.sessionId)?.sessionId; result.session = session;
  if (session && result.first.exit === 0) result.resume = await runClient(cli, [...common, "--session-id", session, "禁止调用工具。继续原会话，只回复之前记住的标记。"], home, env, out, "02-resume");
} finally {
  result.finishedAt = stamp(); result.captures = recorder.captures;
  await writeFile(join(out, "result.json"), JSON.stringify(result, null, 2) + "\n"); recorder.close();
}
console.log(`证据：${out}；请求 ${result.captures.length}；退出 ${result.first?.exit}/${result.resume?.exit ?? "未续接"}`);
