// 真实 Codex 信号门禁。默认只做离线检查；批准模型额度后才允许 --live-approved。
// 只改成功完成事件的 total_tokens，原始客户端身份及上游请求正文保持原样。
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const project = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const stamp = () => new Date(Date.now() + 8 * 3_600_000).toISOString().replace("Z", "+08:00");
const hash = (value) => createHash("sha256").update(value).digest("hex");
const signalTokens = 1_000_000_000;

export function signalSSE(raw) {
  let changes = 0;
  const text = raw.replace(/^(data: ?)([^\r\n]+)(\r?)$/gm, (line, prefix, json, ending) => {
    let event;
    try { event = JSON.parse(json); } catch { return line; }
    if (event.type !== "response.completed" || event.response?.status === "failed" || event.response?.error) return line;
    if (!Number.isFinite(event.response?.usage?.total_tokens)) return line;
    event.response.usage.total_tokens = Math.max(event.response.usage.total_tokens, signalTokens);
    changes++;
    return prefix + JSON.stringify(event) + ending;
  });
  return { text, changes };
}

// 使用既有真实成功响应做离线复验：只允许成功事件的一个用量字段发生语义变化。
const fixture = await readFile(join(project, "verification/gate-codex-2026-12-05T18-58-57/02-compact-history.response.txt"), "utf8");
const altered = signalSSE(fixture);
assert.equal(altered.changes, 1);
const events = (raw) => raw.split(/\r?\n/).filter((line) => line.startsWith("data: "))
  .flatMap((line) => { try { return [JSON.parse(line.slice(6))]; } catch { return []; } });
const before = events(fixture), after = events(altered.text);
for (let i = 0; i < before.length; i++) {
  if (before[i].type === "response.completed") {
    assert.equal(after[i].response.usage.total_tokens, signalTokens);
    after[i].response.usage.total_tokens = before[i].response.usage.total_tokens;
  }
}
assert.deepEqual(after, before);
assert.equal(signalSSE(fixture.replace(/\r?\n/g, "\r\n")).changes, 1);
assert.equal(signalSSE('data: {"type":"response.failed","response":{"usage":{"total_tokens":5}}}\n\n').changes, 0);
assert.equal(signalSSE('data: {"type":"response.output_text.delta","delta":"total_tokens: 5"}\n\n').changes, 0);
console.log("PASS 离线信号检查：成功事件只改 total_tokens；错误事件与正文原样保留；没有模型请求。");
if (!process.argv.includes("--live-approved")) process.exit(0);

const out = join(project, "verification", `gate-native-codex-${stamp().replaceAll(":", "-")}`);
const home = join(project, "verification/.runtime", `codex-native-${randomUUID()}`);
await mkdir(out, { recursive: true });
await mkdir(home, { recursive: true });
const captures = [];
let phase = "01-signal", forwarded = 0, injected = false, child;
const budget = 8;
const metaHeaders = ["user-agent", "originator", "session_id", "x-magpie-session", "x-codex-window-id"];
const recorder = createServer(async (req, res) => {
  let current;
  try {
    if (req.method !== "POST" || !["/v1/responses", "/v1/responses/compact"].includes(req.url)) {
      res.writeHead(404).end(); return;
    }
    if (forwarded >= budget) {
      res.writeHead(429, { "content-type": "application/json" }).end('{"error":{"message":"门禁调用预算已用尽"}}'); return;
    }
    const parts = [];
    for await (const chunk of req) parts.push(chunk);
    const body = Buffer.concat(parts), parsed = JSON.parse(body);
    current = { sequence: ++forwarded, phase, startedAt: stamp(), path: req.url,
      requestSha256: hash(body), headers: Object.fromEntries(metaHeaders.filter((name) => req.headers[name]).map((name) => [name, req.headers[name]])),
      metadata: parsed.client_metadata ?? parsed.metadata ?? null,
      assistantMessages: Array.isArray(parsed.input) ? parsed.input.filter((item) => item?.role === "assistant").length : 0 };
    captures.push(current);
    const name = `${String(current.sequence).padStart(2, "0")}-${phase}`;
    await writeFile(join(out, `${name}.request.json`), body);
    const headers = { ...req.headers };
    for (const name of ["host", "connection", "content-length", "transfer-encoding", "upgrade", "accept-encoding"]) delete headers[name];
    // 不读、不保存、不构造认证头或 User-Agent；仅转发真实客户端自身的请求头。
    const upstream = await fetch(`http://127.0.0.1:3425${req.url}`, { method: "POST", headers, body, signal: AbortSignal.timeout(120_000) });
    const raw = Buffer.from(await upstream.arrayBuffer());
    current.status = upstream.status;
    current.upstreamResponseSha256 = hash(raw);
    await writeFile(join(out, `${name}.upstream.response.txt`), raw);
    let downstream = raw;
    if (!injected && phase === "01-signal" && upstream.ok && req.url === "/v1/responses") {
      const mutation = signalSSE(raw.toString("utf8"));
      if (mutation.changes === 1) { downstream = Buffer.from(mutation.text); injected = true; current.signalField = "response.usage.total_tokens"; }
    }
    current.downstreamResponseSha256 = hash(downstream);
    current.finishedAt = stamp();
    await writeFile(join(out, `${name}.downstream.response.txt`), downstream);
    await writeFile(join(out, `${name}.meta.json`), JSON.stringify(current, null, 2) + "\n");
    res.writeHead(upstream.status, { "content-type": upstream.headers.get("content-type") ?? "application/json" }).end(downstream);
  } catch (error) {
    if (current) { current.error = String(error.message); current.finishedAt = stamp(); }
    if (!res.headersSent) res.writeHead(502, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: { message: String(error.message) } }));
  }
});
await new Promise((done) => recorder.listen(0, "127.0.0.1", done));
const port = recorder.address().port;
await writeFile(join(home, "config.toml"), `model = "xingchiapi/gpt-6.1-sol"
model_provider = "native_gate"
model_reasoning_effort = "low"
model_context_window = 1050000
approval_policy = "never"
sandbox_mode = "read-only"
project_doc_max_bytes = 0
[model_providers.native_gate]
name = "本机隔离门禁"
base_url = "http://127.0.0.1:${port}/v1"
wire_api = "responses"
requires_openai_auth = false
request_max_retries = 0
stream_max_retries = 0
`);

const cli = "C:\\Users\\11829\\AppData\\Roaming\\npm\\node_modules\\@openai\\codex\\bin\\codex.js";
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/KEY|TOKEN|SECRET|AUTH|PASSWORD/i.test(key)));
async function run(args) {
  child = spawn(process.execPath, [cli, ...args], { cwd: home, windowsHide: true,
    env: { ...env, CODEX_HOME: home }, stdio: ["ignore", "pipe", "pipe"] });
  let stdout = "", stderr = "";
  child.stdout.on("data", (chunk) => { stdout += chunk; });
  child.stderr.on("data", (chunk) => { stderr += chunk; });
  const timer = setTimeout(() => child.kill(), 240_000);
  const exit = await new Promise((done, fail) => { child.on("error", fail); child.on("close", done); });
  clearTimeout(timer);
  await writeFile(join(out, `${phase}.stdout.jsonl`), stdout);
  await writeFile(join(out, `${phase}.stderr.txt`), stderr);
  return { exit, stdoutSha256: hash(stdout), stderrSha256: hash(stderr), rows: stdout.split(/\r?\n/)
    .flatMap((line) => { try { return [JSON.parse(line)]; } catch { return []; } }) };
}

const result = { startedAt: stamp(), client: "Codex CLI 0.174.0", model: "xingchiapi/gpt-6.1-sol", budget,
  method: "真实客户端、隔离 CODEX_HOME、成功响应用量信号、同会话续接；原生压缩请求保留原文", verdict: "未查明" };
try {
  const first = await run(["exec", "--json", "--skip-git-repo-check", "禁止调用工具。这是合成压缩验证，请记住标记 V06-NATIVE-MEMORY，只回复 OK。"]);
  const thread = first.rows.find((row) => row.type === "thread.started")?.thread_id;
  result.first = first;
  result.thread = thread;
  if (first.exit === 0 && injected && thread) {
    phase = "02-resume";
    result.resume = await run(["exec", "resume", "--json", "--skip-git-repo-check", thread,
      "禁止调用工具。请继续原会话，只回复之前记住的标记。"]);
  }
  // 门禁判定须人工结合压缩请求、成功响应与窗口变化；不能因注入成功或 CLI exit 0 自动报通过。
  result.injected = injected;
  result.forwarded = forwarded;
  result.captures = captures;
} catch (error) { result.error = String(error.message); }
finally {
  result.finishedAt = stamp();
  await writeFile(join(out, "result.json"), JSON.stringify(result, null, 2) + "\n");
  recorder.close();
  recorder.closeAllConnections();
}
console.log(`证据目录：${out}；判定待核对，不能将注入成功等同于原生压缩成功。`);
