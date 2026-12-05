// 五视图验收夹具，仅允许重建本项目 .fixture；不读取真实会话或真实凭据。
import { mkdirSync, rmSync, writeFileSync, existsSync, realpathSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { join, resolve } from "node:path";
import { DEFAULTS } from "../pressure.mjs";
import { SECTIONS, localStamp } from "../handoff.mjs";

const project = realpathSync(fileURLToPath(new URL("..", import.meta.url)));
const ROOT = resolve(project, ".fixture");
if (process.argv[2] || (existsSync(ROOT) && realpathSync(ROOT) !== ROOT)) throw new Error("夹具仅可写本项目真实 .fixture 目录，拒绝额外路径和目录链接");
rmSync(ROOT, { recursive: true, force: true });
const STATE = join(ROOT, "state"), WORK = join(ROOT, "work");
mkdirSync(join(STATE, "sessions"), { recursive: true });
const projects = ["orion", "lumen", "harbor", "meadow", "atlas", "pebble"];
const tasks = ["检查三种协议的回复计数", "压缩后保留近期工具配对", "核对 R2 汇总传输", "补全交接文档证据", "核对会话开关持久化", "检查深浅主题与窄屏布局"];
const agents = ["codex", "zcode", "dsh", "claude", "opencode", "gemini", "qwen", "pi"];
const rows = [], events = [], samples = [], now = Date.now();
for (let i = 0; i < projects.length; i++) {
  const handoffs = join(WORK, projects[i], ".magpie", "handoffs");
  mkdirSync(handoffs, { recursive: true });
  const text = SECTIONS.map((section) => `## ${section}\n合成演示资料：${tasks[i]}。真实结果需以测试输出为准。`).join("\n\n");
  writeFileSync(join(handoffs, `handoff-fixture-${i + 1}.md`), `# ${tasks[i]}\n\n${text}\n`);
}
for (let i = 0; i < 54; i++) {
  const handedoff = i < 6, pending = i >= 6 && i < 12;
  const replies = handedoff ? 6 : pending ? 85 + i % 6 : 3 + (i * 7) % 79;
  const model = DEFAULTS.models[i % 4], key = `s:fixture-${String(i + 1).padStart(4, "0")}|main`;
  const cwd = join(WORK, projects[i % 6]);
  const row = { key, base: key.split("|")[0], replies, rawReplies: replies + (i % 3) * 79, compactions: pending ? 3 : i % 3,
    neverHandoff: i === 12 || i === 13, steps: 139 + i * 3, turns: 3 + i % 3,
    lastInputTokens: 12000 + i * 1000, model, modelId: `xingchiapi/${model}`, agent: agents[i % agents.length], cwd,
    title: `${tasks[i % 6]} · 演示 ${i + 1}`, status: handedoff ? "handedoff" : "active", level: handedoff || pending ? "urgent" : "low",
    createdAt: now - 7200_000 - i * 60_000, updatedAt: now - i * 60_000 };
  rows.push(row);
  for (let k = 0; k < 18; k++) samples.push({ ts: now - (18 - k) * 5 * 60_000, key, replies: Math.max(1, Math.round(replies * (k + 1) / 18)), steps: row.steps, turns: row.turns, level: row.level });
  if (row.compactions) events.push({ ts: now - i * 60_000, at: localStamp(), key, kind: "compact", before: 85, after: 6, replies: 6, compactions: row.compactions, level: "low" });
  if (handedoff) events.push({ ts: now - i * 60_000, at: localStamp(), key, kind: "handoff", replies, reason: "合成演示交接", level: "urgent" });
  const messages = [{ role: "user", content: row.title }];
  for (let n = 0; n < replies; n++) messages.push({ role: "assistant", content: `合成进度 ${n + 1}：检查已执行，最终结果尚未验收。` });
  const hash = createHash("sha256").update(key).digest("hex").slice(0, 16);
  writeFileSync(join(STATE, "sessions", `${hash}.json`), JSON.stringify({ protocol: "chat", request: { messages }, at: localStamp() }));
}
writeFileSync(join(STATE, "state.json"), JSON.stringify(rows, null, 2));
writeFileSync(join(STATE, "events.jsonl"), events.map((e) => JSON.stringify(e)).join("\n") + "\n");
writeFileSync(join(STATE, "samples.jsonl"), samples.map((s) => JSON.stringify(s)).join("\n") + "\n");
writeFileSync(join(STATE, "cwds.json"), JSON.stringify(projects.map((p) => join(WORK, p))));
writeFileSync(join(STATE, "ui-options.json"), JSON.stringify({ ...DEFAULTS, port: 3493, summaryEndpoint: "http://127.0.0.1:4391", summaryBucket: "fixture-bucket", summaryAccessKey: "FIXTUREACCESSKEY", summarySecretKey: "FIXTURESECRETKEY", publishMinutes: 0 }, null, 2));
console.log(`fixture: ${rows.length} sessions, ${events.length} events, ${samples.length} samples, 6 documents`);
console.log(`state: ${join(STATE, "state.json")}`);
