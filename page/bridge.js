// 按 Magpie 原生 pagebridge.js 消息合同实现服务页重连。
// 参考版本 d80d75f300274fe13866d4fbf5599c13870b43ac，授权见 THIRD_PARTY_NOTICES.md。
(() => {
  if (parent === window) return;
  const pending = new Map();
  const listeners = [];
  let serial = 0;
  function call(method, params) {
    return new Promise((resolve, reject) => {
      const id = ++serial;
      const timer = setTimeout(() => { pending.delete(id); reject(new Error("Magpie 握手超时")); }, 10000);
      pending.set(id, { resolve, reject, timer });
      parent.postMessage({ magpie: 1, id, method, params }, "*");
    });
  }
  function theme(value) {
    const root = document.documentElement;
    root.dataset.theme = value.dark ? "dark" : "light";
    root.style.colorScheme = root.dataset.theme;
    for (const [name, token] of Object.entries(value.tokens || {})) root.style.setProperty(`--magpie-${name}`, token);
    for (const listener of listeners) listener(value);
  }
  window.addEventListener("message", (event) => {
    if (event.source !== parent || event.data?.magpie !== 1) return;
    const data = event.data;
    if (data.event === "theme") { theme(data.data); return; }
    const request = pending.get(data.id);
    if (!request) return;
    clearTimeout(request.timer); pending.delete(data.id);
    if (data.error) request.reject(new Error(data.error)); else request.resolve(data.result);
  });
  const bridge = window.magpie = { onTheme: (fn) => listeners.push(fn), options: { get: () => call("options.get") } };
  bridge.ready = call("hello").then((value) => { theme(value); return value; });
  bridge.ready.catch(() => {});
  let previous = 0;
  const size = () => {
    const height = Math.ceil(document.documentElement.getBoundingClientRect().height);
    if (height !== previous) { previous = height; parent.postMessage({ magpie: 1, method: "size", params: { height } }, "*"); }
  };
  addEventListener("DOMContentLoaded", () => { new ResizeObserver(size).observe(document.documentElement); size(); });
})();
