// Service smoke test: a temp state directory and temp handoff documents,
// the fixture catalog and S3 stand-ins on ephemeral ports, and the page
// service on an ephemeral port. Every route the page uses is called here.
//
// Usage: node tools/smoke-service.mjs

import assert from "node:assert";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createService } from "../server.mjs";
import { startMockGateway, startMockS3 } from "./mock-servers.mjs";

const root = mkdtempSync(join(tmpdir(), "msh-svc-"));
process.env.MSH_MACHINE = "smoke-pc";

const work = join(root, "work", "orion");
const handoff = join(work, ".magpie", "handoffs");
mkdirSync(handoff, { recursive: true });
writeFileSync(
  join(handoff, "handoff-smoke.md"),
  "# Smoke handoff\n\n## Goal\nTest the page service.\n\n## Done\n- state, docs, actions\n",
);
const now = Date.now();
const rows = [
  {
    key: "s:smoke-1#aaa",
    base: "s:smoke-1",
    turns: 4,
    steps: 95,
    lastInputTokens: 900000,
    model: "gpt-6.1-sol",
    modelId: "xingchiapi/gpt-6.1-sol",
    agent: "codex",
    cwd: work,
    title: "A session at urgent",
    status: "active",
    level: "urgent",
    ratio: 0.9,
    createdAt: now - 3600_000,
    updatedAt: now - 60_000,
  },
  {
    key: "s:smoke-2#bbb",
    base: "s:smoke-2",
    turns: 2,
    steps: 61,
    lastInputTokens: 500000,
    model: "gpt-6.1-sol",
    modelId: "xingchiapi/gpt-6.1-sol",
    agent: "zcode",
    cwd: work,
    title: "A session at watch",
    status: "active",
    level: "watch",
    ratio: 0.48,
    createdAt: now - 1800_000,
    updatedAt: now - 120_000,
  },
  {
    key: "s:smoke-3#ccc",
    base: "s:smoke-3",
    turns: 1,
    steps: 10,
    model: "gpt-6.1-sol",
    modelId: "xingchiapi/gpt-6.1-sol",
    agent: "dsh",
    cwd: work,
    title: "A handled session",
    status: "handled",
    level: "low",
    ratio: 0.1,
    createdAt: now - 600_000,
    updatedAt: now - 300_000,
  },
];
writeFileSync(join(root, "state.json"), JSON.stringify(rows));
writeFileSync(
  join(root, "events.jsonl"),
  JSON.stringify({ ts: now - 30_000, key: rows[0].key, level: "urgent", steps: 95, turns: 4, ratio: 0.9, kind: "inject" }) + "\n",
);
writeFileSync(
  join(root, "samples.jsonl"),
  rows
    .map((r, i) => JSON.stringify({ ts: now - (2 - i) * 60_000, key: r.key, steps: r.steps, turns: r.turns, ratio: r.ratio, level: r.level }))
    .join("\n") + "\n",
);

const gateway = await startMockGateway(0);
const s3 = await startMockS3(0, "smoke-pc");
process.env.MSH_GATEWAY = `http://127.0.0.1:${gateway.port}`;

const options = {
  enabled: true,
  models: ["xingchiapi/*"],
  stepsWatch: 60,
  stepsSoft: 80,
  stepsUrgent: 92,
  turnsWatch: 30,
  turnsSoft: 50,
  turnsUrgent: 70,
  contextWatch: 0.4,
  contextSoft: 0.6,
  contextUrgent: 0.85,
  modelWindows: { "gpt-6.1-sol": 1000000 },
  handoffDir: ".magpie/handoffs",
  language: "zh",
  statePath: join(root, "state.json"),
  port: 0,
  summaryEndpoint: `http://127.0.0.1:${s3.port}`,
  summaryBucket: "fixture-bucket",
  summaryAccessKey: "SMOKEACCESS",
  summarySecretKey: "SMOKESECRET",
  publishMinutes: 0,
};
const svc = createService(options, null, { standalone: true });
const { port } = await svc.listen(0);
const base = `http://127.0.0.1:${port}`;
const get = async (path, init) => {
  const res = await fetch(base + path, init);
  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  return { status: res.status, headers: res.headers, body };
};

try {
  let r = await get("/api/health");
  assert.equal(r.status, 200);
  assert.equal(r.body.machine, "smoke-pc");
  assert.equal(r.body.version, "0.3.0");

  r = await get("/api/overview");
  assert.equal(r.status, 200);
  assert.equal(r.body.activeSessions, 2);
  assert.equal(r.body.totalSessions, 3);
  assert.equal(r.body.levels.urgent, 1);
  assert.equal(r.body.recentHandoff.name, "handoff-smoke.md");

  r = await get("/api/sessions?limit=2");
  assert.equal(r.status, 200);
  assert.equal(r.body.total, 3);
  assert.equal(r.body.sessions[0].title, "A session at urgent");
  assert.equal(r.body.sessions[0].level, "urgent");
  assert.equal(r.body.nextOffset, 2);

  r = await get("/api/sessions?status=handled&limit=5");
  assert.equal(r.body.total, 1);
  assert.equal(r.body.sessions[0].status, "handled");

  r = await get(`/api/session?key=${encodeURIComponent(rows[0].key)}`);
  assert.equal(r.status, 200);
  assert.equal(r.body.samples.length, 1);
  assert.equal(r.body.events.length, 1);
  assert.equal(r.body.docs.length, 1);

  r = await get("/api/docs?limit=5");
  assert.equal(r.status, 200);
  assert.equal(r.body.total, 1);
  assert.equal(r.body.docs[0].name, "handoff-smoke.md");

  const docPath = r.body.docs[0].path;
  r = await get(`/api/doc?path=${encodeURIComponent(docPath)}`);
  assert.equal(r.status, 200);
  assert.ok(r.body.text.includes("# Smoke handoff"));

  r = await get(`/api/doc?path=${encodeURIComponent(join(root, "state.json"))}`);
  assert.equal(r.status, 404, "a path outside the handoff folders is refused");

  r = await get("/api/catalog");
  assert.equal(r.status, 200);
  assert.ok(r.body.providers.length >= 2);

  r = await get("/api/options");
  assert.equal(r.status, 200);
  assert.equal("summarySecretKey" in r.body, false, "the secret is never returned");
  assert.equal(r.body.summarySecretKeySet, true);

  r = await get("/api/machines");
  assert.equal(r.status, 200);
  assert.equal(r.body.configured, true);
  assert.equal(r.body.local.machine, "smoke-pc");
  assert.deepEqual(r.body.remote.map((m) => m.machine).sort(), ["edge-01", "studio-mini"]);

  r = await get("/api/summary/test", { method: "POST", body: "{}" });
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.objects, 2);

  r = await get("/api/summary/publish", { method: "POST", body: "{}" });
  assert.equal(r.status, 200);
  assert.equal(r.body.key, "summaries/smoke-pc.json");

  r = await get("/api/action", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ key: rows[0].key, action: "mute" }),
  });
  assert.equal(r.status, 200);
  assert.equal(r.body.status, "muted");
  r = await get("/api/sessions?status=muted&limit=5");
  assert.equal(r.body.total, 1);

  r = await get("/api/action", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ key: rows[0].key, action: "resume" }),
  });
  assert.equal(r.body.status, "active");

  r = await get("/api/options", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ stepsWatch: 55, enabled: false }),
  });
  assert.equal(r.status, 200);
  assert.equal(r.body.stepsWatch, 55);
  assert.equal(r.body.enabled, false);

  r = await get("/", { headers: {} });
  assert.equal(r.status, 200);
  assert.ok(String(r.body).includes("会话交接"));
  assert.ok(String(r.headers.get("content-security-policy")).includes("default-src 'self'"));

  r = await get("/?uiOrigin=https://magpie.example");
  assert.ok(String(r.headers.get("content-security-policy")).includes("https://magpie.example"));

  r = await get("/api/overview", { headers: { origin: "http://evil.example" } });
  assert.equal(r.status, 403, "another origin is refused");

  r = await get("/api/overview", { headers: { origin: "null" } });
  assert.equal(r.status, 200, "a sandboxed frame's null origin is allowed");
  assert.equal(r.headers.get("access-control-allow-origin"), "null", "a null origin gets CORS");

  const preflight = await fetch(base + "/api/action", {
    method: "OPTIONS",
    headers: {
      origin: "null",
      "access-control-request-method": "POST",
      "access-control-request-headers": "content-type",
    },
  });
  assert.equal(preflight.status, 204, "preflight is answered");
  assert.equal(preflight.headers.get("access-control-allow-origin"), "null");

  r = await get("/api/action", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "null" },
    body: JSON.stringify({ key: rows[1].key, action: "mute" }),
  });
  assert.equal(r.status, 200, "a JSON POST from Magpie's sandbox works");
  assert.equal(r.body.status, "muted");

  console.log(`service smoke passed: ${port} (catalog ${gateway.port}, s3 ${s3.port})`);
} finally {
  await svc.close();
  gateway.close();
  s3.close();
  rmSync(root, { recursive: true, force: true });
}
