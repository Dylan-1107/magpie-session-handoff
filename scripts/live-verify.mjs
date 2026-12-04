// 只读核对本机真实服务、生产文件与 summaries/；不调用模型。
import assert from "node:assert/strict";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assess, resolveOptions } from "../pressure.mjs";
import { readCredentials, s3Request } from "../summary.mjs";

const project = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const configDir = join(homedir(), ".config", "magpie");
const config = JSON.parse(readFileSync(join(configDir, "plugins.json"), "utf8"));
const plugin = config.plugins.find(p => p.spec.includes("magpie-session-handoff"));
assert.ok(plugin, "本插件已安装");
const dir = join(configDir, "plugin-work", "session-handoff");
let overrides = {};
try { overrides = JSON.parse(readFileSync(join(dir, "overrides.json"), "utf8")); } catch {}
const options = resolveOptions({ ...plugin.options, ...overrides });
const origin = `http://127.0.0.1:${options.servicePort}`;
const html = await (await fetch(origin)).text();
const token = html.match(/"token":"([a-f0-9]+)"/)?.[1];
assert.ok(token, "服务启动数据存在，令牌仅在内存使用");
const get = async path => {
  const response = await fetch(`${origin}/api/${path}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20000) });
  assert.equal(response.status, 200, `真实接口 ${path.split("?")[0]}`);
  return response.json();
};
// 同一个进程内连续读取，记录时以本次实际文件为准。
const rows = JSON.parse(readFileSync(options.statePath || join(dir, "state.json"), "utf8"));
const overview = await get("overview");
const sessions = (await get("sessions")).sessions;
const events = readFileSync(join(dir, "events.jsonl"), "utf8").trim().split("\n").filter(Boolean).map(JSON.parse);
const day = value => new Intl.DateTimeFormat("en-CA", {timeZone:"Asia/Shanghai",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(value));
const todayEvents = events.filter(e => e.kind === "inject" && day(e.ts) === day(Date.now()));
assert.equal(overview.totalSessions, rows.length);
assert.equal(sessions.length, rows.length);
assert.equal(overview.todayReminders, todayEvents.length);
const expectedLevels = {low:0,watch:0,recommended:0,urgent:0};
for (const row of rows) {
  const actual = sessions.find(s => s.key === row.key);
  assert.ok(actual);
  assert.equal(actual.steps, row.steps);
  assert.equal(actual.turns, row.turns);
  assert.equal(actual.ratio, assess(row, options).ratio);
  expectedLevels[assess(row, options).level]++;
}
assert.deepEqual(overview.levels, expectedLevels);
const handoffs = (await get("handoffs")).handoffs;
assert.equal(overview.todayHandoffs, handoffs.filter(h => day(h.mtime) === day(Date.now())).length);
for (const handoff of handoffs) assert.equal(handoff.size, statSync(handoff.path).size);
const active = sessions.find(s => s.agent === "codex" && s.title?.includes("magpie-session-handoff"));
assert.ok(active?.steps >= 61, "真实施工会话已超过 watch 60");
const activeDetail = await get(`session?key=${encodeURIComponent(active.key)}`);
assert.ok(activeDetail.events.some(e => e.steps === 60 && e.level === "watch"), "真实网关第 60 请求已注入 watch");
assert.ok(activeDetail.events.some(e => e.steps >= 61), "后续计数请求持续记录提醒");
assert.ok(activeDetail.samples.length > 0, "真实 30 秒采样已落盘");
const settings = await get("settings");
assert.deepEqual([options.stepsWatch,options.stepsSoft,options.stepsUrgent], [60,80,92]);
assert.deepEqual([options.turnsWatch,options.turnsSoft,options.turnsUrgent], [30,50,70]);
assert.deepEqual([options.contextWatch,options.contextSoft,options.contextUrgent], [.4,.6,.85]);
assert.equal(options.language, "zh"); assert.equal(options.machineName, "家里电脑");
const summary = await get("summary-all");
assert.equal(summary.localOnly, false); assert.equal(summary.machines[0].machineName, "家里电脑");
assert.ok(!summary.error, "R2 列表读取成功");
const cred = readCredentials(options.summaryCredPath);
assert.ok(cred);
const published = await (await s3Request(cred, "GET", "summaries/家里电脑.json")).json();
assert.equal(published.machineName, "家里电脑");
assert.ok(Date.now() - published.generatedAt < 120000, "R2 本机摘要在最近两分钟内发布");
const evidence = {
  checkedAt: new Date().toLocaleString("sv-SE", {timeZone:"Asia/Shanghai"}) + "+08:00",
  realGateway: true, modelCallsFromVerifier: 0,
  version: "0.3.0", totalSessions: rows.length,
  overview: {machineName:overview.machineName,todayReminders:overview.todayReminders,todayHandoffs:overview.todayHandoffs,activeSessions:overview.activeSessions,levels:overview.levels,totalSessions:overview.totalSessions},
  stateCompared: true, handoffSizesCompared: true,
  activeSession: {title:"Magpie 实际会话",steps:active.steps,turns:active.turns,ratio:active.ratio,level:active.level,events:activeDetail.events.length,samples:activeDetail.samples.length,watchAt60:true,continuedAfter61:true},
  thresholdsPreserved: true,
  summary: {read:true,published:!!settings.summary.publishedAt,objectVerified:true,machines:summary.machines.map(m => ({machineName:m.machineName,local:m.local,stale:m.stale})),fresh:true},
};
const name = process.argv[2] || "live-data.json";
if (!/^[\w-]+\.json$/.test(name)) throw new Error("证据文件名无效");
writeFileSync(join(project, "verification", "logs", name), JSON.stringify(evidence, null, 2) + "\n");
console.log(JSON.stringify({checkedAt:evidence.checkedAt,totalSessions:rows.length,stateCompared:true,steps:active.steps,events:activeDetail.events.length,samples:activeDetail.samples.length,r2Published:true,r2Read:true}));
