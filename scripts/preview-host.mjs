import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// 仅供离线验收：使用官方 bridge 协议，不连接或改动已安装的 Magpie。
// 用法：startPreviewHost({getOptions, saveOptions, servicePort})；设置只写夹具目录。
export async function startPreviewHost({ getOptions, saveOptions, servicePort, port = 3498 }) {
  const pageRoot = fileURLToPath(new URL('../page/', import.meta.url));
  const server = createServer(async (req, res) => {
    if (req.headers.host !== `127.0.0.1:${port}`) { res.writeHead(403); res.end(); return; }
    const reply = (value, status = 200) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(value)); };
    const path = new URL(req.url, `http://127.0.0.1:${port}`).pathname;
    if (path === '/options' && req.method === 'GET') return reply(getOptions());
    if (path === '/options' && req.method === 'POST') {
      if (req.headers.origin !== `http://127.0.0.1:${port}`) return reply({ error: '仅允许独立验收页面保存' }, 403);
      try {
        let text = '';
        for await (const chunk of req) { text += chunk; if (text.length > 131072) throw new Error('配置过大'); }
        return reply(await saveOptions(JSON.parse(text)));
      } catch { return reply({ error: '夹具设置未保存' }, 400); }
    }
    if (path === '/host.js') {
      res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' });
      res.end(`const frame=document.getElementById('plugin');let dark=false;window.previewEvidence={hello:0,gets:0,saves:0,errors:0};
const theme=()=>({dark,lang:'zh',tokens:{}});
document.querySelectorAll('[data-theme]').forEach(button=>button.onclick=()=>{dark=button.dataset.theme==='dark';document.documentElement.dataset.theme=dark?'dark':'light';frame.contentWindow.postMessage({magpie:1,event:'theme',data:theme()},'*');});
addEventListener('message',async event=>{if(event.source!==frame.contentWindow||event.data?.magpie!==1)return;const message=event.data;let result,error;
try{if(message.method==='hello'){window.previewEvidence.hello++;result={...theme(),service:'http://127.0.0.1:${servicePort}/',visible:true,context:{}};}
else if(message.method==='options.get'){window.previewEvidence.gets++;result=await(await fetch('/options')).json();}
else if(message.method==='options.set'){const response=await fetch('/options',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(message.params.options)});if(!response.ok)throw new Error('夹具设置未保存');result=await response.json();window.previewEvidence.saves++;}
else if(message.method==='error'){window.previewEvidence.errors++;return;}else return;
}catch{error='独立验收宿主操作失败';}event.source.postMessage({magpie:1,id:message.id,result,error},'*');});`);
      return;
    }
    const files = { '/boot/index.html': ['index.html', 'text/html'], '/boot/boot.js': ['boot.js', 'text/javascript'], '/boot/_magpie/bridge.js': ['bridge.js', 'text/javascript'] };
    if (files[path]) {
      const [file, type] = files[path];
      res.writeHead(200, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store' });
      res.end(readFileSync(pageRoot + file)); return;
    }
    if (path !== '/') { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(`<!doctype html><html lang="zh"><meta charset="utf-8"><title>会话交接 · 独立验收</title><meta name="viewport" content="width=device-width,initial-scale=1"><style>
html,body{margin:0;height:100%;font:12px/1.4 system-ui,sans-serif;background:#f4f4f6;color:#4b4b53}html[data-theme=dark],html[data-theme=dark] body{background:#1a1a1e;color:#b9b9c1}header{height:38px;box-sizing:border-box;display:flex;align-items:center;justify-content:space-between;padding:0 20px;border-bottom:1px solid #8883}button{font:inherit;border:1px solid #8884;border-radius:6px;padding:3px 10px;background:transparent;color:inherit;cursor:pointer}iframe{display:block;width:100%;height:calc(100% - 38px);border:0}</style>
<header><span>会话交接 · 独立验收 · 仅夹具数据</span><div><button data-theme="light">浅色</button> <button data-theme="dark">深色</button></div></header><iframe id="plugin" title="会话交接" sandbox="allow-scripts allow-downloads" src="/boot/index.html"></iframe><script src="/host.js"></script></html>`);
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  return { port, close: () => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }) };
}
