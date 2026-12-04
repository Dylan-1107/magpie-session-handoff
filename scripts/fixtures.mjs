import { mkdirSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { atomicJSON } from '../lib/storage.mjs';
import { DEFAULTS } from '../pressure.mjs';

export const runtime = fileURLToPath(new URL('../verification/runtime/', import.meta.url));

// 夹具不接触真实会话；所有目录与数据在本项目的验收目录里。
export function makeFixture(label = 'service') {
  mkdirSync(runtime, { recursive: true });
  const dir = mkdtempSync(join(runtime, label + '-'));
  const cwd = join(dir, 'workspace'), docs = join(cwd, '.magpie', 'handoffs');
  mkdirSync(docs, { recursive: true });
  for (let i = 1; i <= 75; i++) writeFileSync(join(docs, `handoff-${String(i).padStart(3, '0')}.md`), `# 验收文档 ${i}\n\n## 目标\n验证本机交接文档完整阅读。\n\n## 已完成\n五个视图与曲线。\n\n## 剩余\n等待验收。\n\n## 关键上下文\n本内容为离线夹具，无真实账号资料。\n\n## 已定的决策\n沿用 Magpie 官方主题与服务合同。\n\n## 下一步\n继续从这个工作目录接续。\n全文结束标记-${i}\n`);
  const now = Date.now(), agents = ['codex', 'claude-code', 'dsh', 'orca'];
  const rows = Array.from({ length: 135 }, (_, i) => ({
    key: `fixture-${i}`, base: `s:fixture-${i}`, title: `验收会话 ${String(i + 1).padStart(3, '0')} · ${['整理交接记录', '检查页面布局', '验证压力变化', '接续工作目录'][i % 4]}`,
    agent: agents[i % agents.length], cwd, model: 'demo-model', modelId: 'demo-provider/demo-model',
    steps: 10 + i % 90, turns: 1 + i % 55, lastInputTokens: (i % 100) * 10000,
    createdAt: now - 7200e3, updatedAt: now - i * 30e3, status: 'active',
    samples: Array.from({ length: 24 }, (_, n) => ({ at: now - (24 - n) * 60e3, steps: Math.round((10 + i % 90) * (n + 1) / 24), turns: Math.round((1 + i % 55) * (n + 1) / 24), ratio: (i % 100) / 100 * (n + 1) / 24 })),
  }));
  atomicJSON(join(dir, 'state.json'), rows);
  const events = Array.from({ length: 95 }, (_, i) => ({ type: 'injection', key: 'fixture-89', at: now - i * 60e3, steps: i + 1, turns: Math.ceil((i + 1) / 2), level: i >= 80 ? 'urgent' : i >= 60 ? 'recommended' : 'watch' }));
  writeFileSync(join(dir, 'events.jsonl'), events.map(e => JSON.stringify(e)).join('\n') + '\n');
  atomicJSON(join(dir, 'summaries-cache.json'), { at: now, machines: [
    { schema: 'magpie-session-handoff/1', machine: 'DEMO-REMOTE-A', updatedAt: now - 120e3, stats: { active: 7, reminders: 12, handoffs: 2 }, distribution: { low: 4, watch: 2, recommended: 1, urgent: 0 }, highest: [{ agent: 'claude-code', model: 'demo-model', steps: 81, turns: 27, ratio: .58, level: 'recommended' }] },
    { schema: 'magpie-session-handoff/1', machine: 'DEMO-REMOTE-B', updatedAt: now - 900e3, stats: { active: 3, reminders: 5, handoffs: 1 }, distribution: { low: 2, watch: 1, recommended: 0, urgent: 0 }, highest: [{ agent: 'codex', model: 'demo-model', steps: 65, turns: 14, ratio: .41, level: 'watch' }] },
  ] });
  const options = { ...DEFAULTS, port: 0, statePath: join(dir, 'state.json'), models: ['demo-provider/*'], modelWindows: { 'demo-provider/demo-model': 1000000 }, summary: { ...DEFAULTS.summary } };
  const catalog = async () => ({ updatedAt: Date.now(), providers: ['demo-provider'], models: Array.from({ length: 65 }, (_, i) => ({ id: `demo-provider/${i ? 'model-' + i : 'demo-model'}`, provider: 'demo-provider', scope: 'demo-provider', name: i ? `示例模型 ${i}` : '示例模型', contextWindow: 1000000 })) });
  return { dir, cwd, docs, rows, options, catalog };
}
