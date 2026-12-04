import { createServer } from 'node:http';
import { readFileSync, appendFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { paths, sessions, snapshot, pageOf, readEvents, documentIndex, readDocument, command, atomicJSON } from './storage.mjs';
import { resolveOptions } from '../pressure.mjs';
import { loadCatalog } from './catalog.mjs';
import { summaryView, syncSummaries } from './summaries.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const equals = (a, b) => {
  const first = Buffer.from(a), second = Buffer.from(b);
  return first.length === second.length && timingSafeEqual(first, second);
};
const publicOptions = options => {
  const o = resolveOptions(options);
  return { ...o, summary: { endpoint: '', bucket: '', accessKey: '', secretKey: '',
    configured: Boolean(o.summary.endpoint && o.summary.bucket && o.summary.accessKey && o.summary.secretKey) } };
};

export async function startService(raw = {}, dependencies = {}) {
  const options = resolveOptions(raw);
  const port = Number(process.env.MAGPIE_HANDOFF_PORT ?? options.port);
  const token = randomBytes(32).toString('hex');
  const catalogLoader = dependencies.catalog || loadCatalog;
  let cachedCatalog = null, syncing = false;
  const catalog = async () => {
    if (!cachedCatalog || Date.now() - cachedCatalog.updatedAt > 300e3) {
      cachedCatalog = await catalogLoader();
      const windows = Object.fromEntries(cachedCatalog.models.filter(m => m.contextWindow > 0).map(m => [m.id, m.contextWindow]));
      atomicJSON(join(paths(options).root, 'model-windows.json'), windows);
    }
    return cachedCatalog;
  };
  const sync = async () => {
    if (syncing) throw new Error('汇总正在同步，请稍后再试');
    syncing = true;
    try { return await syncSummaries(options, dependencies.fetcher); } finally { syncing = false; }
  };
  const server = createServer(async (req, res) => {
    const localPort = server.address()?.port;
    const origin = req.headers.origin;
    const localOrigins = [`http://127.0.0.1:${localPort}`, `http://localhost:${localPort}`];
    const json = (data, status = 200) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store',
        'access-control-allow-origin': origin || localOrigins[0], vary: 'Origin', 'x-content-type-options': 'nosniff' });
      res.end(JSON.stringify(data));
    };
    if (![ `127.0.0.1:${localPort}`, `localhost:${localPort}` ].includes(req.headers.host) || (origin && origin !== 'null' && !localOrigins.includes(origin))) {
      res.writeHead(403); res.end('Forbidden'); return;
    }
    const url = new URL(req.url, localOrigins[0]);
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { 'access-control-allow-origin': origin || localOrigins[0], 'access-control-allow-headers': 'Authorization, Content-Type',
        'access-control-allow-methods': 'GET, POST, OPTIONS', vary: 'Origin' }); res.end(); return;
    }
    if (url.pathname === '/health') return json({ app: 'magpie-session-handoff', version: '0.3.0' });
    if (url.pathname.startsWith('/api/')) {
      if (!equals(String(req.headers.authorization || ''), `Bearer ${token}`)) return json({ error: '请刷新页面以重新连接' }, 401);
      try {
        if (req.method === 'GET') {
          if (url.pathname === '/api/overview') return json(snapshot(options));
          if (url.pathname === '/api/models') return json(await catalog());
          if (url.pathname === '/api/options') return json(publicOptions(options));
          if (url.pathname === '/api/summaries') return json(summaryView(options));
          if (url.pathname === '/api/sessions') {
            const query = (url.searchParams.get('q') || '').toLowerCase(), level = url.searchParams.get('level');
            const rows = sessions(options).filter(s => (!level || s.level === level) && (!query || [s.title, s.agent, s.model, s.cwd].join(' ').toLowerCase().includes(query)));
            return json(pageOf(rows.map(({ samples, ...s }) => s), url.searchParams.get('cursor'), url.searchParams.get('limit')));
          }
          if (url.pathname === '/api/session') {
            const key = url.searchParams.get('key'), session = sessions(options).find(s => s.key === key);
            if (!session) return json({ error: '会话不存在' }, 404);
            return json({ session, samples: session.samples || [], eventCount: readEvents(options, key).filter(e => e.type === 'injection').length });
          }
          if (url.pathname === '/api/events') return json(pageOf(readEvents(options, url.searchParams.get('key')).reverse(), url.searchParams.get('cursor'), url.searchParams.get('limit')));
          if (url.pathname === '/api/documents') {
            let docs = documentIndex(options);
            const sessionKey = url.searchParams.get('session');
            if (sessionKey) {
              const session = sessions(options).find(s => s.key === sessionKey);
              docs = session?.cwd ? docs.filter(d => d.root.toLowerCase() === join(session.cwd, options.handoffDir).toLowerCase()) : [];
            }
            return json(pageOf(docs, url.searchParams.get('cursor'), url.searchParams.get('limit')));
          }
          if (url.pathname === '/api/document') return json(readDocument(options, url.searchParams.get('id')));
        }
        if (req.method === 'POST') {
          let text = '';
          for await (const chunk of req) { text += chunk; if (text.length > 65536) return json({ error: '请求过大' }, 413); }
          const body = JSON.parse(text || '{}');
          if (url.pathname === '/api/command') {
            const result = command(options, String(body.key), String(body.action));
            appendFileSync(paths(options).events, JSON.stringify({ at: Date.now(), type: 'command', key: body.key, action: body.action }) + '\n', { mode: 0o600 });
            return json({ ok: true, ...result });
          }
          if (url.pathname === '/api/summaries/sync') return json(await sync());
          // 独立模式不创建第二套设置。保存统一经宿主官方 options。
          if (url.pathname === '/api/options') return json({ error: '请在 Magpie 中通过官方插件设置保存' }, 405);
        }
        return json({ error: '接口不存在' }, 404);
      } catch (error) {
        // 网络错误只回可控说明，绝不把请求地址、签名、响应原文送进页面。
        const safe = /^(会话|文档|摘要|只允许|不支持|请先|汇总|暂时无法|R2 endpoint)/.test(error.message) ? error.message : '操作未完成，请稍后重试';
        return json({ error: safe }, 400);
      }
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end(); return; }
    const assets = { '/': ['app.html', 'text/html; charset=utf-8'], '/index.html': ['app.html', 'text/html; charset=utf-8'],
      '/app.js': ['app.js', 'text/javascript'], '/start.js': ['start.js', 'text/javascript'], '/style.css': ['style.css', 'text/css'], '/bridge.js': ['bridge.js', 'text/javascript'], '/icon.svg': ['icon.svg', 'image/svg+xml'] };
    const asset = assets[url.pathname];
    if (!asset) { res.writeHead(404); res.end(); return; }
    try {
      let content = readFileSync(join(here, '..', 'page', asset[0]), 'utf8');
      const nonce = randomBytes(16).toString('base64');
      if (asset[0] === 'app.html') content = content.replace('</head>', `<script nonce="${nonce}">window.__HANDOFF__=${JSON.stringify({ token })}</script></head>`);
      const uiOrigin = url.searchParams.get('uiOrigin');
      let proxyOrigin = '';
      if (uiOrigin) {
        const value = new URL(uiOrigin);
        if (!['http:', 'https:'].includes(value.protocol) || value.origin !== uiOrigin || /[\s*;]/.test(uiOrigin)) throw new Error('origin');
        proxyOrigin = value.origin;
      }
      const sources = [...localOrigins, proxyOrigin].filter(Boolean).join(' ');
      res.writeHead(200, { 'content-type': asset[1], 'access-control-allow-origin': '*', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff',
        'content-security-policy': `default-src 'self' ${sources}; script-src 'self' ${sources} 'nonce-${nonce}'; style-src 'self' ${sources} 'unsafe-inline'; connect-src 'self' ${sources}; img-src 'self' ${sources} data:; object-src 'none'; base-uri 'none'; form-action 'none'` });
      res.end(req.method === 'HEAD' ? '' : content);
    } catch { res.writeHead(400); res.end('Unable to load page'); }
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  const timer = setInterval(() => { if (options.summary.endpoint && options.summary.secretKey) sync().catch(() => {}); }, 60e3);
  timer.unref();
  catalog().catch(() => {});
  return { port: server.address().port, token, close: () => new Promise(resolve => { clearInterval(timer); server.close(resolve); server.closeAllConnections(); }) };
}
