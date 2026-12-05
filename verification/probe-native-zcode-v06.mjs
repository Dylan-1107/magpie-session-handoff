// 真实 ZCode CLI 门禁；独立配置和数据库，保留客户端自行产生的身份。
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { makeRun, recorderFor, runClient, stamp, changeUsage } from "./native-gate-kit.mjs";
if (!process.argv.includes("--live-approved")) throw new Error("必须在已批准真实额度后使用 --live-approved");
const { out, home } = await makeRun("zcode");
let injected = false;
const enoughHistory = process.argv.includes("--enough-history");
const deltaOnly = process.argv.includes("--delta-only");
const recorder = await recorderFor("ZCode CLI 4.0.0-51", out, (_, capture) => capture.sequence === (enoughHistory ? 2 : 1),
  (raw, protocol) => changeUsage(raw, protocol, { anthropicStart: !deltaOnly }));
const settings = { storage: { dir: home, sessionDbPath: join(home, "session.sqlite") },
  features: { compact: true, rewind: false, subagent: false, skill: false, mcp: false },
  memory: { enabled: false, autoConsolidate: false }, plugins: { enabled: false, dirs: [] }, skills: { enabled: false, includeInstructions: false, roots: [] },
  mcp: { servers: {} }, hooks: { enabled: false }, permission: { mode: "plan", allowedTools: [], disallowedTools: ["*"] },
  ui: { notifications: { method: "none" } } };
const provider = { schemaVersion: 1, config: {
  providerConfigRules: { providerRules: [{ providerId: "native-gate", providerName: "本机门禁", enabled: true, config: {
    group: "standard-personal", access: { type: "api-key", apiKey: "local-gate-no-secret" },
    api: { type: "anthropic-messages", baseUrl: `http://127.0.0.1:${recorder.port}/v1`, headers: {} },
    personalModelIds: ["xingchiapi/gpt-6.1-sol"], visibility: "visible" } }] },
  modelConfigRules: { providerModelRules: [], manualProviderModelRules: [{ providerId: "native-gate", modelId: "xingchiapi/gpt-6.1-sol", config: {
    enabled: true, properties: { contextWindow: 1050000, inputFormat: { supportsImage: false, supportsVideo: false, supportsPdf: false }, supportsJsonSchemaOutput: false, supportsNativeWebSearch: false, supportsMidConversationSystem: false },
    optionSpecs: { maxOutputTokens: { max: 4096 }, reasoningLevel: { values: ["disabled"], map: "{}" } } } }] },
  defaultModelSelection: { providerId: "native-gate", modelId: "xingchiapi/gpt-6.1-sol", options: { reasoningLevel: "disabled" } } } };
await writeFile(join(home, "settings.json"), JSON.stringify(settings)); await writeFile(join(home, "provider.json"), JSON.stringify(provider));
const env = { ZCODE_DATA_BASE_DIR: home, ZCODE_CLI_SETTINGS_FILE: join(home, "settings.json"), ZCODE_PERSONAL_PROVIDER_CONFIG_FILE: join(home, "provider.json"),
  ZCODE_SESSION_DB_PATH: join(home, "session.sqlite"), ZCODE_CLI_CREDENTIALS_FILE: join(home, "empty-credentials.json") };
const cli = "C:/Users/11829/.npm-global/node_modules/zcode-app-cli/bin/zcode.js";
const result = { startedAt: stamp(), client: "ZCode CLI 4.0.0-51 / runtime 0.18.0", desktopTested: false, deltaOnly, verdict: "未查明" };
try {
  result.first = await runClient(cli, ["-p", "禁止使用任何工具。这是合成压缩验证，记住标记 V06-ZCODE-MEMORY，只回复 OK。", "--output-format", "stream-json"], home, env, out, "01-signal");
  injected = recorder.captures.some((c) => c.signalChanges);
  const rows = result.first.stdout.split(/\r?\n/).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
  const text = JSON.stringify(rows);
  const session = text.match(/sess_[a-zA-Z0-9_-]+/)?.[0]; result.session = session;
  if (enoughHistory && result.first.exit === 0 && session) {
    result.seed = await runClient(cli, ["--resume", session, "-p", "禁止调用工具。再记住本条合成资料：第二轮确认标记未变，只回复 OK。", "--output-format", "stream-json"], home, env, out, "02-signal");
    injected = recorder.captures.some((c) => c.signalChanges);
  }
  if (result.first.exit === 0 && session && injected) result.resume = await runClient(cli, ["--resume", session, "-p", "禁止调用工具。继续原会话，只回复之前记住的标记。", "--output-format", "stream-json"], home, env, out, "03-resume");
} finally {
  result.finishedAt = stamp(); result.captures = recorder.captures;
  await writeFile(join(out, "result.json"), JSON.stringify(result, null, 2) + "\n"); recorder.close();
}
console.log(`证据：${out}；请求 ${result.captures.length}；首轮退出 ${result.first?.exit}；续接 ${result.resume?.exit ?? "未执行"}`);
