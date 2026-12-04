// 先完成宿主握手，再进入本地服务或 Magpie 提供的令牌代理。
(async () => {
  try {
    const theme = await window.magpie.ready;
    const options = await window.magpie.options.get();
    const port = Number(options.servicePort ?? 3491);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("服务端口无效");
    let service = window.magpie.service;
    if (!service) {
      const host = location.hostname.toLowerCase().replace(/^\[|\]$/g, "");
      if (host && host !== "localhost" && !host.endsWith(".localhost") && host !== "::1" && !/^127\./.test(host)) throw new Error("当前 Magpie 尚未提供远程页面服务，请升级宿主");
      service = `http://127.0.0.1:${port}/`;
    }
    const url = new URL(service, location.href);
    if (!["http:", "https:"].includes(url.protocol)) throw new Error("页面服务地址无效");
    url.searchParams.set("uiOrigin", url.origin);
    if (theme) url.searchParams.set("theme", theme.dark ? "dark" : "light");
    location.replace(url.href);
  } catch (error) {
    document.getElementById("status").textContent = `连接失败：${error.message}`;
    document.getElementById("retry").hidden = false;
  }
})();
