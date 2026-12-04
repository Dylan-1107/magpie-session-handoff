// 官方 bridge 仅在宿主 iframe 内加载；独立预览没有父级握手。
(async () => {
  const load = source => new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = source; script.onload = resolve; script.onerror = reject;
    document.head.append(script);
  });
  try {
    if (parent !== window) await load('bridge.js');
    await load('app.js');
  } catch {
    const error = document.getElementById('error');
    error.hidden = false; error.textContent = '页面资源未能加载，请刷新页面重试。';
  }
})();
