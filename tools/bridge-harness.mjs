// A stand-in for Magpie's page host: an opaque, sandboxed frame that
// answers the bridge's hello and options.get/set, so the service page can
// be exercised the way Magpie runs it without installing anything into
// the shared Magpie. Point it at any page service port.
//
// Usage: node tools/bridge-harness.mjs [servicePort] [harnessPort]

import { createServer } from "node:http";

const servicePort = Number(process.argv[2] || 3493);
const harnessPort = Number(process.argv[3] || 4399);
const options = {
  enabled: true,
  models: ["luna/gpt-6.2-astra"],
  stepsWatch: 63, stepsSoft: 80, stepsUrgent: 92,
  turnsWatch: 30, turnsSoft: 50, turnsUrgent: 70,
  contextWatch: 0.4, contextSoft: 0.6, contextUrgent: 0.85,
  handoffDir: ".magpie/handoffs",
  language: "zh",
  port: servicePort,
  summaryEndpoint: "",
  summaryBucket: "",
  summaryAccessKey: "",
  summarySecretKey: "HARNESS-SECRET",
  publishMinutes: 0,
};
const tokens = {
  bg: "#1a1a1e", card: "#232327", fg: "#ededf1", "fg-2": "#b9b9c1",
  muted: "#9c9ca6", faint: "#90909a", line: "#333339",
  accent: "#a5b4fc", "accent-soft": "#2b2c47", "accent-fg": "#14142a",
  green: "#6fd99b", red: "#f28b82", amber: "#f2b544",
  font: '"Segoe UI Variable Text", "Segoe UI", "Microsoft YaHei UI", system-ui, sans-serif',
  code: '"Cascadia Mono", Consolas, monospace',
};

const page = `<!doctype html><meta charset="utf-8"><title>Magpie host harness</title>
<style>html,body{height:100%;margin:0;background:#111}iframe{border:0;width:100%;height:100%;display:block}</style>
<iframe id="f" sandbox="allow-scripts" src="http://127.0.0.1:${servicePort}/?uiOrigin=http://127.0.0.1:${servicePort}&theme=dark&lang=zh#settings"></iframe>
<script>
const options = ${JSON.stringify(options)};
let saved = null;
addEventListener("message", (e) => {
  const m = e.data;
  if (!m || m.magpie !== 1 || !e.source) return;
  const reply = (result) => e.source.postMessage({ magpie: 1, id: m.id, result }, "*");
  if (m.method === "hello") return reply({ dark: true, lang: "zh", tokens: ${JSON.stringify(tokens)} });
  if (m.method === "options.get") return reply(options);
  if (m.method === "options.set") { saved = m.params.options; return reply(saved); }
  if (m.method === "error") { document.title = "page error: " + (m.params && m.params.message); return; }
});
window.harnessSaved = () => saved;
</script>`;

const server = createServer((req, res) => {
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(page);
});
server.listen(harnessPort, "127.0.0.1", () => {
  console.log(`bridge harness on http://127.0.0.1:${harnessPort}/ (service ${servicePort})`);
});
