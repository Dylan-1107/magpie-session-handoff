import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { hostname, homedir } from 'node:os';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

// 推送前复用：检查待交付文件、默认配置、官方 bridge 与 npm 打包边界。
const git = args => execFileSync('git', args, { encoding: 'utf8', windowsHide: true });
const files = [...new Set(git(['ls-files', '--cached', '--others', '--exclude-standard', '-z']).split('\0').filter(Boolean))].filter(existsSync);
const knownLocal = [hostname(), homedir(), process.cwd()].flatMap(value => [value, value.replaceAll('\\', '/'), JSON.stringify(value).slice(1, -1)]);
const findings = [];
for (const file of files) {
  if (/\.(png|jpg|gif|woff2?|ico|pdf)$/i.test(file)) continue;
  const content = readFileSync(file, 'utf8');
  if (knownLocal.some(value => value.length > 5 && content.toLowerCase().includes(value.toLowerCase()))) findings.push({ file, rule: '真实主机名或本机绝对路径' });
  if (/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/.test(content)) findings.push({ file, rule: '疑似静态访问凭据' });
  if (/https:\/\/[a-f0-9]{32}\.r2\.cloudflarestorage\.com/i.test(content)) findings.push({ file, rule: '真实 R2 地址' });
}
assert.deepEqual(findings, [], '脱敏检查发现问题，证据只记录文件与规则');
git(['diff', '--check']);
const manifest = JSON.parse(readFileSync('package.json', 'utf8'));
const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
assert.equal(manifest.version, '0.3.0'); assert.equal(lock.version, manifest.version);
const options = manifest.magpie.options;
for (const key of ['endpoint', 'bucket', 'accessKey', 'secretKey']) assert.equal(options.summary[key], '');
assert.equal(options.statePath, ''); assert.equal(options.language, 'zh');
assert.deepEqual([options.stepsWatch, options.stepsSoft, options.stepsUrgent], [60, 80, 92]);
assert.deepEqual([options.turnsWatch, options.turnsSoft, options.turnsUrgent], [30, 50, 70]);
assert.deepEqual([options.contextWatch, options.contextSoft, options.contextUrgent], [.4, .6, .85]);
assert.ok(options.models.every(model => !model.includes('demo')));
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const packed = JSON.parse(execFileSync(npm, ['pack', '--dry-run', '--json'], { encoding: 'utf8', windowsHide: true, shell: process.platform === 'win32' }))[0];
const packedFiles = packed.files.map(file => file.path);
assert.ok(!packedFiles.some(file => /^(verification|scripts|\.reference|\.git)\//.test(file)));
for (const file of ['page/start.js', 'page/bridge.js', 'page/MAGPIE-LICENSE', 'plugin.mjs', 'lib/service.mjs']) assert.ok(packedFiles.includes(file));
const digest = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const official = '.reference/magpie/internal/gui/pagebridge.js';
const bridgeUnchanged = existsSync(official) ? digest(official) === digest('page/bridge.js') : null;
if (bridgeUnchanged !== null) assert.equal(bridgeUnchanged, true);
const evidence = { at: new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' }) + ' +08:00', ok: true,
  branch: git(['branch', '--show-current']).trim(), scannedFiles: files.length, sensitiveFindings: findings,
  version: manifest.version, productionDefaultsVerified: true, bridgeUnchanged, packageFiles: packedFiles, packageBytes: packed.size };
writeFileSync(join('verification', 'release.json'), JSON.stringify(evidence, null, 2));
console.log(`发布检查通过：${files.length} 个交付文件已脱敏检查，${packedFiles.length} 个打包文件，官方 bridge 原样保留。`);
