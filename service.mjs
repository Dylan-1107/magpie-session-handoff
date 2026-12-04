import { createServer } from "node:http";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, statSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { assess, DEFAULTS, rank } from "./pressure.mjs";
import { atomicJSON, commands, effectiveOptions, isObject, overrides, readJSON, stateFile, updateCommands, workDir } from "./storage.mjs";
import { fetchSummaries, publishSummary, readCredentials } from "./summary.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const DAY = 86400000;
const sameToken = (a, b) => typeof a === "string" && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const within = (root, file) => { const rel = relative(root, file); return rel && !isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${sep}`); };
const dayKey = (value) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(value));
const tsValue = (value) => typeof value === "number" ? value : Date.parse(value) || 0;

function jsonLines(file) {
  try { return readFileSync(file, "utf8").split("\n").filter(Boolean).flatMap((line) => { try { return [JSON.parse(line)]; } catch { return []; } }); } catch { return []; }
}
function sessionRows(options) {
  const rows = readJSON(stateFile(options), []);
  const all = commands(options);
  return (Array.isArray(rows) ? rows : []).filter((s) => isObject(s) && typeof s.key === "string").map((s) => {
    const a = assess(s, options);
    const action = all[s.key]?.action;
    const status = action === "handled" ? "handled" : action === "mute" ? "muted" : action === "unmute" || action === "force" ? "active" : s.status || "active";
    return { ...s, agent: s.agent || "", title: s.title || "", ...a, status };
  }).sort((a, b) => rank(b.level) - rank(a.level) || b.ratio - a.ratio || b.steps - a.steps || b.updatedAt - a.updatedAt);
}

export function scanHandoffs(rows, options) {
  const found = new Map();
  for (const row of rows) {
    if (!row.cwd || !isAbsolute(row.cwd) || isAbsolute(options.handoffDir)) continue;
    try {
      const cwd = realpathSync(row.cwd);
      const dir = resolve(cwd, options.handoffDir);
      if (!within(cwd, dir)) continue;
      const realDir = realpathSync(dir);
      if (!within(cwd, realDir)) continue;
      for (const name of readdirSync(realDir)) {
        if (!/^handoff-.+\.md$/i.test(name)) continue;
        const path = join(realDir, name);
        const real = realpathSync(path);
        if (!within(realDir, real)) continue;
        const st = statSync(real);
        if (!st.isFile() || st.mtimeMs <= (row.createdAt || 0)) continue;
        const item = found.get(real) || { path: real, name, mtime: st.mtimeMs, size: st.size, key: row.key, title: row.title, session: row.title || row.key, sessions: [] };
        item.sessions.push(row.key);
        found.set(real, item);
      }
    } catch {}
  }
  return [...found.values()].sort((a, b) => b.mtime - a.mtime);
}

function snapshot(rawOptions) {
  const options = effectiveOptions(rawOptions);
  const rows = sessionRows(options);
  const handoffs = scanHandoffs(rows, options);
  const sessions = rows.map((s) => ({ ...s, handoffs: handoffs.filter((h) => h.sessions.includes(s.key)) }));
  const today = dayKey(Date.now());
  const levels = { low: 0, watch: 0, recommended: 0, urgent: 0 };
  for (const s of sessions) levels[s.level]++;
  const events = jsonLines(join(workDir(options), "events.jsonl"));
  const overview = {
    machineName: options.machineName || hostname(),
    todayReminders: events.filter((e) => e.kind === "inject" && tsValue(e.ts) && dayKey(tsValue(e.ts)) === today).length,
    todayHandoffs: handoffs.filter((h) => dayKey(h.mtime) === today).length,
    activeSessions: sessions.filter((s) => s.status === "active" && s.updatedAt >= Date.now() - 30 * 60000).length,
    levels, latestHandoff: handoffs[0] || null, topSessions: sessions.filter((s) => s.status === "active").slice(0, 3),
    totalSessions: sessions.length, fetchedAt: Date.now(),
  };
  return { options, sessions, handoffs, events, overview };
}

function localSummary(snap) {
  const pick = (s) => Object.fromEntries(["key", "title", "agent", "model", "cwd", "steps", "turns", "ratio", "level", "status", "updatedAt"].map((k) => [k, s[k]]));
  return {
    schema: "magpie-session-handoff/summary-v1", machineName: snap.overview.machineName, generatedAt: Date.now(),
    overview: { ...snap.overview, latestHandoff: snap.overview.latestHandoff ? { title: snap.overview.latestHandoff.title, mtime: snap.overview.latestHandoff.mtime } : null, topSessions: snap.overview.topSessions.map(pick) },
    sessions: snap.sessions.map(pick),
  };
}

const EDITABLE = ["enabled", "models", "modelWindows", "stepsWatch", "stepsSoft", "stepsUrgent", "turnsWatch", "turnsSoft", "turnsUrgent", "contextWatch", "contextSoft", "contextUrgent", "language", "machineName", "summaryCredPath", "handoffDir"];
export function validateSettings(value) {
  if (!isObject(value) || Object.keys(value).some((k) => !EDITABLE.includes(k))) throw new Error("设置包含未知字段");
  const out = { ...value };
  if ("enabled" in out && typeof out.enabled !== "boolean") throw new Error("总开关必须为布尔值");
  if ("models" in out && (!Array.isArray(out.models) || out.models.some((m) => typeof m !== "string" || !m.trim() || m.length > 200 || /\*(?!$)/.test(m)))) throw new Error("模型名单格式无效");
  if ("modelWindows" in out && (!isObject(out.modelWindows) || Object.entries(out.modelWindows).some(([k, v]) => !k || !Number.isSafeInteger(v) || v < 0))) throw new Error("模型窗口必须是非负整数");
  for (const group of ["steps", "turns", "context"]) {
    const keys = ["Watch", "Soft", "Urgent"].map((s) => group + s);
    const merged = { ...DEFAULTS, ...out };
    const values = keys.map((k) => merged[k]);
    if (values.some((v) => typeof v !== "number" || !Number.isFinite(v) || v < 0 || (group === "context" ? v > 1 : !Number.isSafeInteger(v))) || values[0] > values[1] || values[1] > values[2]) throw new Error("三档阈值需由小到大，上下文比例为 0–1");
  }
  for (const key of ["machineName", "summaryCredPath", "handoffDir", "language"]) if (key in out && (typeof out[key] !== "string" || out[key].length > 2048 || /[\x00-\x1f]/.test(out[key]))) throw new Error("文字设置格式无效");
  if ("language" in out && !["zh", "en"].includes(out.language)) throw new Error("提醒语言无效");
  if ("machineName" in out && (out.machineName.length > 128 || /[/\\]/.test(out.machineName))) throw new Error("机器名不能含路径分隔符");
  if ("handoffDir" in out && (!out.handoffDir.trim() || isAbsolute(out.handoffDir) || out.handoffDir.split(/[\\/]/).includes("..") || out.handoffDir === ".")) throw new Error("交接目录须为工作目录中的相对目录");
  return out;
}

async function requestJSON(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) { size += chunk.length; if (size > 65536) throw new Error("请求内容过大"); chunks.push(chunk); }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { throw new Error("JSON 格式无效"); }
}

function identity(options) {
  const dir = workDir(options);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "service.key");
  let secret;
  try { secret = readFileSync(file, "utf8").trim(); } catch {}
  if (!/^[a-f0-9]{64}$/.test(secret || "")) {
    secret = randomBytes(32).toString("hex");
    try { writeFileSync(file, secret, { mode: 0o600, flag: "wx" }); } catch { secret = readFileSync(file, "utf8").trim(); }
  }
  return { app: "magpie-session-handoff", protocol: 1, version: "0.3.0", configuration: createHmac("sha256", secret).update(JSON.stringify({ dir, state: stateFile(options), options })).digest("hex") };
}

export async function startService(rawOptions = {}) {
  const portOption = Number(rawOptions.servicePort ?? process.env.MAGPIE_HANDOFF_PORT ?? 3491);
  if (!Number.isInteger(portOption) || portOption < 0 || portOption > 65535) throw new Error("服务端口无效");
  const health = identity(rawOptions);
  const token = randomBytes(32).toString("hex");
  let busySummary = null;
  let closed = false;
  let publishStatus = { enabled: false, publishedAt: null, error: null };
  let summaryCache = null;
  let summaryCachePath = "";
  let sampleTimer;
  let publishTimer;
  const sendJSON = (res, value, status = 200) => { res.writeHead(status, { "content-type": "application/json; charset=utf-8" }); res.end(JSON.stringify(value)); };
  const server = createServer(async (req, res) => {
    const port = server.address()?.port;
    const host = req.headers.host || "";
    if (![ `127.0.0.1:${port}`, `localhost:${port}` ].includes(host)) { res.writeHead(403); res.end("Invalid host"); return; }
    const origin = req.headers.origin;
    if (origin && !["null", `http://127.0.0.1:${port}`, `http://localhost:${port}`].includes(origin)) { res.writeHead(403); res.end("Invalid origin"); return; }
    res.setHeader("cache-control", "no-store");
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader("referrer-policy", "no-referrer");
    res.setHeader("access-control-allow-origin", origin || "null");
    res.setHeader("access-control-allow-headers", "Authorization, Content-Type");
    res.setHeader("access-control-allow-methods", "GET, POST, OPTIONS");
    res.setHeader("vary", "Origin");
    if (req.method === "OPTIONS") { res.writeHead(204); res.end(); return; }
    try {
      const url = new URL(req.url, `http://${host}`);
      if (url.pathname === "/_handoff/health" && req.method === "GET") return sendJSON(res, health);
      if (url.pathname.startsWith("/api/")) {
        if (!sameToken((req.headers.authorization || "").replace(/^Bearer /, ""), token)) return sendJSON(res, { error: "未授权" }, 401);
        const snap = snapshot(rawOptions);
        const path = url.pathname;
        if (req.method === "GET") {
          if (path === "/api/overview") return sendJSON(res, snap.overview);
          if (path === "/api/sessions") return sendJSON(res, { sessions: snap.sessions, fetchedAt: Date.now() });
          if (path === "/api/handoffs") return sendJSON(res, { handoffs: snap.handoffs });
          if (path === "/api/settings") return sendJSON(res, { options: snap.options, overrides: overrides(rawOptions), summary: publishStatus });
          if (path === "/api/session") {
            const key = url.searchParams.get("key");
            const session = snap.sessions.find((s) => s.key === key);
            if (!session) return sendJSON(res, { error: "未找到会话" }, 404);
            return sendJSON(res, { session, events: snap.events.filter((e) => e.key === key), samples: jsonLines(join(workDir(rawOptions), "samples.jsonl")).filter((s) => s.key === key && tsValue(s.ts) >= Date.now() - 7 * DAY) });
          }
          if (path === "/api/handoff") {
            const requested = url.searchParams.get("path") || "";
            const handoff = snap.handoffs.find((h) => h.path === requested);
            if (!handoff) return sendJSON(res, { error: "文档不在已知会话的交接目录中" }, 403);
            // 再次解析，避免扫描后被替换为指向目录外的符号链接。
            if (realpathSync(handoff.path) !== handoff.path) return sendJSON(res, { error: "文档路径已变化" }, 403);
            if (statSync(handoff.path).size > 4 * 1024 * 1024) return sendJSON(res, { error: "文档超过 4 MB" }, 413);
            return sendJSON(res, { ...handoff, content: readFileSync(handoff.path, "utf8") });
          }
          if (path === "/api/summary-all") {
            const local = localSummary(snap);
            const credPath = snap.options.summaryCredPath;
            const enabled = !!readCredentials(credPath);
            let remote = [];
            let error = null;
            if (enabled) {
              try {
                if (!summaryCache || summaryCachePath !== credPath || Date.now() - summaryCache.fetchedAt > 15000) {
                  const result = await fetchSummaries(credPath);
                  summaryCache = { ...result, fetchedAt: Date.now() };
                  summaryCachePath = credPath;
                }
                remote = summaryCache.machines;
              } catch { error = "暂时无法读取远程摘要"; if (summaryCachePath === credPath) remote = summaryCache?.machines || []; }
            }
            const machines = [ { ...local, local: true, stale: false }, ...remote.filter((m) => m.machineName !== local.machineName).map((m) => ({ ...m, local: false, stale: Date.now() - tsValue(m.generatedAt) > 5 * 60000 || !tsValue(m.generatedAt) })) ];
            return sendJSON(res, { machines, fetchedAt: Date.now(), localOnly: !enabled, summaryEnabled: enabled, ...(error ? { error } : {}) });
          }
        }
        if (req.method === "POST" && path === "/api/settings") {
          const value = await requestJSON(req);
          const settings = validateSettings({ ...overrides(rawOptions), ...value });
          atomicJSON(join(workDir(rawOptions), "overrides.json"), settings);
          summaryCache = null;
          return sendJSON(res, { ok: true, options: effectiveOptions(rawOptions), overrides: settings });
        }
        if (req.method === "POST" && path === "/api/command") {
          const value = await requestJSON(req);
          if (!isObject(value) || !["force", "mute", "unmute", "handled"].includes(value.action) || !snap.sessions.some((s) => s.key === value.key)) return sendJSON(res, { error: "会话或操作无效" }, 400);
          const all = updateCommands(rawOptions, (all) => { all[value.key] = { action: value.action, updatedAt: Date.now() }; });
          return sendJSON(res, { ok: true, command: all[value.key] });
        }
        return sendJSON(res, { error: "接口或请求方式不存在" }, 404);
      }
      if (req.method !== "GET" && req.method !== "HEAD") return sendJSON(res, { error: "请求方式无效" }, 405);
      if (url.pathname === "/" || url.pathname === "/index.html") {
        const uiOrigin = url.searchParams.get("uiOrigin");
        if (uiOrigin) {
          const parsed = new URL(uiOrigin);
          if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password || parsed.origin !== uiOrigin || parsed.hostname.includes("*")) throw new Error("页面来源无效");
        }
        const sources = [...new Set([`http://${host}`, ...(uiOrigin ? [uiOrigin] : [])])].join(" ");
        const nonce = randomBytes(18).toString("base64");
        const boot = JSON.stringify({ token, theme: url.searchParams.get("theme") || "", version: "0.3.0" }).replaceAll("<", "\\u003c");
        const html = readFileSync(join(here, "page", "app.html"), "utf8").replace("</head>", `<script nonce="${nonce}">window.__HANDOFF__=${boot}</script></head>`);
        res.setHeader("content-security-policy", `default-src 'self' ${sources}; script-src 'self' ${sources} 'nonce-${nonce}'; style-src 'self' ${sources} 'unsafe-inline'; img-src 'self' ${sources} data:; connect-src 'self' ${sources}; object-src 'none'; base-uri 'none'; form-action 'none'`);
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end(req.method === "HEAD" ? "" : html); return;
      }
      const assets = { "/app.js": "text/javascript", "/bridge.js": "text/javascript", "/style.css": "text/css", "/icon.svg": "image/svg+xml" };
      if (assets[url.pathname]) { res.writeHead(200, { "content-type": `${assets[url.pathname]}; charset=utf-8`, "access-control-allow-origin": "*" }); res.end(req.method === "HEAD" ? "" : readFileSync(join(here, "page", url.pathname.slice(1)))); return; }
      return sendJSON(res, { error: "未找到页面" }, 404);
    } catch (error) {
      const userError = ["设置", "模型", "阈值", "机器名", "交接目录", "文字", "总开关", "提醒语言", "JSON", "请求内容", "页面来源"].some((p) => error.message?.startsWith(p));
      sendJSON(res, { error: userError ? error.message : "读取失败，请刷新重试" }, userError ? 400 : error.code === "EEXIST" ? 409 : 500);
    }
  });
  await new Promise((accept, reject) => { server.once("error", reject); server.listen(portOption, "127.0.0.1", () => { server.off("error", reject); accept(); }); });

  function sample() {
    try {
      const snap = snapshot(rawOptions);
      const file = join(workDir(rawOptions), "samples.jsonl");
      const now = Date.now();
      const recent = jsonLines(file).filter((s) => tsValue(s.ts) >= now - 7 * DAY);
      recent.push(...snap.sessions.map(({ key, steps, turns, ratio, level }) => ({ ts: now, key, steps, turns, ratio, level })));
      mkdirSync(dirname(file), { recursive: true });
      const temp = `${file}.${process.pid}.tmp`;
      writeFileSync(temp, recent.map((s) => JSON.stringify(s)).join("\n") + (recent.length ? "\n" : ""), { mode: 0o600 });
      // 与 state/commands 一样，替换完整文件时不让读者看到半行。
      renameSync(temp, file);
    } catch {}
  }
  async function publish() {
    if (busySummary || closed) return busySummary;
    busySummary = (async () => {
      try {
        const snap = snapshot(rawOptions);
        const result = await publishSummary(snap.options.summaryCredPath, localSummary(snap));
        publishStatus = { ...result, error: null };
      } catch { publishStatus = { ...publishStatus, error: "摘要发布失败，稍后重试" }; }
      finally { busySummary = null; }
    })();
    return busySummary;
  }
  sample();
  sampleTimer = setInterval(sample, 30000); sampleTimer.unref();
  publishTimer = setInterval(publish, 60000); publishTimer.unref();
  void publish();
  return { port: server.address().port, sample, publish, async close() { closed = true; clearInterval(sampleTimer); clearInterval(publishTimer); await busySummary; await new Promise((done) => { server.close(done); server.closeAllConnections?.(); }); } };
}

// 共用服务只接受相同版本与配置的宿主；后启动的 web/desktop 不抢占端口。
let pluginService;
async function managedService(options) {
  const expected = identity(options);
  const port = Number(options.servicePort ?? 3491);
  let owner;
  let pending;
  let stopped = false;
  async function ensure() {
    if (owner || stopped) return;
    if (port) {
      let response;
      try { response = await fetch(`http://127.0.0.1:${port}/_handoff/health`, { signal: AbortSignal.timeout(1000), redirect: "error" }); } catch {}
      if (response) {
        let other;
        try { other = await response.json(); } catch {}
        if (other?.app === expected.app && other.version === expected.version && other.configuration === expected.configuration) return;
        throw new Error(`会话交接端口 ${port} 已由其他服务占用`);
      }
    }
    owner = await startService(options);
  }
  await ensure();
  const timer = setInterval(() => { if (!pending) pending = ensure().catch(() => {}).finally(() => { pending = null; }); }, 2000); timer.unref();
  return { async close() { stopped = true; clearInterval(timer); await pending; await owner?.close(); } };
}
export default { id: "magpie-session-handoff", async server(_ctx, options = {}) { pluginService ??= managedService(options).catch((e) => { pluginService = null; throw e; }); await pluginService; return {}; } };

// 不经过 Magpie 的本机调试入口；不打印 bearer 或凭据。
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const options = process.env.MAGPIE_HANDOFF_OPTIONS ? JSON.parse(process.env.MAGPIE_HANDOFF_OPTIONS) : {};
  const service = await startService(options);
  console.log(`会话交接 v0.3.0: http://127.0.0.1:${service.port}/`);
  for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => service.close().finally(() => process.exit(0)));
}
