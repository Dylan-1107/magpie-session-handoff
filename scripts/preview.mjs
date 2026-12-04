import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startService } from '../lib/service.mjs';
import { makeFixture, runtime } from './fixtures.mjs';
import { atomicJSON } from '../lib/storage.mjs';
import { startPreviewHost } from './preview-host.mjs';

const fixture = makeFixture('preview');
fixture.options.port = 3497;
let options = fixture.options;
const dependencies = { catalog: fixture.catalog, fetcher: async () => { throw new Error('独立验收禁止访问真实 R2'); } };
let service = await startService(options, dependencies);
const host = await startPreviewHost({ servicePort: 3497, getOptions: () => options, saveOptions: async saved => {
  // 测试宿主始终锁住独立数据目录和端口；不得写入真实会话或联网。
  options = { ...saved, port: 3497, statePath: fixture.options.statePath };
  await service.close(); service = await startService(options, dependencies);
  atomicJSON(join(runtime, 'preview-options.json'), options);
  return options;
} });
atomicJSON(join(runtime, 'preview-options.json'), options);
writeFileSync(join(runtime, 'preview.json'), JSON.stringify({ pid: process.pid, port: service.port, statePath: fixture.options.statePath, dir: fixture.dir }));
console.log(`离线验收服务已启动，服务端口 ${service.port}，独立宿主端口 ${host.port}，不调用模型或 R2。`);
process.on('SIGTERM', async () => { await host.close(); await service.close(); process.exit(); });
