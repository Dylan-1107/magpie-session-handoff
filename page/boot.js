// The page Magpie loads is a handshake, not the interface: it reads the
// plugin's own options for the service port, then hands the frame to the
// local service on 127.0.0.1 (or to magpie.service, the proxied address
// `magpie web` supplies). The service's own page gets the theme and
// language through the same bridge, so both themes and both languages
// follow Magpie without a reload.

(() => {
  const WORDS = {
    zh: {
      title: "会话交接",
      connecting: "正在连接本地服务…",
      remote: "请升级 Magpie 以支持远程插件服务，或把服务端口转发到这台电脑。",
      invalidPort: "服务端口无效。",
      failed: "连接失败",
      fallback: "如果页面没有自动打开，把下面的地址复制到本机浏览器：",
    },
    en: {
      title: "Session handoff",
      connecting: "Connecting to the local service…",
      remote: "Upgrade Magpie for remote plugin services, or forward the service port to this computer.",
      invalidPort: "The service port is invalid.",
      failed: "Could not connect",
      fallback: "If the page does not open, copy this address into a browser on this computer:",
    },
  };

  function pickLang(theme) {
    const lang = String(theme?.lang || navigator.language || "zh").toLowerCase().replaceAll("_", "-");
    return lang.startsWith("zh") ? "zh" : "en";
  }

  let words = WORDS[pickLang(null)];
  const status = document.getElementById("status");

  function apply(theme) {
    words = WORDS[pickLang(theme)];
    document.documentElement.lang = pickLang(theme) === "zh" ? "zh" : "en";
    document.title = words.title;
    document.getElementById("title").textContent = words.title;
    status.textContent = words.connecting;
  }

  (async () => {
    const theme = await (window.magpie?.ready ?? Promise.resolve(null));
    apply(theme);
    window.magpie?.onTheme?.(apply);

    const config = (await window.magpie?.options?.get?.()) || {};
    const port = Number(config.port ?? 3491);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(words.invalidPort);

    let service = window.magpie?.service;
    let localFallback = "";
    if (!service) {
      const host = String(location.hostname || "")
        .toLowerCase()
        .replace(/^\[|\]$/g, "");
      const local =
        !host ||
        host === "localhost" ||
        host.endsWith(".localhost") ||
        host === "::1" ||
        /^127\./.test(host);
      if (!local) {
        status.textContent = words.remote;
        return;
      }
      service = `http://127.0.0.1:${port}/`;
      localFallback = service;
    }

    const url = new URL(service, location.href);
    // Opaque Magpie frames need the concrete page origin in the service's
    // CSP; it is not a credential, only the allowed source.
    url.searchParams.set("uiOrigin", url.origin);
    if (theme) {
      url.searchParams.set("theme", theme.dark ? "dark" : "light");
      if (theme.lang) url.searchParams.set("lang", theme.lang);
    }
    const context = window.magpie?.context?.agent || window.magpie?.context?.provider;
    if (context?.id) url.searchParams.set("context", context.id);

    if (localFallback) {
      setTimeout(() => {
        status.textContent = words.fallback;
        const field = document.getElementById("service-url");
        field.value = localFallback;
        field.onclick = () => field.select();
        document.getElementById("fallback").hidden = false;
      }, 5000);
    }
    location.replace(url.href);
  })().catch((error) => {
    status.textContent = `${words.failed}: ${String(error?.message || error)}`;
  });
})();
