// 复用 Orca 当前专用页验收五视图。真实点击/输入，截图与读数保留项目内。
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, copyFileSync, readFileSync } from "node:fs";
import { resolve, join } from "node:path";
import assert from "node:assert/strict";
import { localStamp } from "../handoff.mjs";
const cli = process.env.ORCA_CLI_COMMAND || "C:/Users/11829/AppData/Local/Programs/orca/resources/bin/orca.exe";
const page = process.argv[2];
if (!page) throw new Error("请传入专用验收页 browserPageId，不操作用户其他页面。");
const root = resolve("verification"), shots = join(root, "screenshots"), records = [];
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
function capture(name, selector) {
  if (selector) evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'start'})`);
  const layout = evaluate(`JSON.stringify({width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth,bodyWidth:document.body.scrollWidth,theme:document.documentElement.dataset.theme,view:location.hash,visibleOverflows:[...document.querySelectorAll('.view.on input,.view.on .actions button,.view.on .form-row')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&(r.left < -1||r.right>innerWidth+1)}).map(e=>e.id||e.className)})`);
  assert.ok(layout.scrollWidth <= layout.width + 1, `${name} 页面横向溢出`);
  assert.ok(layout.bodyWidth <= layout.width + 1, `${name} body 横向溢出`);
  assert.deepEqual(layout.visibleOverflows, [], `${name} 可见控件越界`);
  if (name.includes("-light")) assert.equal(layout.theme, "light");
  if (name.includes("-dark") || name.includes("-narrow")) assert.equal(layout.theme, "dark");
  const screenshot = run("screenshot");
  const target = join(shots, `${name}.png`);
  copyFileSync(screenshot.path, target);
  records.push({ at: localStamp(), name, screenshot: `screenshots/${name}.png`, ...layout });
  console.log(`PASS UI ${name} ${layout.width}×${layout.height} 无页面横向溢出`);
}
function readDocument() {
  click(".doc-item");
  run("wait", "--selector", "#docReader .md h2");
  assert.deepEqual(evaluate("JSON.stringify([...document.querySelectorAll('#docReader .md h2')].map(e=>e.textContent))"), ["目标", "已完成", "剩余", "关键上下文", "已定的决策", "下一步"]);
  capture("v05-doc-read-light");
}
const health = await (await request("http://127.0.0.1:3493/api/health")).json();
assert.equal(health.machine, "fixture-pc", "只能操作独立夹具服务中的合成会话");
if (process.argv[3] === "docs-only") {
  run("goto", "--url", "http://127.0.0.1:3493/?theme=light#docs");
  run("viewport", "--width", "900", "--height", "540", "--scale", "1");
  run("wait", "--selector", ".doc-item");
  readDocument();
  writeFileSync(join(root, "ui-doc-acceptance.json"), JSON.stringify({ pass: true, records }, null, 2) + "\n");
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
if (evaluate("document.querySelector('#autoCompactSwitch').getAttribute('aria-checked')") === true) click("#autoCompactSwitch");
click("#saveBtn");
let options = await (await request("http://127.0.0.1:3493/api/options")).json();
assert.equal(options.replyThreshold, 86); assert.equal(options.maxCompactions, 4); assert.equal(options.autoCompact, false);
fill("#replyThreshold", 85); fill("#maxCompactions", 3);
click("#autoCompactSwitch"); click("#saveBtn");
options = await (await request("http://127.0.0.1:3493/api/options")).json();
assert.equal(options.replyThreshold, 85); assert.equal(options.maxCompactions, 3); assert.equal(options.autoCompact, true);
capture("v05-settings-light", "#setThresholds");
click('[data-view="overview"][role="tab"]'); capture("v05-overview-light");
click('[data-view="sessions"][role="tab"]');
fill("#sessSearch", "演示 12");
run("wait", "--selector", '.sess[data-key="s:fixture-0012|main"]');
click('.sess[data-key="s:fixture-0012|main"] [data-act="never"]');
let state = JSON.parse(readFileSync(resolve(".fixture/state/state.json"), "utf8"));
assert.equal(state.find((st) => st.key === "s:fixture-0012|main").neverHandoff, true);
capture("v05-never-handoff-light");
click('.sess[data-key="s:fixture-0012|main"] [data-act="handoff"]');
run("wait", "--text", "交接文档已落盘");
state = JSON.parse(readFileSync(resolve(".fixture/state/state.json"), "utf8"));
const handedoff = state.find((st) => st.key === "s:fixture-0012|main");
assert.equal(handedoff.status, "handedoff");
const handoffText = readFileSync(handedoff.handoffPath, "utf8");
for (const s of ["目标", "已完成", "剩余", "关键上下文", "已定的决策", "下一步"]) assert.ok(handoffText.includes(`## ${s}\n`));
copyFileSync(handedoff.handoffPath, join(root, "ui-click-handoff.md"));
copyFileSync(handedoff.handoffPath.replace(/\.md$/, ".history.json"), join(root, "ui-click-handoff.history.json"));
capture("v05-handedoff-light");
fill("#sessSearch", "");
click('#sessFilter [data-status="never"]');
run("wait", "--selector", '.sess[data-key="s:fixture-0012|main"]');
capture("v05-never-filter-light");
click('#sessFilter [data-status=""]');
click('[data-view="summary"][role="tab"]'); capture("v05-summary-light");
click('[data-view="docs"][role="tab"]'); capture("v05-docs-light");
readDocument();
run("goto", "--url", "http://127.0.0.1:3493/?theme=dark#settings");
run("viewport", "--width", "900", "--height", "540", "--scale", "1");
run("wait", "--selector", "#replyThreshold");
capture("v05-settings-dark", "#setThresholds");
click('[data-view="sessions"][role="tab"]'); capture("v05-sessions-dark");
run("viewport", "--width", "390", "--height", "540", "--scale", "1", "--mobile");
capture("v05-sessions-narrow");
click('[data-view="settings"][role="tab"]'); capture("v05-settings-narrow", "#setThresholds");
const consoleResult = run("console", "--limit", "50");
records.push({ at: localStamp(), kind: "console", result: consoleResult });
writeFileSync(join(root, "ui-acceptance.json"), JSON.stringify({ at: localStamp(), page, pass: true, settings: { replyThreshold: 85, maxCompactions: 3, autoCompact: true }, handoff: { key: handedoff.key, status: handedoff.status, evidence: "ui-click-handoff.md" }, records }, null, 2) + "\n");
console.log("UI acceptance passed: settings save, both session switches, real handoff file, five views, light/dark/narrow");
