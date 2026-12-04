(async () => {
  try {
    const theme = await magpie.ready;
    const options = await magpie.options.get();
    const port = Number(options.port ?? 3496);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('服务端口无效');
    let service = magpie.service;
    if (!service) {
      const host = location.hostname.toLowerCase();
      if (host && host !== 'localhost' && !host.endsWith('.localhost') && !/^127\./.test(host) && host !== '[::1]') throw new Error('当前 Magpie 不支持远程插件服务');
      service = `http://127.0.0.1:${port}/`;
    }
    const url = new URL(service, location.href);
    url.searchParams.set('uiOrigin', url.origin);
    url.searchParams.set('theme', theme.dark ? 'dark' : 'light');
    url.searchParams.set('lang', theme.lang || 'zh');
    location.replace(url.href);
  } catch { document.getElementById('status').textContent = '未能连接会话交接，请刷新页面重试。'; }
})();
