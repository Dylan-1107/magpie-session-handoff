// 实测公共工具：透明记录真实客户端；凭据不落证据，调用总预算落盘。
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile, open, unlink } from "node:fs/promises";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
export const project = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const stamp = () => new Date(Date.now() + 8 * 3600000).toISOString().replace("Z", "+08:00");
export const sha = (data) => createHash("sha256").update(data).digest("hex");
export const cleanEnv = () => Object.fromEntries(Object.entries(process.env).filter(([key]) => !/KEY|TOKEN|SECRET|AUTH|PASSWORD/i.test(key)));
const ledgerPath = join(project, "verification/model-call-budget.json");
export async function budgetUse(client, path) {
  let lock;
  for (let i = 0; i < 100 && !lock; i++) {
    try { lock = await open(ledgerPath + ".lock", "wx"); }
    catch (e) { if (e.code !== "EEXIST") throw e; await new Promise((r) => setTimeout(r, 20)); }
  }
  if (!lock) throw new Error("真实调用预算锁繁忙，未转发");
  try {
  let ledger;
  try { ledger = JSON.parse(await readFile(ledgerPath, "utf8")); }
  catch { ledger = { approved: 32, used: 3, prior: "gate-native-codex-2026-12-06T00-27-32.906+08-00/result.json", calls: [] }; }
  if (ledger.used >= ledger.approved) throw new Error("用户批准的 32 次真实调用已用尽");
  ledger.used++;
  ledger.calls.push({ number: ledger.used, at: stamp(), client, path });
  await writeFile(ledgerPath, JSON.stringify(ledger, null, 2) + "\n");
  } finally { await lock.close(); await unlink(ledgerPath + ".lock"); }
}
export function changeUsage(raw, protocol, { tokens = 1000000000, anthropicStart = true } = {}) {
  let changes = 0;
  const mutate = (event) => {
    if (protocol === "anthropic") {
      // input_tokens 驱动上下文用量；仅在已收到成功完成的整段响应内改用量。
      const usage = event.type === "message_start" && anthropicStart ? event.message?.usage : event.type === "message_delta" ? event.usage : null;
      if (usage && Number.isFinite(usage.input_tokens)) { usage.input_tokens = tokens; changes++; }
    } else if (protocol === "responses" && event.type === "response.completed" && !event.response?.error && event.response?.status === "completed") {
      if (event.response.usage) { event.response.usage.total_tokens = tokens; changes++; }
    } else if (protocol === "chat" && event.usage && !event.error) {
      // Chat 的上下文计量通常由 prompt_tokens 读入，同时保留可核对的 total_tokens。
      event.usage.prompt_tokens = tokens;
      event.usage.total_tokens = tokens + (event.usage.completion_tokens || 0); changes++;
    }
    return event;
  };
  const text = raw.replace(/^(data: ?)([^\r\n]+)(\r?)$/gm, (line, prefix, json, end) => {
    try { return prefix + JSON.stringify(mutate(JSON.parse(json))) + end; } catch { return line; }
  });
  return { text, changes };
}
export async function recorderFor(client, out, shouldSignal, mutator = changeUsage) {
  const captures = [];
  const server = createServer(async (req, res) => {
    let current, name;
    try {
      if (req.method !== "POST") { res.writeHead(404).end(); return; }
      const chunks = []; for await (const c of req) chunks.push(c);
      const body = Buffer.concat(chunks), parsed = JSON.parse(body);
      await budgetUse(client, req.url);
      const protocol = req.url.includes("responses") ? "responses" : req.url.includes("messages") ? "anthropic" : "chat";
      current = { sequence: captures.length + 1, at: stamp(), path: req.url, protocol, requestSha256: sha(body),
        headers: Object.fromEntries(["user-agent", "originator", "x-codex-window-id", "x-magpie-session"].filter((k) => req.headers[k]).map((k) => [k, req.headers[k]])) };
      captures.push(current);
      name = String(current.sequence).padStart(2, "0");
      await writeFile(join(out, `${name}.request.json`), body);
      const headers = { ...req.headers };
      for (const h of ["host", "connection", "content-length", "transfer-encoding", "upgrade", "accept-encoding"]) delete headers[h];
      const upstream = await fetch(`http://127.0.0.1:3425${req.url}`, { method: "POST", headers, body, signal: AbortSignal.timeout(120000) });
      const raw = Buffer.from(await upstream.arrayBuffer());
      current.status = upstream.status;
      await writeFile(join(out, `${name}.upstream.response.txt`), raw);
      let downstream = raw;
      if (upstream.ok && !/"type"\s*:\s*"(?:error|response.failed)"/.test(raw.toString()) && shouldSignal(parsed, current)) {
        const result = mutator(raw.toString(), protocol);
        if (result.changes) { downstream = Buffer.from(result.text); current.signalChanges = result.changes; }
      }
      current.upstreamResponseSha256 = sha(raw); current.downstreamResponseSha256 = sha(downstream); current.finishedAt = stamp();
      await writeFile(join(out, `${name}.downstream.response.txt`), downstream);
      await writeFile(join(out, `${name}.meta.json`), JSON.stringify(current, null, 2) + "\n");
      res.writeHead(upstream.status, { "content-type": upstream.headers.get("content-type") || "text/event-stream" }).end(downstream);
    } catch (error) {
      if (current) { current.error = error.message; await writeFile(join(out, `${name}.meta.json`), JSON.stringify(current, null, 2)); }
      res.writeHead(502, { "content-type": "application/json" }).end(JSON.stringify({ error: { message: error.message } }));
    }
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  return { port: server.address().port, captures, close() { server.close(); server.closeAllConnections(); } };
}
export async function runClient(cli, args, home, env, out, phase) {
  const child = spawn(process.execPath, [cli, ...args], { cwd: home, env: { ...cleanEnv(), ...env }, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  let stdout = "", stderr = "";
  child.stdout.on("data", (c) => stdout += c); child.stderr.on("data", (c) => stderr += c);
  const timer = setTimeout(() => child.kill(), 180000);
  const exit = await new Promise((done, fail) => { child.once("error", fail); child.once("close", done); }); clearTimeout(timer);
  await writeFile(join(out, `${phase}.stdout.jsonl`), stdout); await writeFile(join(out, `${phase}.stderr.txt`), stderr);
  return { exit, stdoutSha256: sha(stdout), stderrSha256: sha(stderr), stdout, stderr };
}
export async function makeRun(client) {
  const out = join(project, "verification", `gate-native-${client}-${stamp().replaceAll(":", "-")}`);
  const home = join(project, "verification/.runtime", `${client}-${randomUUID()}`);
  await mkdir(out, { recursive: true }); await mkdir(home, { recursive: true });
  return { out, home };
}
