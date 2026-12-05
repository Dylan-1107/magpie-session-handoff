// 服务冒烟：真实页面 API、本机模型目录及 S3 替身，所有证据保留在项目内。
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve, join } from "node:path";
import { createService } from "../server.mjs";
import { DEFAULTS } from "../pressure.mjs";
import { localStamp } from "../handoff.mjs";
import { startMockGateway, startMockS3 } from "./mock-servers.mjs";

const runtime = resolve("verification/.runtime");
mkdirSync(runtime, { recursive: true });
const root = mkdtempSync(join(runtime, "service-"));
process.env.MSH_MACHINE = "smoke-pc";
const work = join(root, "work", "orion"), handoff = join(work, ".magpie", "handoffs");
mkdirSync(handoff, { recursive: true });
mkdirSync(join(root, "sessions"), { recursive: true });
writeFileSync(join(handoff, "handoff-smoke.md"), "# 冒烟交接\n\n## 目标\n验证服务。\n");
const now = Date.now();
const rows = [
  { key: "s:smoke-1|main", replies: 86, compactions: 3, title: "压缩上限后待交接", status: "active" },
  { key: "s:smoke-2|main", replies: 12, compactions: 1, title: "正在工作", status: "active" },
  { key: "s:smoke-3|main", replies: 6, compactions: 2, title: "已交接", status: "handedoff" },
].map((r, i) => ({ ...r, steps: 250, turns: 4, lastInputTokens: 900000, model: "gpt-6.1-sol", modelId: "xingchiapi/gpt-6.1-sol", agent: "codex", cwd: work, createdAt: now - 3600_000, updatedAt: now - i * 60_000 }));
writeFileSync(join(root, "state.json"), JSON.stringify(rows));
for (const row of rows) {
  const hash = createHash("sha256").update(row.key).digest("hex").slice(0, 16);
  writeFileSync(join(root, "sessions", `${hash}.json`), JSON.stringify({ protocol: "chat", request: { messages: [{ role: "user", content: row.title }] }, at: localStamp() }));
}
writeFileSync(join(root, "events.jsonl"), JSON.stringify({ ts: now, key: rows[0].key, kind: "compact", before: 85, after: 6, replies: 6, compactions: 3 }) + "\n");
writeFileSync(join(root, "samples.jsonl"), rows.map((r) => JSON.stringify({ ts: now, key: r.key, replies: r.replies })).join("\n") + "\n");
const gateway = await startMockGateway(0), s3 = await startMockS3(0, "smoke-pc");
process.env.MSH_GATEWAY = `http://127.0.0.1:${gateway.port}`;
const options = { ...DEFAULTS, statePath: join(root, "state.json"), port: 0, summaryEndpoint: `http://127.0.0.1:${s3.port}`, summaryBucket: "fixture-bucket", summaryAccessKey: "SMOKEACCESS", summarySecretKey: "SMOKESECRET", publishMinutes: 0 };
const svc = createService(options, null, { standalone: true });
const { port } = await svc.listen(0), base = `http://127.0.0.1:${port}`;
const get = async (path, init) => {
  const res = await fetch(base + path, init), text = await res.text();
  let body; try { body = JSON.parse(text); } catch { body = text; }
  return { status: res.status, headers: res.headers, body };
};
const post = (path, body, headers = {}) => get(path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
try {
  let r = await get("/api/health");
  assert.equal(r.status, 200); assert.equal(r.body.machine, "smoke-pc");
  assert.equal(r.body.version, JSON.parse(readFileSync(new URL("../package.json", import.meta.url))).version);
  r = await get("/api/overview");
  assert.equal(r.body.activeSessions, 2); assert.equal(r.body.totalSessions, 3); assert.equal(r.body.levels.urgent, 1); assert.equal(r.body.recentHandoff.name, "handoff-smoke.md");
  r = await get("/api/sessions?limit=2");
  assert.equal(r.body.total, 3); assert.equal(r.body.sessions[0].title, rows[0].title); assert.equal(r.body.nextOffset, 2);
  r = await get("/api/sessions?status=handedoff"); assert.equal(r.body.total, 1);
  r = await get(`/api/session?key=${encodeURIComponent(rows[0].key)}`);
  assert.equal(r.body.samples.length, 1); assert.equal(r.body.events.length, 1); assert.equal(r.body.docs.length, 1);
  r = await get("/api/docs?limit=5"); assert.equal(r.body.total, 1);
  r = await get(`/api/doc?path=${encodeURIComponent(r.body.docs[0].path)}`); assert.ok(r.body.text.includes("冒烟交接"));
  r = await get(`/api/doc?path=${encodeURIComponent(join(root, "state.json"))}`); assert.equal(r.status, 404);
  r = await get("/api/catalog"); assert.ok(r.body.providers.length >= 2);
  r = await get("/api/options"); assert.equal("summarySecretKey" in r.body, false); assert.equal(r.body.summarySecretKeySet, true);
  for (const old of ["stepsWatch", "turnsUrgent", "contextSoft"]) assert.equal(old in r.body, false);
  console.log("PASS 服务：版本、分页、回复状态、详情、文档路径边界、目录、密钥不回显");

  r = await get("/api/machines"); assert.equal(r.body.configured, true); assert.equal(r.body.local.machine, "smoke-pc");
  assert.deepEqual(r.body.remote.map((m) => m.machine).sort(), ["edge-01", "studio-mini"]);
  r = await post("/api/summary/test", {}); assert.equal(r.body.ok, true); assert.equal(r.body.objects, 2);
  r = await post("/api/summary/publish", {}); assert.equal(r.body.key, "summaries/smoke-pc.json");
  console.log("PASS R2：读取远程摘要、连接检查、发布 summaries/ 对象（本机 S3 替身）");

  r = await post("/api/action", { key: rows[0].key, action: "never" }); assert.equal(r.body.neverHandoff, true);
  r = await get("/api/sessions?status=never"); assert.equal(r.body.total, 1);
  r = await post("/api/action", { key: rows[0].key, action: "allow" }); assert.equal(r.body.neverHandoff, false);
  r = await post("/api/action", { key: rows[0].key, action: "handoff" }); assert.equal(r.body.status, "handedoff"); assert.ok(existsSync(r.body.path));
  r = await post("/api/action", { key: rows[0].key, action: "resume" }); assert.equal(r.body.status, "active");
  r = await post("/api/action", { key: rows[0].key, action: "mute" }); assert.equal(r.status, 400);
  r = await post("/api/options", { replyThreshold: 88, maxCompactions: 4, autoCompact: false, enabled: false, stepsWatch: 1 });
  assert.equal(r.body.replyThreshold, 88); assert.equal(r.body.maxCompactions, 4); assert.equal(r.body.autoCompact, false); assert.equal(r.body.enabled, false); assert.equal("stepsWatch" in r.body, false);
  console.log("PASS 动作与设置：永不交接/取消/真实交接落盘/恢复/拒绝旧动作/删除旧字段");

  r = await get("/"); assert.equal(r.status, 200); assert.ok(r.body.includes("会话交接")); assert.ok(r.headers.get("content-security-policy").includes("default-src 'self'"));
  r = await get("/?uiOrigin=https://magpie.example"); assert.ok(r.headers.get("content-security-policy").includes("https://magpie.example"));
  r = await get("/api/overview", { headers: { origin: "http://evil.example" } }); assert.equal(r.status, 403);
  r = await get("/api/overview", { headers: { origin: "null" } }); assert.equal(r.status, 200); assert.equal(r.headers.get("access-control-allow-origin"), "null");
  r = await get("/api/action", { method: "OPTIONS", headers: { origin: "null", "access-control-request-method": "POST", "access-control-request-headers": "content-type" } }); assert.equal(r.status, 204); assert.equal(r.headers.get("access-control-allow-origin"), "null");
  r = await post("/api/action", { key: rows[1].key, action: "never" }, { origin: "null" }); assert.equal(r.status, 200); assert.equal(r.body.neverHandoff, true);
  console.log("PASS 页面安全：CSP、跨站拒绝、Magpie 沙箱 null Origin 的 GET/预检/POST");
  console.log("service smoke passed (4 groups)");
  console.log(`证据目录：${root}`);
} finally {
  await svc.close(); gateway.close(); gateway.closeAllConnections(); s3.close(); s3.closeAllConnections();
}
