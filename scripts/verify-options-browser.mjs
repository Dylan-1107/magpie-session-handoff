import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// 仅操作 3498 独立验收宿主，密码使用明确的离线示例值。
const page = process.argv[2];
if (!page) throw new Error('需要独立验收宿主页面 ID');
const orca = process.env.ORCA_CLI_COMMAND || 'orca';
const evidence = { at: new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' }) + ' +08:00', checks: [] };
function command(name, args = [], input) {
  let raw;
  try { raw = execFileSync(orca, [name, ...args, '--page', page, '--json'], { encoding: 'utf8', input, windowsHide: true, maxBuffer: 4 * 1024 * 1024, timeout: 35000 }); }
  catch (error) {
    try { raw = String(error.stdout); JSON.parse(raw); }
    catch { throw new Error(`${name}: 浏览器命令未返回结果`); }
  }
  const response = JSON.parse(raw);
  if (!response.ok) throw new Error(`${name}: ${response.error?.code}`);
  return response.result;
}
function evaluate(expression) {
  const value = command('eval', ['--expression', expression]).result;
  try { return JSON.parse(value); } catch { return value; }
}
const snapshot = (interactive = true) => command('snapshot', interactive ? ['--interactive'] : []).snapshot;
function ref(kind, label) {
  const line = snapshot().split('\n').find(line => line.includes(`- ${kind} "${label}"`));
  const result = /ref=(e\d+)/.exec(line || '')?.[1];
  if (!result) throw new Error(`找不到 ${kind} / ${label}`);
  return '@' + result;
}
const click = (kind, label) => command('click', ['--element', ref(kind, label)]);
const fill = (label, value, secret = false) => command('fill', ['--element', ref('textbox', label), ...(secret ? ['--value-stdin'] : ['--value', value])], secret ? value : undefined);
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn, predicate, label) {
  for (let i = 0; i < 30; i++) { const value = await fn(); if (predicate(value)) return value; await delay(300); }
  throw new Error('等待超时：' + label);
}
function pass(label) { evidence.checks.push(label); console.log('通过：' + label); }
function capture(name) {
  const result = command('screenshot');
  copyFileSync(result.path || result.screenshotPath, join('verification', name + '.png'));
}
async function choose(label, value) {
  click('button', label);
  await until(() => snapshot(), text => text.includes(`option "${value}"`), label + ' 菜单');
  click('option', value);
}
function toggleProvider() { click('checkbox', '监测 demo-provider 的全部模型'); }
function expandProvider() {
  command('focus', ['--element', ref('checkbox', '监测 demo-provider 的全部模型')]);
  command('keypress', ['--key', 'Shift+Tab']); command('keypress', ['--key', 'Enter']);
}
const readOptions = async () => (await fetch('http://127.0.0.1:3498/options')).json();
async function saveAndReconnect() {
  const before = evaluate('window.previewEvidence.gets');
  click('button', '保存设置');
  await until(() => evaluate('window.previewEvidence.gets'), count => count > before, '保存后重新握手');
  await until(() => snapshot(), text => text.includes('heading "监测设置"'), '保存后恢复设置视图');
  assert.ok(snapshot().split('\n').some(line => line.includes('button "保存设置" [disabled')));
}
try {
  assert.equal(evaluate('location.origin'), 'http://127.0.0.1:3498');
  // 上次手动检查可能停留在已导航失效的 iframe；统一回到主文档读取嵌套快照。
  command('exec', ['--command', 'frame main']);
  command('reload');
  await until(() => snapshot(), text => text.includes('tab "设置"'), '独立宿主');
  click('tab', '设置');
  expandProvider();
  await until(() => snapshot(), text => text.includes('checkbox "示例模型 1,000,000 tokens"'), '展开模型');
  click('checkbox', '示例模型 1,000,000 tokens');
  const mixed = snapshot().split('\n').find(line => line.includes('监测 demo-provider 的全部模型'));
  assert.ok(mixed.includes('mixed'), '供应商应为半选');
  capture('settings-model-mixed');
  // 页面滚动命令作用于主文档；将焦点放入 iframe 的最后一项再向下滚动。
  for (const index of [29, 59]) {
    command('focus', ['--element', ref('checkbox', `示例模型 ${index} 1,000,000 tokens`)]);
    command('keypress', ['--key', 'PageDown']);
    await until(() => snapshot(), text => text.includes(`checkbox "示例模型 ${index === 29 ? 59 : 64} 1,000,000 tokens"`), '模型目录下一批');
  }
  await until(() => snapshot(), text => text.includes('checkbox "示例模型 64 1,000,000 tokens"'), '模型目录65项续拉');
  pass('65模型目录无限续拉，单选与供应商半选可用');
  toggleProvider(); toggleProvider();
  click('checkbox', '示例模型 1,000,000 tokens');
  expandProvider();
  await choose('请求数：留意', '65');
  await choose('提醒语言', 'English');
  click('switch', '开启会话监测');
  click('tab', '总览'); click('tab', '设置');
  const draft = snapshot(false);
  assert.ok(draft.includes('English') && draft.includes('65'));
  assert.ok(snapshot().includes('switch "开启会话监测" [checked=false'));
  pass('阈值、语言、总开关可点选，切视图保留草稿');
  fill('Endpoint', 'https://storage.example.invalid'); fill('桶名', 'example-offline');
  fill('Access Key', 'example-access-for-offline-check', true); fill('Secret Key', 'example-secret-for-offline-check', true);
  await saveAndReconnect();
  const saved = await readOptions();
  assert.equal(saved.stepsWatch, 65); assert.equal(saved.language, 'en'); assert.equal(saved.enabled, false);
  assert.deepEqual(saved.models, ['demo-provider/demo-model']);
  assert.equal(saved.summary.secretKey, 'example-secret-for-offline-check');
  for (const label of ['Access Key', 'Secret Key']) {
    const result = command('exec', ['--command', `get value ${ref('textbox', label)}`]);
    assert.equal(result.value ?? result.result ?? '', '');
  }
  capture('settings-saved-reconnected');
  pass('官方 bridge options.set 消息保存到夹具并重启独立服务，重新连接后值持久化且密钥不回显');
  await choose('请求数：留意', '60'); await choose('提醒语言', '中文'); click('switch', '开启会话监测');
  toggleProvider(); click('button', '清空传输配置');
  await saveAndReconnect();
  const restored = await readOptions();
  assert.equal(restored.stepsWatch, 60); assert.equal(restored.language, 'zh'); assert.equal(restored.enabled, true);
  assert.deepEqual(restored.models, ['demo-provider/*']);
  assert.ok(Object.values(restored.summary).every(value => value === ''));
  pass('清空配置并再次保存成功，独立夹具恢复生产阈值、中文和总开关');
  const bridge = evaluate('window.previewEvidence');
  assert.equal(bridge.saves, 2); assert.equal(bridge.errors, 0);
  evidence.bridge = bridge; evidence.ok = true;
} catch (error) { evidence.ok = false; evidence.error = error.message; console.error('未通过：' + error.message); process.exitCode = 1; }
finally { writeFileSync(join('verification', 'browser-options.json'), JSON.stringify(evidence, null, 2)); }
