import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { readJSON } from '../lib/storage.mjs';
import { onRequest, onResponse } from '../session-handoff.hooks.mjs';
import { assess, resolveOptions } from '../pressure.mjs';

const optionsFile = process.argv[2], target = Number(process.argv[3] || 59);
if (!optionsFile) throw new Error('需要验收配置文件');
const options = JSON.parse(readFileSync(optionsFile, 'utf8'));
const allowedRoot = fileURLToPath(new URL('../verification/runtime/', import.meta.url));
if (!options.statePath.startsWith(allowedRoot)) throw new Error('测试会话仅允许写入本项目 verification/runtime');
const run = process.argv[4] || '';
if (run && !/^[a-z0-9-]{1,50}$/.test(run)) throw new Error('验收运行标识无效');
const title = '真实钩子验收会话：跨过第60次请求' + (run ? ` [${run}]` : '');
const session = 'ui-watch-verification' + (run ? '-' + run : '');
const key = `s:${session}#` + createHash('sha1').update(title).digest('hex').slice(0, 12);
let current = readJSON(options.statePath, []).find(s => s.key === key)?.steps || 0;
let injected = 0;
while (current < target) {
  const ctx = { protocol: 'chat', agent: 'codex', model: 'demo-provider/demo-model', session, cwd: join(options.statePath, '..', 'workspace'), options, state: {} };
  const body = { model: ctx.model, tools: [{ type: 'function', function: { name: 'verification' } }], messages: [{ role: 'user', content: title }, ...(current ? [{ role: 'assistant', content: '', tool_calls: [{ id: 'verification' }] }, { role: 'tool', tool_call_id: 'verification', content: '继续验收' }] : [])] };
  const output = await onRequest(body, ctx);
  if (output) injected++;
  await onResponse({ choices: [{ message: { content: '离线验收' }, finish_reason: 'tool_calls' }], usage: { prompt_tokens: 100000 } }, ctx);
  current++;
}
const row = readJSON(options.statePath, []).find(s => s.key === key);
const result = { at: new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' }) + ' +08:00', steps: row.steps, turns: row.turns, level: assess(row, resolveOptions(options)).level, injectionsInRun: injected, mode: '直接执行项目真实钩子，不发模型请求' };
writeFileSync(join(allowedRoot, `watch-${target}.json`), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result));
