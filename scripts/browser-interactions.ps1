param([Parameter(Mandatory)][string]$Page)
$ErrorActionPreference = 'Stop'
$projectDir = Split-Path -Parent $PSScriptRoot
$orca = $env:ORCA_CLI_COMMAND
if (-not $orca) { throw '当前会话未提供 Orca CLI' }
function Invoke-Browser([string]$Expression) {
  $reply = & $orca eval --page $Page --expression $Expression --json | ConvertFrom-Json
  if (-not $reply.ok) { throw ($reply.error | ConvertTo-Json -Compress) }
  return $reply.result.result
}
$expression = @'
(async () => {
  const checks = [];
  const wait = async (fn) => {
    const deadline = Date.now() + 10000;
    while (!fn()) { if (Date.now() > deadline) throw new Error('等待界面超时'); await new Promise(r => setTimeout(r, 80)); }
  };
  const click = (selector) => { const el = document.querySelector(selector); if (!el || el.disabled) throw new Error('按钮不可用: ' + selector); el.click(); };
  const record = (name, ok) => { if (!ok) throw new Error(name); checks.push({name, passed:true}); };
  click('[data-view=sessions]');
  await wait(() => document.querySelector('[data-key]'));
  const key = document.querySelector('[data-key]').dataset.key;
  const request = async path => (await fetch('api/' + path, {headers:{Authorization:'Bearer ' + window.__HANDOFF__.token}})).json();
  const status = async () => (await request('sessions')).sessions.find(s => s.key === key).status;
  if (document.querySelector('[data-command=unmute]')) { click('[data-command=unmute]'); await wait(() => document.querySelector('[data-command=mute]')); }
  click('[data-command=mute]');
  await wait(() => document.querySelector('[data-command=unmute]'));
  record('忽略按钮写入命令并更新状态', await status() === 'muted');
  click('[data-command=unmute]'); await wait(() => document.querySelector('[data-command=mute]'));
  record('恢复按钮立即恢复监测', await status() === 'active');
  click('[data-command=force]');
  await wait(() => document.querySelector('#toast').textContent.includes('下次计数请求') && !document.querySelector('[data-command=force]')?.disabled);
  record('立即提醒按钮可用', true);
  click('[data-command=handled]'); await wait(() => document.querySelector('[data-command=unmute]') && !document.querySelector('[data-command=unmute]').disabled);
  record('标记接手更新且阻止重复操作', await status() === 'handled');
  click('[data-command=unmute]'); await wait(() => document.querySelector('[data-command=mute]'));
  click('[data-key]'); await wait(() => document.querySelector('.chart'));
  record('详情曲线三条线与提醒记录正常', document.querySelectorAll('.chart polyline').length === 3 && document.querySelectorAll('.events-table tbody tr').length > 0);
  click('[data-doc]'); await wait(() => document.querySelector('.doc-content'));
  record('详情读取交接全文', document.querySelector('.doc-content').textContent.includes('目标'));
  click('[data-copy-doc]'); await wait(() => /全文已复制|已选中全文/.test(document.querySelector('#toast').textContent));
  record('全文复制或选中回退正常', true);
  click('[data-view=settings]'); await wait(() => document.querySelector('#settings-form'));
  const machine = document.querySelector('[name=machineName]');
  const original = machine.value;
  machine.value = '浏览器保存验收'; machine.dispatchEvent(new Event('input',{bubbles:true}));
  click('button[type=submit]'); await wait(() => document.querySelector('#toast').textContent.includes('设置已保存'));
  record('设置表单保存后即生效', (await request('settings')).options.machineName === '浏览器保存验收');
  const restored = document.querySelector('[name=machineName]'); restored.value = original; restored.dispatchEvent(new Event('input',{bubbles:true}));
  click('button[type=submit]'); await wait(() => !document.querySelector('button[type=submit]')?.disabled);
  // 远程分支使用浏览器内的明确测试夹具，不改 R2 或生产配置。
  const nativeFetch = window.fetch;
  window.fetch = async (url, options) => {
    const response = await nativeFetch(url, options);
    if (String(url).startsWith('api/summary-all')) {
      const data = await response.json();
      const remote = structuredClone(data.machines[0]);
      remote.machineName = '远程只读验收（夹具）'; remote.local = false; remote.stale = true;
      data.machines.push(remote);
      return new Response(JSON.stringify(data), {status:200, headers:{'Content-Type':'application/json'}});
    }
    return response;
  };
  click('[data-view=summary]'); await wait(() => [...document.querySelectorAll('[data-machine]')].some(el => el.dataset.machine.includes('远程只读验收')));
  [...document.querySelectorAll('[data-machine]')].find(el => el.dataset.machine.includes('远程只读验收')).click();
  await wait(() => document.querySelector('.notice')?.textContent.includes('远程会话只读'));
  record('远程机器操作全部禁用', [...document.querySelectorAll('[data-command]')].length === 3 && [...document.querySelectorAll('[data-command]')].every(el => el.disabled));
  window.fetch = nativeFetch;
  return {testedAt:new Date().toISOString(), fixture:true, checks};
})()
'@
$result = Invoke-Browser $expression
$result | Set-Content -LiteralPath (Join-Path $projectDir 'verification\logs\browser-interactions.json') -Encoding utf8
Write-Output $result
