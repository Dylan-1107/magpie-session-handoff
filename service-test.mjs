// 真实子进程监听 + curl 验接口，不接触本机生产数据和模型。
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, utimesSync, symlinkSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
import { publishSummary, fetchSummaries, s3Request } from "./summary.mjs";

const root = fileURLToPath(new URL("./", import.meta.url));
mkdirSync(join(root, "verification", "tmp"), { recursive: true });
const dir = mkdtempSync(join(root, "verification", "tmp", "service-"));
const cwd = join(dir, "project");
const handoffDir = join(cwd, ".magpie", "handoffs");
mkdirSync(handoffDir, { recursive: true });
const docPath = join(handoffDir, "handoff-current.md");
const content = "# 目标\n验证会话交接\n\n# 已完成\n本地测试\n";
writeFileSync(docPath, content);
writeFileSync(join(handoffDir, "notes.md"), "不算交接文档");
const old = join(handoffDir, "handoff-old.md");
writeFileSync(old, "old"); utimesSync(old, new Date(Date.now() - 100000), new Date(Date.now() - 100000));
const outside = join(dir, "outside.md"); writeFileSync(outside, "目录外文件");
let symlinkTested = true;
try { symlinkSync(outside, join(handoffDir, "handoff-escape.md")); } catch { symlinkTested = false; }
const row = { key: "fixture#one", title: "接口验收", agent: "codex", model: "gpt-6.1-sol", cwd, steps: 61, turns: 8, lastInputTokens: 525000, createdAt: Date.now() - 10000, updatedAt: Date.now(), status: "active" };
writeFileSync(join(dir, "state.json"), JSON.stringify([row]));
writeFileSync(join(dir, "events.jsonl"), `${JSON.stringify({ ts: Date.now(), key: row.key, kind: "inject", level: "watch", steps: 61, turns: 8, ratio: .5 })}\ninvalid-tail`);
writeFileSync(join(dir, "samples.jsonl"), `${JSON.stringify({ ts: Date.now() - 8 * 86400000, key: row.key, steps: 1 })}\n`);
const child = spawn(process.execPath, ["service.mjs"], { cwd: root, env: { ...process.env, MAGPIE_HANDOFF_WORKDIR: dir, MAGPIE_HANDOFF_PORT: "0", MAGPIE_HANDOFF_OPTIONS: "{}" }, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
let output = "";
let errors = "";
child.stdout.on("data", (s) => { output += s; }); child.stderr.on("data", (s) => { errors += s; });
try {
  const deadline = Date.now() + 8000;
  while (!output.includes("http://") && Date.now() < deadline && child.exitCode === null) await new Promise((done) => setTimeout(done, 30));
  const origin = output.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
  assert.ok(origin, `服务启动：${errors}`);
  const htmlResponse = await fetch(origin);
  const html = await htmlResponse.text();
  const token = html.match(/"token":"([a-f0-9]+)"/)[1];
  assert.ok(htmlResponse.headers.get("content-security-policy").includes(origin));
  const curl = (path, body, extra = []) => {
    const args = ["--silent", "--show-error", "--max-time", "10", "-H", `Authorization: Bearer ${token}`, ...extra];
    if (body !== undefined) args.push("-H", "Content-Type: application/json", "--data-binary", JSON.stringify(body));
    args.push(`${origin}${path}`);
    const result = spawnSync("curl.exe", args, { encoding: "utf8", windowsHide: true });
    assert.equal(result.status, 0, "curl 调用成功");
    return JSON.parse(result.stdout);
  };
  const overview = curl("/api/overview");
  assert.equal(overview.todayReminders, 1); assert.equal(overview.todayHandoffs, 1); assert.equal(overview.activeSessions, 1); assert.equal(overview.levels.watch, 1); assert.equal(overview.latestHandoff.path, docPath);
  assert.equal(curl("/api/sessions").sessions[0].handoffs.length, 1);
  const detail = curl(`/api/session?key=${encodeURIComponent(row.key)}`);
  assert.equal(detail.session.agent, "codex"); assert.equal(detail.events.length, 1); assert.equal(detail.samples.length, 1);
  assert.equal(curl("/api/handoffs").handoffs.length, 1);
  assert.equal(curl(`/api/handoff?path=${encodeURIComponent(docPath)}`).content, content);
  assert.match(curl(`/api/handoff?path=${encodeURIComponent(outside)}`).error, /交接目录/);
  const settings = curl("/api/settings"); assert.equal(settings.options.stepsWatch, 60);
  assert.equal(curl("/api/settings", { stepsWatch: 22, machineName: "测试机器" }).ok, true);
  assert.equal(curl("/api/settings").options.stepsWatch, 22);
  assert.equal(curl("/api/settings", { handoffDir: "../" }).error, "交接目录须为工作目录中的相对目录");
  for (const action of ["force", "mute", "unmute", "handled"]) assert.equal(curl("/api/command", { key: row.key, action }).command.action, action);
  assert.equal(curl("/api/sessions").sessions[0].status, "handled");
  assert.ok(curl("/api/command", { key: row.key, action: "delete" }).error);
  const summary = curl("/api/summary-all"); assert.equal(summary.localOnly, true); assert.equal(summary.machines[0].local, true); assert.equal(summary.machines[0].machineName, "测试机器"); assert.ok(summary.fetchedAt);
  assert.equal((await fetch(`${origin}/api/overview`)).status, 401);
  assert.equal((await fetch(`${origin}/api/overview`, { headers: { Authorization: `Bearer ${token}`, Origin: "https://unrelated.invalid" } })).status, 403);
  assert.equal((await fetch(`${origin}/api/overview`, { headers: { Authorization: `Bearer ${token}`, Origin: "null" } })).status, 200);
  assert.equal((await fetch(`${origin}/api/overview`, { method: "OPTIONS", headers: { Origin: "null" } })).status, 204);
  const hostProbe = spawnSync("curl.exe", ["--silent", "--output", "NUL", "--write-out", "%{http_code}", "--header", "Host: unrelated.invalid", `${origin}/`], { encoding: "utf8", windowsHide: true });
  assert.equal(hostProbe.stdout, "403", "使用 curl 真实发送伪造 Host");
  assert.equal((await fetch(`${origin}/?uiOrigin=javascript:bad`)).status, 400);
  const proxy = await fetch(`${origin}/?uiOrigin=${encodeURIComponent("https://magpie.invalid")}`);
  assert.ok(proxy.headers.get("content-security-policy").includes("https://magpie.invalid"));
  for (const asset of ["app.js", "bridge.js", "style.css", "icon.svg"]) assert.equal((await fetch(`${origin}/${asset}`)).status, 200);
  assert.equal((await fetch(`${origin}/service.mjs`)).status, 404);
  const retained = readFileSync(join(dir, "samples.jsonl"), "utf8").trim().split("\n").map(JSON.parse);
  assert.equal(retained.length, 1); assert.equal(retained[0].steps, 61);
  console.log("service: 逐接口 curl、设置/commands、文档边界、Bearer/Host/Origin/CSP、7 天采样保留：通过");
  console.log(`service: 文件符号链接越界${symlinkTested ? "已验证" : "未测（系统未授予创建权限）"}`);
} finally { child.kill(); if (child.exitCode === null) await once(child, "exit"); }

// SigV4 与分页使用本地模拟 transport，绝不上传真实凭据。
const credPath = join(dir, "fixture-cred.json");
writeFileSync(credPath, JSON.stringify({ endpoint: "https://storage.invalid", bucket: "fixture", access_key_id: "fixture-key", secret_access_key: "fixture-secret" }));
const calls = [];
const transport = async (url, request) => {
  calls.push({ url, request });
  const parsed = new URL(url);
  if (request.method === "PUT") { assert.ok(parsed.pathname.startsWith("/fixture/summaries/")); assert.ok(request.headers.authorization.includes("SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date")); return new Response("", { status: 200 }); }
  if (parsed.search) { assert.equal(parsed.searchParams.get("prefix"), "summaries/"); return new Response("<ListBucketResult><IsTruncated>false</IsTruncated><Contents><Key>summaries/remote.json</Key></Contents><Contents><Key>letters/no.txt</Key></Contents></ListBucketResult>"); }
  return Response.json({ machineName: "远程机器", generatedAt: Date.now() - 400000, overview: { todayReminders: 2 }, sessions: [] });
};
assert.equal((await publishSummary(credPath, { machineName: "测试机器", overview: {}, sessions: [] }, transport)).enabled, true);
assert.equal((await fetchSummaries(credPath, transport)).machines.length, 1);
assert.ok(calls.every((c) => !new URL(c.url).pathname.includes("letters/")));
await assert.rejects(() => s3Request({ endpoint: "https://storage.invalid", bucket: "fixture" }, "PUT", "letters/no.txt"), /路径无效/);
console.log("summary: SigV4 请求形状、summaries 前缀隔离、凭据缺失降级：通过");
console.log("all service tests passed");
