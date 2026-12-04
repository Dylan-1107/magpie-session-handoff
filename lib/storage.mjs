import { readFileSync, writeFileSync, mkdirSync, renameSync, readdirSync, statSync, realpathSync } from 'node:fs';
import { dirname, join, resolve, relative, isAbsolute, basename } from 'node:path';
import { homedir, hostname } from 'node:os';
import { createHash, randomUUID } from 'node:crypto';
import { assess, resolveOptions, rank } from '../pressure.mjs';

export function paths(options = {}) {
  const root = options.dataDir || process.env.MAGPIE_HANDOFF_DATA_DIR || join(homedir(), '.config', 'magpie', 'plugin-work', 'session-handoff');
  const state = options.statePath || join(root, 'state.json');
  return { root: dirname(state), state, events: join(dirname(state), 'events.jsonl'), commands: join(dirname(state), 'commands.json') };
}

export function readJSON(file, fallback) {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return fallback; }
}

export function atomicJSON(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.${randomUUID()}.tmp`;
  writeFileSync(temp, JSON.stringify(value), { mode: 0o600 });
  renameSync(temp, file);
}

export function readEvents(options = {}, key) {
  try {
    return readFileSync(paths(options).events, 'utf8').split('\n').filter(Boolean).flatMap(line => {
      try { const row = JSON.parse(line); return !key || row.key === key ? [row] : []; } catch { return []; }
    });
  } catch { return []; }
}

export function sessions(options = {}) {
  const o = resolveOptions(options);
  o.modelWindows = { ...o.modelWindows, ...readJSON(join(paths(o).root, 'model-windows.json'), {}) };
  const rows = readJSON(paths(o).state, []);
  const commands = readJSON(paths(o).commands, {});
  return (Array.isArray(rows) ? rows : []).filter(s => s && typeof s.key === 'string').map(s => {
    const pressure = assess(s, o);
    return { ...s, title: s.title || '未命名会话', agent: s.agent || '未知客户端', ...pressure,
      status: commands[s.key]?.status || s.status || 'active',
      forcePending: Boolean(commands[s.key]?.force && commands[s.key].force !== s.forceConsumed),
      // 排序保留超出紧急阈值的实际压力；视觉进度条在页面内单独裁切。
      pressure: Math.max(s.steps / (o.stepsUrgent || 1), s.turns / (o.turnsUrgent || 1), pressure.ratio / (o.contextUrgent || 1)) * 100 };
  }).sort((a, b) => rank(b.level) - rank(a.level) || b.pressure - a.pressure || b.updatedAt - a.updatedAt || a.key.localeCompare(b.key));
}

export function command(options, key, action) {
  if (!['force', 'mute', 'handled', 'resume'].includes(action)) throw new Error('不支持的操作');
  if (!sessions(options).some(s => s.key === key)) throw new Error('会话不存在');
  const file = paths(options).commands;
  const all = readJSON(file, {});
  all[key] = { status: action === 'mute' ? 'muted' : action === 'handled' ? 'handled' : 'active',
    force: action === 'force' ? randomUUID() : '', at: Date.now() };
  atomicJSON(file, all);
  return all[key];
}

export function documentIndex(options = {}) {
  const o = resolveOptions(options);
  const roots = new Set(sessions(o).map(s => s.cwd).filter(Boolean).map(cwd => resolve(cwd, o.handoffDir)));
  if (options.documentRoots) for (const root of options.documentRoots) roots.add(resolve(root));
  const out = [];
  const seen = new Set();
  for (const root of roots) {
    let canonical;
    try { canonical = realpathSync(root); } catch { continue; }
    const walk = (folder, depth = 0) => {
      if (depth > 4 || out.length >= 2000) return;
      let entries;
      try { entries = readdirSync(folder, { withFileTypes: true }); } catch { return; }
      for (const entry of entries) {
        if (entry.isSymbolicLink()) continue;
        const file = join(folder, entry.name);
        if (entry.isDirectory()) { walk(file, depth + 1); continue; }
        if (!entry.isFile() || !/\.(md|txt|markdown)$/i.test(entry.name)) continue;
        try {
          const real = realpathSync(file), rel = relative(canonical, real);
          if (isAbsolute(rel) || rel === '..' || rel.startsWith(`..${process.platform === 'win32' ? '\\' : '/'}`) || seen.has(real)) continue;
          const st = statSync(real);
          seen.add(real);
          out.push({ id: createHash('sha256').update(real).digest('hex').slice(0, 24), name: basename(real), file: real, root: canonical,
            size: st.size, updatedAt: st.mtimeMs });
        } catch { /* 文档读不到不影响其他文档。 */ }
      }
    };
    walk(canonical);
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt);
}

export function readDocument(options, id) {
  const doc = documentIndex(options).find(d => d.id === id);
  if (!doc) throw new Error('文档不存在');
  if (doc.size > 4 * 1024 * 1024) throw new Error('文档超过 4 MB，请在本机打开');
  return { ...doc, content: readFileSync(doc.file, 'utf8') };
}

export function snapshot(options = {}, now = Date.now()) {
  const rows = sessions(options), events = readEvents(options), docs = documentIndex(options);
  const day = new Date(now); day.setHours(0, 0, 0, 0);
  const active = rows.filter(s => s.status === 'active' && now - s.updatedAt < 24 * 3600e3);
  const distribution = Object.fromEntries(['low', 'watch', 'recommended', 'urgent'].map(l => [l, active.filter(s => s.level === l).length]));
  const agents = Object.entries(active.reduce((a, s) => { a[s.agent] = (a[s.agent] || 0) + 1; return a; }, {})).map(([name, count]) => ({ name, count }));
  return { machine: hostname(), updatedAt: now, enabled: resolveOptions(options).enabled,
    stats: { active: active.length, reminders: events.filter(e => e.type === 'injection' && e.at >= day.getTime()).length,
      handoffs: docs.filter(d => d.updatedAt >= day.getTime()).length, total: rows.length },
    distribution, agents, highest: rows.filter(s => s.status === 'active').slice(0, 5), latestDocument: docs[0] || null };
}

export function pageOf(items, cursor = '', limit = 30) {
  const start = Math.max(0, Math.min(items.length, Math.floor(Number(cursor)) || 0));
  const count = Math.max(1, Math.min(100, Math.floor(Number(limit)) || 30));
  return { items: items.slice(start, start + count), total: items.length,
    nextCursor: start + count < items.length ? String(start + count) : null };
}
