// 在独立夹具真实渲染原生等待/完成/回退与输出项；原工具负责五视图和设置交互。
import "./seed-ui-v06.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { localStamp } from "../handoff.mjs";
const page = process.argv[2]; assert.ok(page);
const cli = process.env.ORCA_CLI_COMMAND || "C:/Users/11829/AppData/Local/Programs/orca/resources/bin/orca.exe";
function run(...args) {
  const response = JSON.parse(execFileSync(cli, [...args, "--page", page, "--json"], { encoding: "utf8", windowsHide: true, timeout: 30000, maxBuffer: 3 * 1024 * 1024 }));
  assert.equal(response.ok, true, JSON.stringify(response)); return response.result;
}
const records = [];
run("goto", "--url", "http://127.0.0.1:3493/?theme=dark#sessions");
run("viewport", "--width", "900", "--height", "540", "--scale", "1");
run("wait", "--selector", "#sessSearch"); run("fill", "--selector", "#sessSearch", "--value", "v0.6 合成验收");
run("wait", "--selector", '[data-key="s:v06-ui-native-pending|main"]');
for (const narrow of [false, true]) {
  if (narrow) run("viewport", "--width", "390", "--height", "540", "--scale", "1", "--mobile");
  const expression = "JSON.stringify({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,text:document.querySelector('#v-sessions').innerText})";
  // 兼容原有视图ID，读取可见会话区。
  const value = run("eval", "--expression", expression.replace("document.querySelector('#v-sessions')", "document.querySelector('.view.on')")).result;
  const layout = JSON.parse(value); assert.ok(layout.scrollWidth <= layout.width + 1);
  for (const label of ["等待客户端原生压缩", "客户端原生压缩", "已回退网关摘要", "92/85", "14/85", "87/85"]) assert.ok(layout.text.replaceAll(" ", "").includes(label), label);
  const name = narrow ? "v06-native-status-narrow" : "v06-native-status-dark";
  const shot = run("screenshot"); copyFileSync(shot.path, resolve(`verification/screenshots/${name}.png`));
  records.push({ name, at: localStamp(), ...layout }); console.log(`PASS UI ${name} 原生状态与输出项可见，无横向溢出`);
}
writeFileSync(resolve("verification/ui-native-status-v06.json"), JSON.stringify({ pass: true, at: localStamp(), records, console: run("console", "--limit", "50") }, null, 2) + "\n");
