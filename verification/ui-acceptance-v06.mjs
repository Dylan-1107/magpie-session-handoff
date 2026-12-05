// 复用 Orca 当前专用页验收五视图。真实点击/输入，截图与读数保留项目内。
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, copyFileSync, readFileSync } from "node:fs";
import { resolve, join } from "node:path";
import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { localStamp } from "../handoff.mjs";
import { readSessions } from "../state.mjs";
const cli = process.env.ORCA_CLI_COMMAND || "C:/Users/11829/AppData/Local/Programs/orca/resources/bin/orca.exe";
const page = process.argv[2];
if (!page) throw new Error("请传入专用验收页 browserPageId，不操作用户其他页面。");
const root = resolve("verification"), shots = join(root, "screenshots"), records = [], saves = [];
const stateOptions = { statePath: resolve(".fixture/state/state.json") };
const reportPath = join(root, "ui-acceptance-v06.json");
mkdirSync(shots, { recursive: true });
// 同步 Orca 命令会暂停 Node 事件循环，禁用跨命令复用过期的 HTTP keep-alive 连接。
const request = (url, init = {}) => fetch(url, { ...init, headers: { ...init.headers, connection: "close" } });
function run(...args) {
  const result = JSON.parse(execFileSync(cli, [...args, "--page", page, "--json"], { windowsHide: true, encoding: "utf8", maxBuffer: 4 * 1024 * 1024, timeout: 30000 }));
  if (!result.ok) throw new Error(JSON.stringify(result));
  return result.result;
}
const evaluate = (expression) => {
  const value = run("eval", "--expression", expression).result;
  try { return JSON.parse(value); } catch { return value; }
};
const click = (selector) => run("click", "--selector", selector);
const fill = (selector, value) => run("fill", "--selector", selector, "--value", String(value));
const select = (selector, value) => run("select", "--selector", selector, "--value", String(value));
const optionsNow = async () => (await request("http://127.0.0.1:3493/api/options")).json();
async function saveAndAssert(stage, expected) {
  click("#saveBtn");
  let options;
  for (let attempt = 0; attempt < 30; attempt++) {
    options = await optionsNow();
    const persisted = Object.entries(expected).every(([key, value]) => isDeepStrictEqual(options[key], value));
    if (persisted && evaluate("document.querySelector('#saveState').textContent") === "已保存") break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  for (const [key, value] of Object.entries(expected)) assert.deepEqual(options[key], value, `${stage}: ${key}`);
  const controls = evaluate("JSON.stringify({strategy:document.querySelector('#compressionStrategy').value,mode:document.querySelector('#outputItemMode').value,output:Number(document.querySelector('#outputItemThreshold').value),outputDisabled:document.querySelector('#outputItemThreshold').disabled,clients:Object.fromEntries(['codex','zcode','dsh','claude'].map(id=>[id,document.querySelector('#clientStrategy-'+id).value])),auto:document.querySelector('#autoCompactSwitch').getAttribute('aria-checked'),saved:document.querySelector('#saveState').textContent})");
  assert.equal(controls.saved, "已保存");
  assert.equal(controls.strategy, expected.compressionStrategy);
  assert.equal(controls.auto, String(expected.autoCompact));
  assert.deepEqual(controls.clients, expected.clientStrategies);
  assert.equal(controls.mode, expected.outputItemThreshold == null ? "follow" : expected.outputItemThreshold === 0 ? "off" : "custom");
  assert.equal(controls.outputDisabled, expected.outputItemThreshold == null || expected.outputItemThreshold === 0);
  if (expected.outputItemThreshold > 0) assert.equal(controls.output, expected.outputItemThreshold);
  saves.push({ at: localStamp(), stage, expected, controls });
  writeFileSync(reportPath, JSON.stringify({ at: localStamp(), page, pass: false, stage: "执行中", saves, records }, null, 2) + "\n");
  console.log(`PASS UI 连续保存 ${stage}: ${JSON.stringify(expected)}`);
}
function capture(name, selector) {
  if (selector) evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'start'})`);
  const layout = evaluate(`JSON.stringify({width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth,bodyWidth:document.body.scrollWidth,theme:document.documentElement.dataset.theme,view:location.hash,visibleOverflows:[...document.querySelectorAll('.view.on input,.view.on select,.view.on .actions button,.view.on .form-row')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&(r.left < -1||r.right>innerWidth+1)}).map(e=>e.id||e.className)})`);
  assert.ok(layout.scrollWidth <= layout.width + 1, `${name} 页面横向溢出`);
  assert.ok(layout.bodyWidth <= layout.width + 1, `${name} body 横向溢出`);
  assert.deepEqual(layout.visibleOverflows, [], `${name} 可见控件越界`);
  if (name.includes("-light")) assert.equal(layout.theme, "light");
  if (name.includes("-dark") || name.includes("-narrow")) assert.equal(layout.theme, "dark");
  const screenshot = run("screenshot");
  const target = join(shots, `${name}.png`);
  copyFileSync(screenshot.path, target);
  records.push({ at: localStamp(), name, screenshot: `screenshots/${name}.png`, ...layout });
  console.log(`PASS UI ${name} ${layout.width}×${layout.height} 无页面横向溢出 · ${target}`);
}
function readDocument() {
  click(".doc-item");
  run("wait", "--selector", "#docReader .md h2");
  assert.deepEqual(evaluate("JSON.stringify([...document.querySelectorAll('#docReader .md h2')].map(e=>e.textContent))"), ["目标", "已完成", "剩余", "关键上下文", "已定的决策", "下一步"]);
  capture("v06-doc-read-light");
}
async function main() {
const health = await (await request("http://127.0.0.1:3493/api/health")).json();
assert.equal(health.machine, "fixture-pc", "只能操作独立夹具服务中的合成会话");
if (process.argv[3] === "docs-only") {
  run("goto", "--url", "http://127.0.0.1:3493/?theme=light#docs");
  run("viewport", "--width", "900", "--height", "540", "--scale", "1");
  run("wait", "--selector", ".doc-item");
  readDocument();
  writeFileSync(join(root, "ui-doc-acceptance-v06.json"), JSON.stringify({ pass: true, records }, null, 2) + "\n");
  process.exit(0);
}
for (const action of ["resume", "allow"]) {
  const response = await request("http://127.0.0.1:3493/api/action", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: "s:fixture-0012|main", action }) });
  assert.equal(response.status, 200);
  await response.json();
}
run("goto", "--url", "http://127.0.0.1:3493/?theme=light#settings");
run("viewport", "--width", "900", "--height", "540", "--scale", "1");
run("wait", "--selector", "#replyThreshold");
click('[data-view="settings"][role="tab"]');
evaluate("document.querySelector('#setThresholds').scrollIntoView({block:'start'})");
fill("#replyThreshold", 86); fill("#maxCompactions", 4);
select("#compressionStrategy", "gateway");
select("#outputItemMode", "custom"); fill("#outputItemThreshold", 120);
for (const id of ["codex", "zcode", "dsh", "claude"]) select(`#clientStrategy-${id}`, "gateway");
if (evaluate("document.querySelector('#autoCompactSwitch').getAttribute('aria-checked')") === true) click("#autoCompactSwitch");
await saveAndAssert("gateway-custom", { replyThreshold: 86, maxCompactions: 4, autoCompact: false, compressionStrategy: "gateway", outputItemThreshold: 120, clientStrategies: { codex: "gateway", claude: "gateway", zcode: "gateway", dsh: "gateway" } });
capture("v06-settings-custom-light", "#setThresholds");
select("#compressionStrategy", "native-first"); select("#outputItemMode", "off");
for (const id of ["codex", "zcode", "dsh", "claude"]) select(`#clientStrategy-${id}`, "auto");
await saveAndAssert("native-first-off", { replyThreshold: 86, maxCompactions: 4, autoCompact: false, compressionStrategy: "native-first", outputItemThreshold: 0, clientStrategies: { codex: "auto", claude: "auto", zcode: "auto", dsh: "auto" } });
capture("v06-settings-off-light", "#setThresholds");
fill("#replyThreshold", 85); fill("#maxCompactions", 3);
select("#outputItemMode", "follow");
click("#autoCompactSwitch");
const restored = { replyThreshold: 85, maxCompactions: 3, autoCompact: true, compressionStrategy: "native-first", outputItemThreshold: null, clientStrategies: { codex: "auto", claude: "auto", zcode: "auto", dsh: "auto" } };
await saveAndAssert("native-first-follow", restored);
capture("v06-settings-light", "#setThresholds");
capture("v06-settings-clients-light", "#clientStrategy-codex");
click('[data-view="overview"][role="tab"]'); run("wait", "--selector", "#topList .mini"); capture("v06-overview-light");
click('[data-view="sessions"][role="tab"]');
fill("#sessSearch", "演示 12");
run("wait", "--selector", '.sess[data-key="s:fixture-0012|main"]');
click('.sess[data-key="s:fixture-0012|main"] [data-act="never"]');
let state = readSessions(stateOptions);
assert.equal(state.find((st) => st.key === "s:fixture-0012|main").neverHandoff, true);
capture("v06-never-handoff-light");
click('.sess[data-key="s:fixture-0012|main"] [data-act="handoff"]');
run("wait", "--text", "交接文档已落盘");
state = readSessions(stateOptions);
const handedoff = state.find((st) => st.key === "s:fixture-0012|main");
assert.equal(handedoff.status, "handedoff");
const handoffText = readFileSync(handedoff.handoffPath, "utf8");
for (const s of ["目标", "已完成", "剩余", "关键上下文", "已定的决策", "下一步"]) assert.ok(handoffText.includes(`## ${s}\n`));
copyFileSync(handedoff.handoffPath, join(root, "ui-click-handoff-v06.md"));
copyFileSync(handedoff.handoffPath.replace(/\.md$/, ".history.json"), join(root, "ui-click-handoff-v06.history.json"));
capture("v06-handedoff-light");
fill("#sessSearch", "");
click('#sessFilter [data-status="never"]');
run("wait", "--selector", '.sess[data-key="s:fixture-0012|main"]');
capture("v06-never-filter-light");
click('#sessFilter [data-status=""]');
click('[data-view="summary"][role="tab"]'); run("wait", "--selector", ".machine"); capture("v06-summary-light");
click('[data-view="docs"][role="tab"]'); run("wait", "--selector", ".doc-item"); capture("v06-docs-light");
readDocument();
run("goto", "--url", "http://127.0.0.1:3493/?theme=dark#settings");
run("viewport", "--width", "900", "--height", "540", "--scale", "1");
run("wait", "--selector", "#replyThreshold");
capture("v06-settings-dark", "#setThresholds");
capture("v06-settings-clients-dark", "#clientStrategy-codex");
click('[data-view="sessions"][role="tab"]'); run("wait", "--selector", ".sess"); capture("v06-sessions-dark");
run("viewport", "--width", "390", "--height", "540", "--scale", "1", "--mobile");
capture("v06-sessions-narrow");
click('[data-view="settings"][role="tab"]'); capture("v06-settings-narrow", "#setThresholds");
capture("v06-settings-clients-narrow", "#clientStrategy-codex");
const consoleResult = run("console", "--limit", "50");
records.push({ at: localStamp(), kind: "console", result: consoleResult });
writeFileSync(reportPath, JSON.stringify({ at: localStamp(), page, pass: true, settings: restored, saves, handoff: { key: handedoff.key, status: handedoff.status, evidence: "ui-click-handoff-v06.md" }, records }, null, 2) + "\n");
console.log(`UI v06 acceptance passed: three consecutive settings saves, both session switches, real handoff file, five views, light/dark/narrow · ${reportPath}`);
}
try { await main(); }
catch (error) {
  let consoleResult;
  try { consoleResult = run("console", "--limit", "50"); } catch (consoleError) { consoleResult = { error: String(consoleError) }; }
  writeFileSync(reportPath, JSON.stringify({ at: localStamp(), page, pass: false, error: error.stack || String(error), saves, records, console: consoleResult }, null, 2) + "\n");
  console.error(error);
  process.exitCode = 1;
}
