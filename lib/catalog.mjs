import { homedir } from 'node:os';
import { join } from 'node:path';
import { readJSON } from './storage.mjs';

export function gatewayOrigin() {
  let addr = process.env.MAGPIE_ADDR || readJSON(join(homedir(), '.config', 'magpie', 'gateway.json'), {}).addr || '127.0.0.1:3425';
  addr = addr.replace(/^(0\.0\.0\.0|\[::\]):/, '127.0.0.1:');
  const url = new URL(addr.includes('://') ? addr : `http://${addr}`);
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) throw new Error('模型目录只允许读取本机网关');
  return url.origin;
}

export async function loadCatalog(fetcher = fetch) {
  const response = await fetcher(`${gatewayOrigin()}/v1/models`, { signal: AbortSignal.timeout(7000), redirect: 'error' });
  if (!response.ok) throw new Error('暂时无法读取 Magpie 模型目录，请确认网关正在运行');
  const body = await response.json();
  const models = (body.data || []).filter(m => typeof m.id === 'string').map(m => ({
    // 路由组的 owned_by 是当时挑中的供应商，完整 ID 的前缀才是稳定选择范围。
    id: m.id, provider: m.id.includes('/') ? m.id.split('/')[0] : (m.owned_by || '其他'), owner: m.owned_by || '', scope: m.id.includes('/') ? m.id.split('/')[0] : '', name: m.display_name || m.id.split('/').slice(1).join('/') || m.id,
    contextWindow: Number(m.context_window) || 0,
  }));
  return { models, providers: [...new Set(models.map(m => m.provider))].sort(), updatedAt: Date.now() };
}
