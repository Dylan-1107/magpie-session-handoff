import { createHash, createHmac } from 'node:crypto';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { readJSON, atomicJSON, paths, snapshot } from './storage.mjs';

const hash = text => createHash('sha256').update(text).digest('hex');
const hmac = (key, text) => createHmac('sha256', key).update(text).digest();
const escape = text => encodeURIComponent(text).replace(/[!'()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

export function signRequest(config, method, key = '', payload = '', query = {}, now = new Date()) {
  const base = new URL(config.endpoint);
  if (base.protocol !== 'https:' || base.username || base.password || base.pathname !== '/' || base.search || base.hash) throw new Error('R2 endpoint 必须是无路径的 HTTPS 地址');
  if (!config.bucket || !config.accessKey || !config.secretKey) throw new Error('请先填写完整的汇总传输配置');
  if (key && !/^summaries\/[a-zA-Z0-9._-]+\.json$/.test(key)) throw new Error('只允许访问 summaries/ 前缀下的摘要文件');
  if (method === 'PUT' && (!key || key.slice('summaries/'.length).includes('/'))) throw new Error('摘要只允许写入 summaries/ 下的单个文件');
  const stamp = now.toISOString().replace(/[:-]|\.\d{3}/g, ''), day = stamp.slice(0, 8), region = 'auto';
  const path = `/${escape(config.bucket)}/${key.split('/').map(escape).join('/')}`;
  const qs = Object.keys(query).sort().map(k => `${escape(k)}=${escape(String(query[k]))}`).join('&');
  const digest = hash(payload), headers = { host: base.host, 'x-amz-content-sha256': digest, 'x-amz-date': stamp };
  const names = Object.keys(headers).sort(), signedHeaders = names.join(';');
  const canonical = [method, path, qs, names.map(k => `${k}:${headers[k]}\n`).join(''), signedHeaders, digest].join('\n');
  const scope = `${day}/${region}/s3/aws4_request`;
  const keyDate = hmac(`AWS4${config.secretKey}`, day), keyRegion = hmac(keyDate, region), keyService = hmac(keyRegion, 's3'), signing = hmac(keyService, 'aws4_request');
  const signature = createHmac('sha256', signing).update(`AWS4-HMAC-SHA256\n${stamp}\n${scope}\n${hash(canonical)}`).digest('hex');
  return { url: `${base.origin}${path}${qs ? `?${qs}` : ''}`, headers: { ...headers,
    Authorization: `AWS4-HMAC-SHA256 Credential=${config.accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}` } };
}

export function machineSummary(options) {
  const s = snapshot(options);
  return { schema: 'magpie-session-handoff/1', machine: hostname(), updatedAt: s.updatedAt, stats: s.stats, distribution: s.distribution,
    highest: s.highest.slice(0, 3).map(row => ({ agent: row.agent, model: row.model, level: row.level, turns: row.turns, steps: row.steps,
      ratio: row.ratio, pressure: row.pressure, updatedAt: row.updatedAt })) };
}

function safeSummary(raw) {
  if (raw?.schema !== 'magpie-session-handoff/1' || typeof raw.machine !== 'string' || raw.machine.length > 255 || !Number.isFinite(raw.updatedAt)) return null;
  const numeric = obj => Object.fromEntries(Object.entries(obj || {}).filter(([k, v]) => ['active', 'reminders', 'handoffs', 'total', 'low', 'watch', 'recommended', 'urgent'].includes(k) && Number.isFinite(v) && v >= 0));
  return { schema: raw.schema, machine: raw.machine, updatedAt: raw.updatedAt, stats: numeric(raw.stats), distribution: numeric(raw.distribution),
    highest: (Array.isArray(raw.highest) ? raw.highest : []).slice(0, 3).map(s => ({ agent: String(s.agent || '').slice(0, 80), model: String(s.model || '').slice(0, 150),
      level: ['low', 'watch', 'recommended', 'urgent'].includes(s.level) ? s.level : 'low', steps: Number(s.steps) || 0, turns: Number(s.turns) || 0,
      ratio: Math.max(0, Number(s.ratio) || 0), pressure: Math.max(0, Math.min(100, Number(s.pressure) || 0)), updatedAt: Number(s.updatedAt) || 0 })) };
}

export function summaryView(options) {
  const cache = readJSON(join(paths(options).root, 'summaries-cache.json'), { machines: [] });
  const local = { ...machineSummary(options), local: true };
  return { machines: [local, ...(cache.machines || []).map(safeSummary).filter(Boolean).filter(s => s.machine !== local.machine).map(s => ({ ...s, local: false }))],
    lastSyncAt: cache.at || null, configured: Boolean(options.summary?.endpoint && options.summary?.bucket && options.summary?.accessKey && options.summary?.secretKey) };
}

export async function syncSummaries(options, fetcher = fetch) {
  const c = options.summary || {};
  const request = async (method, key = '', payload = '', query = {}) => {
    const signed = signRequest(c, method, key, payload, query);
    const response = await fetcher(signed.url, { method, headers: signed.headers, ...(method === 'PUT' ? { body: payload } : {}),
      redirect: 'error', signal: AbortSignal.timeout(12000) });
    if (!response.ok) throw new Error(`汇总传输失败（HTTP ${response.status}），请检查配置后重试`);
    const text = await response.text();
    if (text.length > 2 * 1024 * 1024) throw new Error('摘要响应过大');
    return text;
  };
  const local = machineSummary(options), key = `summaries/${hash(local.machine).slice(0, 24)}.json`;
  await request('PUT', key, JSON.stringify(local));
  const machines = [];
  let next = '', pages = 0;
  do {
    const xml = await request('GET', '', '', { 'list-type': '2', prefix: 'summaries/', 'max-keys': '100', ...(next ? { 'continuation-token': next } : {}) });
    const decode = s => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'");
    const keys = [...xml.matchAll(/<Key>([^<]*)<\/Key>/g)].map(m => decode(m[1])).filter(k => /^summaries\/[^/]+\.json$/.test(k) && k !== key).slice(0, 100);
    for (const remoteKey of keys) {
      try { const value = safeSummary(JSON.parse(await request('GET', remoteKey))); if (value) machines.push(value); } catch { /* 单台机器的坏摘要不阻断其他机器。 */ }
    }
    next = /<NextContinuationToken>([^<]*)<\/NextContinuationToken>/.exec(xml)?.[1] || '';
    if (next) next = decode(next);
  } while (next && ++pages < 10);
  atomicJSON(join(paths(options).root, 'summaries-cache.json'), { at: Date.now(), machines });
  return summaryView(options);
}
