// DSH 隔离启动的离线验证：只访问本进程 HTTP 替身，不转发网关或付费模型。
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

const root = resolve(import.meta.dirname, '../..');
const out = resolve(import.meta.dirname, 'dsh-offline');
const home = join(root, 'verification/.runtime', `dsh-research-${randomUUID()}`);
await mkdir(out, { recursive: true });
await mkdir(home, { recursive: true });
const captures = [];
const server = createServer(async (req, res) => {
  const parts = [];
  for await (const chunk of req) parts.push(chunk);
  const body = Buffer.concat(parts).toString('utf8');
  captures.push({ path: req.url, userAgent: req.headers['user-agent'], body: JSON.parse(body) });
  const stream = [
    { id: 'offline-1', object: 'chat.completion.chunk', created: 0, model: 'xingchiapi/gpt-6.1-sol', choices: [{ index: 0, delta: { role: 'assistant', content: 'OK' }, finish_reason: null }] },
    { id: 'offline-1', object: 'chat.completion.chunk', created: 0, model: 'xingchiapi/gpt-6.1-sol', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] },
    { id: 'offline-1', object: 'chat.completion.chunk', created: 0, model: 'xingchiapi/gpt-6.1-sol', choices: [], usage: { prompt_tokens: 9, completion_tokens: 2, total_tokens: 11 } },
  ].map(value => `data: ${JSON.stringify(value)}\n\n`).join('') + 'data: [DONE]\n\n';
  res.writeHead(200, { 'content-type': 'text/event-stream' }).end(stream);
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const patch = `- id: agent-default-model
  config:
    provider: native-gate
    model: xingchiapi/gpt-6.1-sol
- id: llm-pi-ai
  config:
    providers:
      native-gate:
        api: openai-completions
        apiKeyEnv: V06_OFFLINE_GATE_KEY
        baseURL: http://127.0.0.1:${server.address().port}/v1
        models:
          - id: xingchiapi/gpt-6.1-sol
            contextWindow: 1050000
            maxTokens: 4096
- id: llm-deepseek
  disabled: true
- id: session-title-llm
  disabled: true
`;
await writeFile(join(home, 'gate.patch.yml'), patch);
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/KEY|TOKEN|SECRET|AUTH|PASSWORD/i.test(key)));
const child = spawn(process.execPath, ['D:/muse/dsh-cli/node_modules/@deepseek-ai/dsh/lib/bin.js', 'headless', '--patch', join(home, 'gate.patch.yml'), '--json', '这是完全离线的合成验证。禁止调用工具，只回复 OK。'],
  { cwd: home, windowsHide: true, env: { ...env, DSH_HOME: home, V06_OFFLINE_GATE_KEY: 'not-a-secret-offline-probe', DSH_PERMISSION_MODE: 'read-only' }, stdio: ['ignore', 'pipe', 'pipe'] });
let stdout = '', stderr = '';
child.stdout.on('data', chunk => { stdout += chunk; });
child.stderr.on('data', chunk => { stderr += chunk; });
const timer = setTimeout(() => child.kill(), 60_000);
const exit = await new Promise(done => child.on('close', done));
clearTimeout(timer);
server.closeAllConnections();
server.close();
await writeFile(join(out, 'stdout.jsonl'), stdout);
await writeFile(join(out, 'stderr.txt'), stderr);
await writeFile(join(out, 'request.json'), JSON.stringify(captures, null, 2) + '\n');
const result = { at: new Date(Date.now() + 8 * 3600_000).toISOString().replace('Z', '+08:00'), exit, modelRequests: 0,
  localStubRequests: captures.length, home, stdoutSha256: createHash('sha256').update(stdout).digest('hex'), stderrSha256: createHash('sha256').update(stderr).digest('hex') };
await writeFile(join(out, 'result.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result, null, 2));
