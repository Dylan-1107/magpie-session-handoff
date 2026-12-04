import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { snapshot } from '../lib/storage.mjs';

// 仅向本项目离线夹具执行真实钩子，验证跨档与页面4秒自动刷新。
const page = process.argv[2];
if (!page) throw new Error('需要3497独立验收页面ID');
const orca = process.env.ORCA_CLI_COMMAND || 'orca';
const optionsFile = 'verification/runtime/preview-options.json';
const options = JSON.parse(readFileSync(optionsFile, 'utf8'));
const evidence = { at: new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' }) + ' +08:00', checks: [], screenshots: [] };
function command(name, ...args) {
  let raw;
  try { raw = execFileSync(orca, [name, ...args, '--page', page, '--json'], { encoding: 'utf8', windowsHide: true, timeout: 35000 }); }
  catch (error) { raw = String(error.stdout || '{}'); }
  const reply = JSON.parse(raw);
  if (!reply.ok) throw new Error(`${name}: ${reply.error?.code || '浏览器未返回结果'}`);
  return reply.result;
}
function evaluate(expression) {
  const value = command('eval', '--expression', expression).result;
  try { return JSON.parse(value); } catch { return value; }
}
async function until(expression, predicate, label) {
  for (let i = 0; i < 50; i++) {
    const value = evaluate(expression);
    if (predicate(value)) return value;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error('等待超时：' + label);
}
function capture(name) {
  const result = command('screenshot');
  copyFileSync(result.path || result.screenshotPath, `verification/${name}.png`);
  evidence.screenshots.push(name + '.png');
}
const readNumbers = 'Array.from(document.querySelectorAll("[data-number]"),e=>Number(e.textContent.replaceAll(",","")))';
const expectedNumbers = data => [data.stats.active, data.stats.reminders, data.stats.handoffs];
const hook = (target, run) => JSON.parse(execFileSync(process.execPath, ['scripts/verification-session.mjs', optionsFile, String(target), run], { encoding: 'utf8', windowsHide: true }));
try {
  assert.equal(evaluate('location.origin'), 'http://127.0.0.1:3497');
  const run = Date.now().toString(36);
  const at59 = hook(59, run);
  assert.equal(at59.steps, 59); assert.equal(at59.level, 'low'); assert.equal(at59.injectionsInRun, 0);
  const before = snapshot(options);
  command('reload'); command('click', '--element', '[data-view="overview"]');
  await until(readNumbers, value => JSON.stringify(value) === JSON.stringify(expectedNumbers(before)), '59次请求时总览对账');
  capture('overview-watch-59');
  const at61 = hook(61, run), after = snapshot(options);
  assert.equal(at61.steps, 61); assert.equal(at61.level, 'watch'); assert.equal(at61.injectionsInRun, 2);
  assert.equal(after.stats.reminders, before.stats.reminders + 2);
  assert.equal(after.distribution.low, before.distribution.low - 1);
  assert.equal(after.distribution.watch, before.distribution.watch + 1);
  // 此处不点刷新，等页面自己的定时刷新取到新增提醒与档位。
  await until(readNumbers, value => JSON.stringify(value) === JSON.stringify(expectedNumbers(after)), '61次请求时自动刷新对账');
  capture('overview-watch-61');
  command('click', '--element', '[data-view="sessions"]');
  command('fill', '--element', '#session-search', '--value', `[${run}]`);
  await until('document.querySelectorAll(".session-row").length', n => n === 1, '专用会话搜索');
  const row = evaluate('({steps:Number(document.querySelectorAll(".session-row .metric")[1].textContent),level:document.querySelector(".session-row .badge").textContent.trim()})');
  assert.equal(row.steps, 61); assert.equal(row.level, '留意');
  capture('session-watch-61');
  evidence.before = { stats: before.stats, distribution: before.distribution, hook: at59 };
  evidence.after = { stats: after.stats, distribution: after.distribution, hook: at61 };
  evidence.checks.push('真实钩子59→61：正常升至留意、注入2次、总览4秒自动刷新与state对账、会话列表61次留意状态');
  evidence.ok = true;
  console.log('通过：真实钩子59→61跨档，独立总览与会话页面数据对账一致。');
} catch (error) { evidence.ok = false; evidence.error = error.message; console.error(error.message); process.exitCode = 1; }
finally { writeFileSync('verification/browser-watch.json', JSON.stringify(evidence, null, 2)); }
