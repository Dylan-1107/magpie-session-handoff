// 真宿主验收：临时插件仅放行本工具真实 Codex 的 thread，记录器不修改响应。
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, readFile, writeFile, copyFile } from "node:fs/promises";
import { join } from "node:path";
import { project, stamp, sha, makeRun, runClient, recorderFor } from "./native-gate-kit.mjs";
import { turnMetadata } from "../native.mjs";
import { readSessions } from "../state.mjs";

if (!process.argv.includes("--live-approved")) {
  console.log("未发送模型请求；需已批准额度并显式 --live-approved 才运行真实产品验收。"); process.exit(0);
}
const exec = promisify(execFile);
const magpie = "C:/Users/11829/AppData/Local/Programs/magpie/magpie.exe";
const { out, home } = await makeRun("product-codex");
const pkgDir = join(home, "plugin"), statePath = join(out, "state.json"), allowPath = join(pkgDir, "allowed.json");
await mkdir(pkgDir, { recursive: true });
const pkg = JSON.parse(await readFile(join(project, "package.json"), "utf8"));
const sourceHashes = {};
for (const file of ["session-handoff.hooks.mjs", "session-handoff.middleware.mjs", "native.mjs", "state.mjs", "pressure.mjs", "turn.mjs", "history.mjs", "handoff.mjs"]) {
  await copyFile(join(project, file), join(pkgDir, file)); sourceHashes[file] = sha(await readFile(join(pkgDir, file)));
}
const options = { ...pkg.magpie.options, statePath, replyThreshold: 2, keepRecent: 1, outputItemThreshold: 0 };
await writeFile(allowPath, "[]");
await writeFile(join(pkgDir, "package.json"), JSON.stringify({ name: "magpie-session-handoff-v06-verification", version: pkg.version, type: "module", magpie: { hooks: "./verification.hooks.mjs", middleware: "./session-handoff.middleware.mjs", options } }, null, 2));
// 这个适配器仅限制测试作用域与记录调用；真正产品代码、上下文与返回值原样使用。
await writeFile(join(pkgDir, "verification.hooks.mjs"), `import * as product from './session-handoff.hooks.mjs';
import {turnMetadata} from './native.mjs';
import {readFileSync,appendFileSync} from 'node:fs';
const allowed=()=>JSON.parse(readFileSync(${JSON.stringify(allowPath)},'utf8'));
const trace=(v)=>appendFileSync(${JSON.stringify(join(out, "hooks.trace.jsonl"))},JSON.stringify({at:new Date(Date.now()+28800000).toISOString().replace('Z','+08:00'),...v})+'\\n');
export async function onRequest(body,ctx){
 if(!allowed().includes(turnMetadata(body).thread_id))return;
 const result=await product.onRequest(body,ctx);
 trace({hook:'onRequest',agent:ctx.agent,caller:ctx.caller,protocol:ctx.protocol,session:ctx.session,run:ctx.state.sessionHandoff,marker:result?.__magpie_session_handoff_v06||null});
 return result;
}
export async function onResponse(reply,ctx){
 if(!ctx.state.sessionHandoff)return;
 await product.onResponse(reply,ctx);
 trace({hook:'onResponse',success:ctx.success,run:ctx.state.sessionHandoff,usage:reply?.usage,status:reply?.status});
}
`);
const result = { startedAt: stamp(), productVersion: pkg.version, sourceHashes, options: { replyThreshold: 2, outputItemThreshold: 0, statePath }, method: "真实Magpie hooks+middleware，适配器仅限定真实thread；透明记录器不改任何响应", pass: false, phases: [] };
let installed = false, phase = "01-seed", recorder;
const command = async (...args) => {
  const run = await exec(magpie, args, { windowsHide: true, cwd: project, timeout: 60000, maxBuffer: 2 * 1024 * 1024 });
  return { args, stdout: run.stdout, stderr: run.stderr };
};
try {
  result.install = await command("plugin", "add", pkgDir); installed = true;
  result.configure = await command("plugin", "options", pkgDir, JSON.stringify(options));
  const allowed = [];
  // 复用公共透明记录器；shouldSignal 永远 false，仅在转发前登记真实客户端 thread。
  recorder = await recorderFor("Codex product v0.6", out, () => false);
  const recordListener = recorder;
  // recorderFor 的请求前登记由本机前置透明层完成，不改请求/身份或上游响应。
  const { createServer } = await import("node:http");
  const front = createServer(async (req, res) => {
    try {
      const chunks = []; for await (const c of req) chunks.push(c); const body = Buffer.concat(chunks);
      const meta = turnMetadata(JSON.parse(body));
      if (meta.thread_id && !allowed.includes(meta.thread_id)) { allowed.push(meta.thread_id); await writeFile(allowPath, JSON.stringify(allowed)); }
      const headers = { ...req.headers }; for (const h of ["host", "connection", "content-length", "transfer-encoding", "accept-encoding"]) delete headers[h];
      const response = await fetch(`http://127.0.0.1:${recordListener.port}${req.url}`, { method: req.method, headers, body, signal: AbortSignal.timeout(150000) });
      res.writeHead(response.status, { "content-type": response.headers.get("content-type") || "application/json" }).end(Buffer.from(await response.arrayBuffer()));
    } catch (error) { res.writeHead(502).end(JSON.stringify({ error: { message: error.message } })); }
  });
  await new Promise((done) => front.listen(0, "127.0.0.1", done));
  result.frontPort = front.address().port;
  await writeFile(join(home, "config.toml"), `model = "xingchiapi/gpt-6.1-sol"
model_provider = "product_test"
model_reasoning_effort = "low"
model_context_window = 1050000
approval_policy = "never"
sandbox_mode = "read-only"
project_doc_max_bytes = 0
[model_providers.product_test]
name = "本机产品验收"
base_url = "http://127.0.0.1:${front.address().port}/v1"
wire_api = "responses"
requires_openai_auth = false
request_max_retries = 0
stream_max_retries = 0
`);
  const cli = "C:/Users/11829/AppData/Roaming/npm/node_modules/@openai/codex/bin/codex.js";
  const run = async (args) => {
    const value = await runClient(cli, args, home, { CODEX_HOME: home }, out, phase);
    result.phases.push({ name: phase, exit: value.exit, stdoutSha256: value.stdoutSha256, stderrSha256: value.stderrSha256 });
    assert.equal(value.exit, 0, `${phase} 客户端失败`);
    return value.stdout.split(/\r?\n/).flatMap((line) => { try { return [JSON.parse(line)]; } catch { return []; } });
  };
  try {
    const first = await run(["exec", "--json", "--skip-git-repo-check", "禁止调用工具。这是合成产品验收，请记住标记 V06-PRODUCT-MEMORY，只回复 OK。"]);
    const thread = first.find((r) => r.type === "thread.started")?.thread_id; assert.ok(thread); result.thread = thread;
    phase = "02-threshold";
    await run(["exec", "resume", "--json", "--skip-git-repo-check", thread, "禁止调用工具。记住之前的标记，只回复 OK。"]);
    phase = "03-native-resume";
    const final = await run(["exec", "resume", "--json", "--skip-git-repo-check", thread, "禁止调用工具，只回复最初要求记住的标记。"]);
    assert.ok(final.some((r) => r.item?.text?.trim() === "V06-PRODUCT-MEMORY"), "压缩后标记不正确");
    // 宿主 onResponse 是异步观察，给最后一次计数落盘留出短暂轮询。
    for (let i = 0; i < 50; i++) { const rows = readSessions({ statePath }); if (rows.some((r) => r.compactions >= 1)) break; await new Promise((r) => setTimeout(r, 100)); }
    const rows = readSessions({ statePath }); result.state = rows;
    assert.equal(rows.length, 1); assert.equal(rows[0].strategy, "native"); assert.equal(rows[0].compactions, 1);
    result.pass = true;
  } finally { front.close(); front.closeAllConnections(); }
} catch (error) { result.error = String(error.stack || error); process.exitCode = 1; }
finally {
  if (recorder) { result.captures = recorder.captures; recorder.close(); }
  if (installed) {
    try { result.cleanup = await command("plugin", "rm", pkgDir); }
    catch (error) { result.cleanupError = error.message; result.pass = false; process.exitCode = 1; }
  }
  result.finishedAt = stamp(); await writeFile(join(out, "result.json"), JSON.stringify(result, null, 2) + "\n");
  console.log(`${result.pass ? "PASS" : "FAIL"} 真宿主产品原生压缩验收：${out}`);
  if (result.error) console.log(result.error);
}
