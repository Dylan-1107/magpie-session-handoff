// 使用真实 Codex CLI 重放合成历史，透明记录它发给本机网关的请求。
// 不改客户端标识、不改用户配置、不读取凭据。此实测会使用模型额度。
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const project = dirname(root);
const cli = process.env.HANDOFF_PROBE_CODEX_JS;
const stamp = () => new Date(Date.now() + 8 * 3600_000).toISOString().replace("Z", "+08:00");
const startedAt = stamp();
const session = randomUUID();
const out = join(root, `gate-codex-${startedAt.slice(0, 19).replaceAll(":", "-")}`);
const home = join(project, ".codex-gate", session);
const sessions = join(home, "sessions", ...startedAt.slice(0, 10).split("-"));
const rollout = join(sessions, `rollout-${startedAt.slice(0, 10)}T00-00-00-${session}.jsonl`);
const sha256 = (text) => createHash("sha256").update(text).digest("hex");
let phase = null;

function streamResult(raw) {
  let errorCode = null, upstreamStatus = null, outputText = "", completed = false;
  try { errorCode = JSON.parse(raw).error?.code ?? null; } catch {}
  for (const line of raw.split("\n")) {
    if (!line.startsWith("data: ")) continue;
    try {
      const event = JSON.parse(line.slice(6));
      if (event.type === "response.output_text.delta") outputText += event.delta ?? "";
      if (event.type === "response.completed") completed = true;
      const error = event.response?.error ?? event.error;
      if (error) {
        errorCode = error.code ?? errorCode;
        if (error.message?.includes("session_turn_limit_exceeded")) {
          errorCode = "session_turn_limit_exceeded";
          upstreamStatus = 400;
        }
      }
    } catch {}
  }
  return { errorCode, upstreamStatus, outputText, completed };
}

// 修正解析或核验证据时，只重读落盘原文，不重复付费请求。
if (process.env.HANDOFF_PROBE_RECHECK) {
  const existing = resolve(process.env.HANDOFF_PROBE_RECHECK);
  const result = JSON.parse(await readFile(join(existing, "result.json"), "utf8"));
  for (const group of [result.long, result.short]) {
    Object.assign(group, streamResult(await readFile(join(existing, `${group.name}.response.txt`), "utf8")));
  }
  result.verdict = result.long.errorCode === "session_turn_limit_exceeded" &&
    result.short.status >= 200 && result.short.status < 300 && result.short.completed && result.short.outputText.trim() ? "PASS" : "STOP";
  result.conclusion = result.verdict === "PASS" ? "101 条 assistant 历史被上限拒绝；同一会话换摘要加 2 条回复成功，门禁通过。"
    : "门禁未通过，停止后续功能施工；查看原始响应，不能把其他错误误判为服务端计数。";
  await writeFile(join(existing, "result.json"), JSON.stringify(result, null, 2) + "\n");
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.verdict === "PASS" ? 0 : 2);
}

if (!cli) throw new Error("请将 HANDOFF_PROBE_CODEX_JS 设为本机官方 @openai/codex/bin/codex.js 路径。");
await readFile(cli);
await mkdir(out, { recursive: true });
await mkdir(sessions, { recursive: true });

const proxy = createServer(async (req, res) => {
  try {
    if (req.method !== "POST" || req.url !== "/v1/responses" || !phase || phase.forwarded) {
      res.writeHead(400, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { message: "测试只允许每组转发一次 POST /v1/responses", code: "probe_not_forwarded" } }));
      return;
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const parsed = JSON.parse(body.toString("utf8"));
    const replies = (parsed.input ?? []).filter((item) => item.type === "message" && item.role === "assistant").length;
    if ((phase.name.startsWith("01") && replies < 100) || (phase.name.startsWith("02") && replies > 3)) {
      throw new Error(`真实客户端发来的历史回复数不合预期：${replies}；不转发，不消耗额度。`);
    }
    phase.forwarded = true;
    phase.assistantReplies = replies;
    const meta = {
      url: "http://127.0.0.1:3425/v1/responses", method: req.method, startedAt: stamp(),
      assistantReplies: replies, model: parsed.model,
      headers: Object.fromEntries(["user-agent", "x-magpie-session", "session_id", "originator"]
        .filter((name) => req.headers[name]).map((name) => [name, req.headers[name]])),
    };
    await writeFile(join(out, `${phase.name}.request.json`), body);
    await writeFile(join(out, `${phase.name}.request-meta.json`), JSON.stringify(meta, null, 2) + "\n");
    const headers = { ...req.headers };
    for (const name of ["host", "connection", "content-length", "transfer-encoding", "upgrade"]) delete headers[name];
    const response = await fetch(meta.url, {
      method: "POST", headers, body, signal: AbortSignal.timeout(180_000),
    });
    const responseBody = await response.text();
    const responseMeta = {
      status: response.status, finishedAt: stamp(),
      headers: Object.fromEntries(["content-type", "x-request-id", "request-id"]
        .filter((name) => response.headers.has(name)).map((name) => [name, response.headers.get(name)])),
    };
    await writeFile(join(out, `${phase.name}.response.txt`), responseBody);
    await writeFile(join(out, `${phase.name}.response-meta.json`), JSON.stringify(responseMeta, null, 2) + "\n");
    Object.assign(phase, responseMeta, streamResult(responseBody), { requestSha256: sha256(body), responseSha256: sha256(responseBody) });
    res.writeHead(response.status, { "content-type": response.headers.get("content-type") ?? "application/json" });
    res.end(responseBody);
  } catch (error) {
    if (phase) phase.proxyError = String(error.message);
    res.writeHead(400, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: { message: String(error.message), code: "probe_recording_failed" } }));
  }
});
await new Promise((done) => proxy.listen(0, "127.0.0.1", done));
const port = proxy.address().port;

const config = `model = "xingchiapi/gpt-6.1-sol"
model_provider = "gate"
model_reasoning_effort = "low"
approval_policy = "never"
sandbox_mode = "read-only"
[model_providers.gate]
name = "本机门禁验证"
base_url = "http://127.0.0.1:${port}/v1"
wire_api = "responses"
requires_openai_auth = false
request_max_retries = 0
stream_max_retries = 0
http_headers = { "X-Magpie-Session" = "${session}" }
`;
await writeFile(join(home, "config.toml"), config);

const item = (role, text) => ({
  type: "message", role,
  content: [{ type: role === "assistant" ? "output_text" : "input_text", text }],
  ...(role === "assistant" ? { phase: "final_answer" } : {}),
});
const history = [];
for (let n = 1; n <= 101; n++) history.push(item("user", `确认 ${n}。`), item("assistant", "好。"));

async function run(name, items) {
  const meta = {
    timestamp: new Date().toISOString(), type: "session_meta",
    payload: {
      id: session, timestamp: new Date().toISOString(), cwd: project,
      originator: "codex_cli_rs", cli_version: "0.174.0", source: "cli", model_provider: "gate",
    },
  };
  const seeded = [meta, ...items.map((payload) => ({ timestamp: meta.timestamp, type: "response_item", payload }))];
  const seedText = seeded.map((row) => JSON.stringify(row)).join("\n") + "\n";
  await writeFile(rollout, seedText);
  await writeFile(join(out, `${name}.seed.jsonl`), seedText);
  phase = { name, forwarded: false };
  const current = phase;
  const child = spawn(process.execPath, [resolve(cli), "exec", "resume", "--json", session,
    "这是历史计数实测，禁止工具调用。只回复 OK。"], {
    cwd: project, windowsHide: true,
    env: { ...process.env, CODEX_HOME: home }, stdio: ["ignore", "pipe", "pipe"],
  });
  let stdout = "", stderr = "";
  child.stdout.on("data", (chunk) => { stdout += chunk; });
  child.stderr.on("data", (chunk) => { stderr += chunk; });
  const timeout = setTimeout(() => child.kill(), 210_000);
  const exit = await new Promise((done, fail) => { child.on("error", fail); child.on("close", done); });
  clearTimeout(timeout);
  current.cliExit = exit;
  await writeFile(join(out, `${name}.cli.stdout.jsonl`), stdout);
  await writeFile(join(out, `${name}.cli.stderr.txt`), stderr);
  console.log(JSON.stringify(current));
  return current;
}

try {
  const long = await run("01-long-history", history);
  const short = await run("02-compact-history", [
    item("user", "摘要：此前用户逐项请求确认 1 至 99，助手均已确认，无其他任务。"),
    ...history.slice(-4),
  ]);
  const verdict = long.errorCode === "session_turn_limit_exceeded" &&
    short.status >= 200 && short.status < 300 && short.completed && short.outputText.trim() ? "PASS" : "STOP";
  const result = {
    startedAt, finishedAt: stamp(), session, model: "xingchiapi/gpt-6.1-sol",
    method: "真实 Codex CLI 0.174.0，隔离 CODEX_HOME，重放合成历史，透明本机记录器原样转发",
    long, short, verdict,
    conclusion: verdict === "PASS" ? "101 条 assistant 历史被上限拒绝；同一会话换摘要加 2 条回复成功，门禁通过。"
      : "门禁未通过，停止后续功能施工；查看原始响应，不能把其他错误误判为服务端计数。",
  };
  await writeFile(join(out, "result.json"), JSON.stringify(result, null, 2) + "\n");
  console.log(`${verdict}: ${result.conclusion}`);
  console.log(`证据目录：${out}`);
  process.exitCode = verdict === "PASS" ? 0 : 2;
} finally {
  proxy.close();
  proxy.closeAllConnections();
}
