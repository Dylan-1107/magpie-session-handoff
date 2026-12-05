// v0.6 门禁准备：只读本机与公开源码，运行现有离线回归，不发送模型请求。
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const exec = promisify(execFile);
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const evidence = join(root, "verification", "preflight-v06");
const pwsh = "C:\\Program Files\\PowerShell\\7\\pwsh.exe";
const stamp = () => new Date(Date.now() + 8 * 3_600_000).toISOString().replace("Z", "+08:00");
const hash = (value) => createHash("sha256").update(value).digest("hex");
await mkdir(evidence, { recursive: true });

async function command(file, args) {
  const startedAt = stamp();
  try {
    const result = await exec(file, args, { cwd: root, windowsHide: true, maxBuffer: 8 * 1024 * 1024, timeout: 180_000 });
    return { startedAt, finishedAt: stamp(), file, args, exit: 0, ...result };
  } catch (error) {
    return { startedAt, finishedAt: stamp(), file, args, exit: error.code ?? null,
      stdout: error.stdout ?? "", stderr: error.stderr ?? String(error.message) };
  }
}
async function save(name, value) {
  const bytes = typeof value === "string" ? value : JSON.stringify(value, null, 2) + "\n";
  await writeFile(join(evidence, name), bytes);
  return { name, sha256: hash(bytes) };
}
async function publicJSON(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.json();
}

const result = { startedAt: stamp(), modelRequestsSent: 0, credentialFilesRead: 0, gate: "未执行", files: [] };
const git = await command("git", ["status", "--short", "--branch"]);
result.files.push(await save("git-status.txt", git.stdout + git.stderr));
result.head = (await command("git", ["rev-parse", "HEAD"])).stdout.trim();
result.branch = (await command("git", ["branch", "--show-current"])).stdout.trim();
result.packageLockSha256 = hash(await readFile(join(root, "package-lock.json")));
result.gateway = await publicJSON("http://127.0.0.1:3425/api/hello");
const catalog = await publicJSON("http://127.0.0.1:3425/v1/models");
result.models = catalog.data.filter((m) => ["xingchiapi/gpt-6.1-sol", "auto/deepseek-v4.1-flash-1017"].includes(m.id))
  .map(({ id, context_window, max_output_tokens }) => ({ id, context_window, max_output_tokens }));

const clients = [
  ["codex", process.execPath, ["C:\\Users\\11829\\AppData\\Roaming\\npm\\node_modules\\@openai\\codex\\bin\\codex.js", "--version"]],
  ["zcode", process.execPath, ["C:\\Users\\11829\\.npm-global\\node_modules\\zcode-app-cli\\bin\\zcode.js", "--version"]],
  ["dsh", process.execPath, ["D:\\muse\\dsh-cli\\node_modules\\@deepseek-ai\\dsh\\lib\\bin.js", "--version"]],
];
result.clients = [];
for (const [name, file, args] of clients) {
  const run = await command(file, args);
  result.files.push(await save(`${name}-version.json`, run));
  result.clients.push({ name, version: run.stdout.trim(), exit: run.exit, signalVerdict: "未查明", liveTested: false });
}
result.clients.push({ name: "claude-code", version: "未定位", signalVerdict: "未查明", liveTested: false });

// 只记录公开参考的版本、源码哈希与接口定位，不把同类插件实现复制进本项目。
try {
  const run = await command("gh", ["api", "repos/xiangyu5230/magpie-session-turn-limit/commits/main", "--jq", ".sha"]);
  if (run.exit !== 0) throw new Error(run.stderr);
  const revision = run.stdout.trim();
  const source = [];
  for (const file of ["README.md", "session-turn-limit.hooks.mjs", "session-turn-limit.middleware.mjs"]) {
    const response = await fetch(`https://raw.githubusercontent.com/xiangyu5230/magpie-session-turn-limit/${revision}/${file}`,
      { signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error(`公开参考读取失败：${file}: HTTP ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    const lines = bytes.toString("utf8").split("\n");
    source.push({ file, sha256: hash(bytes), lineCount: lines.length,
      locators: lines.flatMap((line, index) => /total_tokens|compactionRequest|historyUsage|export (async )?function|export default/.test(line)
        ? [{ line: index + 1, text: line.trim().slice(0, 200) }] : []) });
  }
  result.files.push(await save("reference.json", { at: stamp(), repository: "xiangyu5230/magpie-session-turn-limit", revision, source }));
} catch (error) {
  result.referenceError = String(error.message);
}

// 使用项目原有命令；失败只记录原因，绝不改配置绕过。
for (const [name, task] of [["baseline-test", "npm test"], ["baseline-service", "npm run test:service"]]) {
  const run = await command(pwsh, ["-NoLogo", "-NonInteractive", "-Command", task]);
  result.files.push(await save(`${name}.txt`, run.stdout + run.stderr));
  result[name] = { command: task, startedAt: run.startedAt, finishedAt: run.finishedAt, exit: run.exit };
  console.log(`${task}: exit ${run.exit}`);
}
result.finishedAt = stamp();
await save("result.json", result);
console.log(JSON.stringify({ head: result.head, branch: result.branch, modelRequestsSent: 0, gate: result.gate, evidence }, null, 2));
if ([result["baseline-test"], result["baseline-service"]].some((run) => run.exit !== 0)) process.exitCode = 1;
