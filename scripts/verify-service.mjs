import assert from 'node:assert/strict';
import { request } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { hostname } from 'node:os';
import { startService } from '../lib/service.mjs';
import { signRequest, syncSummaries, machineSummary } from '../lib/summaries.mjs';
import { readJSON, snapshot } from '../lib/storage.mjs';
import { makeFixture } from './fixtures.mjs';

const fixture = makeFixture();
const service = await startService(fixture.options, { catalog: fixture.catalog });
const origin = `http://127.0.0.1:${service.port}`;
const log = [];
const pass = label => { log.push(label); console.log('通过：' + label); };
const get = async (path, init = {}) => {
  const response = await fetch(origin + path, { ...init, headers: { Authorization: `Bearer ${service.token}`, ...init.headers } });
  return { status: response.status, body: await response.json() };
};
try {
  assert.equal((await fetch(origin + '/api/overview')).status, 401);
  assert.equal((await fetch(origin + '/api/overview', { headers: { Authorization: 'Bearer 中文' } }).catch(() => ({ status: 401 }))).status, 401);
  assert.equal((await get('/api/overview', { headers: { Origin: 'https://example.invalid' } })).status, 403);
} catch (error) {
  // 403 正文是纯文本；分开验证避免 JSON 解析掩盖真正状态。
  if (!String(error).includes('Forbidden')) throw error;
}
try {
  assert.equal((await fetch(origin + '/api/overview', { headers: { Origin: 'https://example.invalid', Authorization: `Bearer ${service.token}` } })).status, 403);
  const wrongHost = await new Promise((resolve, reject) => { const req = request(origin + '/health', { headers: { Host: 'example.invalid' } }, res => { res.resume(); resolve(res.statusCode); }); req.on('error', reject); req.end(); });
  assert.equal(wrongHost, 403);
  assert.equal((await get('/api/overview', { headers: { Origin: 'null' } })).status, 200);
  pass('真实 HTTP：401 鉴权、403 Host/Origin、sandbox Origin null');
  const html = await fetch(origin + '/?uiOrigin=http%3A%2F%2Flocalhost%3A3430');
  assert.ok(html.headers.get('content-security-policy').includes('http://localhost:3430'));
  assert.ok((await html.text()).includes('window.__HANDOFF__'));
  for (const path of ['/app.js', '/start.js', '/style.css', '/bridge.js', '/icon.svg', '/health']) assert.equal((await fetch(origin + path)).status, 200);
  assert.equal((await fetch(origin + '/package.json')).status, 404);
  pass('boot 静态资源、代理 CSP、静态白名单');
  const overview = (await get('/api/overview')).body, expected = snapshot(fixture.options);
  assert.deepEqual(overview.stats, expected.stats); assert.equal(overview.stats.active, 135); assert.equal(overview.stats.reminders, 95); assert.equal(overview.stats.handoffs, 75);
  assert.equal(overview.highest[0].key, 'fixture-99', '99%上下文的夹具压力最高，超过紧急阈值后不能封顶并改按时间排列');
  let cursor = '', keys = [];
  do { const result = (await get('/api/sessions?cursor=' + cursor + '&limit=30')).body; keys.push(...result.items.map(s => s.key)); cursor = result.nextCursor; } while (cursor !== null);
  assert.equal(keys.length, 135); assert.equal(new Set(keys).size, 135);
  assert.equal((await get('/api/sessions?q=' + encodeURIComponent('验收会话 001'))).body.total, 1);
  assert.ok((await get('/api/sessions?level=urgent')).body.items.every(s => s.level === 'urgent'));
  pass('总览与 state 对账：135 会话、95 提醒、75 文档；五批游标无重复无遗漏');
  assert.equal((await get('/api/models')).body.models.length, 65);
  const session = (await get('/api/session?key=fixture-89')).body;
  assert.equal(session.samples.length, 24); assert.equal(session.eventCount, 95);
  assert.equal((await get('/api/events?key=fixture-89&cursor=90')).body.items.length, 5);
  let documents = [], docCursor = '';
  do { const page = (await get('/api/documents?cursor=' + docCursor)).body; documents.push(...page.items); docCursor = page.nextCursor; } while (docCursor !== null);
  assert.equal(documents.length, 75);
  const document = (await get('/api/document?id=' + documents[0].id)).body;
  assert.ok(document.content.includes('全文结束标记-'));
  assert.equal((await get('/api/document?id=..%2Fpackage.json')).status, 400);
  assert.equal((await get('/api/documents?session=missing')).body.total, 0);
  pass('目录65模型、曲线24采样、提醒续拉、75文档全文与越界拒绝');
  for (const action of ['force', 'mute', 'handled', 'resume']) {
    assert.equal((await get('/api/command', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: 'fixture-89', action }) })).status, 200);
  }
  assert.equal((await get('/api/session?key=fixture-89')).body.session.status, 'active');
  assert.equal((await get('/api/options', { method: 'POST', body: '{}' })).status, 405);
  const options = (await get('/api/options')).body;
  assert.equal(options.summary.secretKey, '');
  const summaries = (await get('/api/summaries')).body;
  assert.equal(summaries.machines[0].machine, hostname()); assert.equal(summaries.machines[0].local, true); assert.equal(summaries.machines.length, 3);
  pass('四动作、官方 options 唯一保存面、三机器汇总本机置顶');
  const config = { endpoint: 'https://storage.example.invalid', bucket: 'test-bucket', accessKey: 'EXAMPLE-ACCESS', secretKey: 'EXAMPLE-SECRET' };
  const signed = signRequest(config, 'PUT', 'summaries/test.json', '{}', {}, new Date('2026-01-01T00:00:00Z'));
  assert.ok(signed.headers.Authorization.startsWith('AWS4-HMAC-SHA256 Credential=EXAMPLE-ACCESS/20260101/auto/s3/aws4_request'));
  for (const key of ['letters/test.json', 'summaries/../escape.json', 'summaries/a/b.json']) assert.throws(() => signRequest(config, 'PUT', key, '{}'));
  const calls = [];
  const remote = { ...machineSummary(fixture.options), machine: 'DEMO-REMOTE-C', title: '不能传入页面', cwd: '不能传入页面', secretKey: '不能传入页面' };
  const fetcher = async (url, init) => {
    calls.push({ url, method: init.method, body: init.body });
    if (init.method === 'PUT') return new Response('');
    if (url.includes('list-type=2')) return new Response('<ListBucketResult><Contents><Key>summaries/remote.json</Key></Contents></ListBucketResult>');
    return new Response(JSON.stringify(remote));
  };
  const synced = await syncSummaries({ ...fixture.options, summary: config }, fetcher);
  assert.equal(calls.filter(c => c.method === 'PUT').length, 1); assert.ok(calls[0].url.includes('/summaries/'));
  const transmitted = JSON.parse(calls[0].body); assert.ok(!JSON.stringify(transmitted).includes('验收会话')); assert.equal(transmitted.highest[0].cwd, undefined);
  assert.equal(synced.machines[1].title, undefined); assert.equal(synced.machines[1].secretKey, undefined);
  pass('SigV4固定时间签名、写入前缀限制、离线收发、远端白名单与摘要脱敏');
  writeFileSync(join(fixture.dir, 'results.json'), JSON.stringify({ at: new Date().toISOString(), log, stateCounts: overview.stats }, null, 2));
  console.log('服务冒烟全部通过；真实 R2 未发请求。');
} finally { await service.close(); }
