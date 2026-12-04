import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

// 复用同一套真实浏览器动作验收，拒绝访问共享 Magpie。
// 用法：node scripts/verify-browser.mjs <Orca page ID> matrix|flows
const page = process.argv[2], mode = process.argv[3] || 'matrix';
if (!page || !['matrix', 'flows'].includes(mode)) throw new Error('需要独立预览页面 ID 与 matrix / flows');
const root = fileURLToPath(new URL('../', import.meta.url));
const output = join(root, 'verification'); mkdirSync(output, { recursive: true });
const orca = process.env.ORCA_CLI_COMMAND || 'orca';
const evidence = { at: new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' }) + ' +08:00', mode, checks: [], screenshots: [] };
function command(name, ...args) {
  let raw;
  try { raw = execFileSync(orca, [name, ...args, '--page', page, '--json'], { encoding: 'utf8', windowsHide: true, maxBuffer: 4 * 1024 * 1024, timeout: 35000 }); }
  catch (error) { raw = String(error.stdout || '{}'); }
  const response = JSON.parse(raw);
  if (!response.ok) throw new Error(`${name}: ${response.error?.code || '浏览器命令失败'}`);
  return response.result;
}
function evaluate(expression) {
  const value = command('eval', '--expression', expression).result;
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch { return value; }
}
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(expression, predicate, label) {
  for (let i = 0; i < 40; i++) { const value = evaluate(expression); if (predicate(value)) return value; await delay(250); }
  throw new Error('等待超时：' + label);
}
function pass(label, data = {}) { evidence.checks.push({ label, ...data }); console.log('通过：' + label); }
function capture(name, full = false) {
  const result = command(full ? 'full-screenshot' : 'screenshot');
  copyFileSync(result.path || result.screenshotPath, join(output, name + '.png'));
  evidence.screenshots.push(name + '.png');
}
let emulated = false;
function click(selector) {
  // Orca 在尺寸模拟下的原生点击坐标有偏差；布局检查直接触发同一 DOM 控件。
  // 实际鼠标操作的功能验收在未模拟的原生尺寸单独执行。
  if (emulated) evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  else command('click', '--element', selector);
}
async function view(name) {
  click(`[data-view="${name}"]`); evaluate('window.scrollTo(0,0)');
  await until('location.hash', value => value === '#' + name, name + ' 路由');
  await until('!!document.querySelector("#content>*:not(.skeleton)")', Boolean, name);
  await delay(400);
}
const apiTotal = path => evaluate(`fetch('api/'+${JSON.stringify(path)},{headers:{Authorization:'Bearer '+window.__HANDOFF__.token}}).then(r=>r.json()).then(r=>r.total)`);
async function loadAll(container, expected, scrollExpression) {
  for (let i = 0; i < 10; i++) {
    const count = evaluate(`Number(document.querySelector('${container}')?.dataset.loaded || 0)`);
    if (count === expected) return count;
    evaluate(scrollExpression || `document.querySelector('${container}').nextElementSibling.scrollIntoView({block:'center',behavior:'instant'})`);
    await until(`Number(document.querySelector('${container}')?.dataset.loaded || 0)`, value => value > count, container + ' 下一批');
  }
  throw new Error(`${container} 未续拉至 ${expected}`);
}
try {
  assert.equal(evaluate('location.origin'), 'http://127.0.0.1:3497');
  if (mode === 'matrix') {
    command('reload');
    for (const theme of ['light', 'dark']) {
      if (evaluate('document.documentElement.dataset.theme') !== theme) click('#theme-toggle');
      assert.equal(evaluate('document.documentElement.dataset.theme'), theme);
      for (const name of ['overview', 'sessions', 'summaries', 'documents', 'settings']) {
        await view(name);
        assert.equal(evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), true, `${name} 横向溢出`);
        assert.equal(evaluate('document.getElementById("error").hidden'), true, `${name} 错误提示`);
        capture(`${name}-${theme}`);
        if (name === 'settings') { evaluate('window.scrollTo(0,document.body.scrollHeight)'); capture(`settings-${theme}-bottom`); }
        pass(`${theme} / ${name} 已渲染且无横向溢出`);
      }
    }
    for (const width of [700, 390]) {
      command('viewport', '--width', String(width), '--height', '844');
      emulated = true;
      for (const name of ['overview', 'sessions', 'summaries', 'documents', 'settings']) {
        await view(name);
        const overflow = evaluate('document.documentElement.scrollWidth-innerWidth');
        assert.ok(overflow <= 1, `${width}/${name} 溢出 ${overflow}`);
        capture(`${name}-narrow-${width}`);
        pass(`${width}px / ${name} 无横向溢出`);
      }
    }
    command('reload');
  } else {
    command('reload');
    await view('sessions');
    const totalSessions = apiTotal('sessions');
    await loadAll('#session-rows', totalSessions);
    const before = evaluate('Array.from(document.querySelectorAll(".session-row"),e=>e.dataset.key)');
    assert.equal(new Set(before).size, totalSessions);
    assert.equal(before[0], 'fixture-99', '实际最高压力会话必须排在首行');
    click('#refresh');
    await until('document.querySelectorAll(".session-row").length', n => n === totalSessions, '超过100条后刷新');
    assert.deepEqual(evaluate('Array.from(document.querySelectorAll(".session-row"),e=>e.dataset.key)'), before);
    capture(`sessions-loaded-${totalSessions}`); pass(`浏览器无限续拉${totalSessions}会话，刷新后无重复遗漏`);
    command('fill', '--element', '#session-search', '--value', '验收会话 090');
    await until('document.querySelectorAll(".session-row").length', n => n === 1, '搜索');
    click('[data-session="fixture-89"]');
    await until('document.querySelector("#detail").open', Boolean, '详情');
    assert.equal(evaluate('document.querySelectorAll(".chart-line").length'), 3);
    assert.equal(evaluate('document.querySelector(".chart-line").getAttribute("points").split(" ").length'), 24);
    assert.equal(evaluate('getComputedStyle(document.querySelector(".detail-stats .level-urgent")).color === getComputedStyle(document.querySelector(".session-row .level-urgent")).color'), true, '详情徽标与列表压力色一致');
    capture('session-detail-chart');
    const totalEvents = apiTotal('events?key=fixture-89');
    await loadAll('#events', totalEvents);
    await loadAll('#detail-documents', 75);
    pass(`详情三条真实曲线24采样，续拉${totalEvents}条记录和75文档`);
    click('#detail-documents [data-document]');
    await until('document.querySelector(".document-text")?.textContent.includes("全文结束标记-")', Boolean, '文档全文');
    capture('document-fulltext');
    assert.equal(evaluate('!!document.querySelector("#back-session")'), true);
    click('#back-session');
    await until('!!document.querySelector(".pressure-chart")', Boolean, '返回会话详情');
    click('#close-detail'); pass('文档全文末尾可读，返回会话详情可用');
    for (const [action, status] of [['force', '待提醒'], ['mute', '已忽略'], ['resume', '监测中'], ['handled', '已接手'], ['resume', '监测中']]) {
      click(`[data-command="${action}"]`);
      await until('document.querySelector(".session-row .status")?.textContent', value => value === status, action);
    }
    pass('真实点击立即提醒、忽略、已接手及恢复监测，状态逐项生效');
    command('fill', '--element', '#session-search', '--value', '不应存在的会话');
    await until('document.querySelector(".empty b")?.textContent', value => value === '没有符合条件的会话', '空搜索');
    capture('sessions-empty');
    await view('documents'); await loadAll('#documents', 75);
    assert.equal(evaluate('new Set(Array.from(document.querySelectorAll("#documents [data-document]"),e=>e.dataset.document)).size'), 75);
    capture('documents-loaded-75'); pass('浏览器75文档无限续拉无重复');
    await view('summaries');
    await until('document.querySelectorAll("#machines .card").length', n => n === 3, '三机器汇总');
    assert.equal(evaluate('document.querySelector("#machines .badge").textContent'), '本机');
    assert.equal(evaluate('document.querySelectorAll("#machines button").length'), 0);
    pass('三机器汇总本机置顶，远程卡片无写操作');
  }
  evidence.ok = true;
} catch (error) {
  evidence.ok = false; evidence.error = error.message; console.error('未通过：' + error.message); process.exitCode = 1;
} finally {
  writeFileSync(join(output, `browser-${mode}.json`), JSON.stringify(evidence, null, 2));
}
