// The page's local service: the five views' data, the actions that
// change a session's state, the model catalog read from the gateway on
// loopback, and the summaries/ objects shared through an S3-compatible
// bucket. It binds 127.0.0.1 only, and talks to Magpie's page through
// plain JSON — never through an API key.
//
// Magpie's page service contract (docs/subsystems/plugin-runtime.md):
// the desktop window opens http://127.0.0.1:<port>; `magpie web` proxies
// it under the page's token and sends Origin: null. So: no cookies, no
// cross-site origins, and a CSP that names the concrete page origin.

import { createServer } from "node:http";
import { appendFileSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  agentName,
  buildLocalSummary,
  fetchCatalog,
  gatewayBase,
  machineName,
  normalizeOptions,
  nowStart,
  overviewView,
  readDoc,
  readEvents,
  readOptionsFile,
  readSamples,
  readState,
  sanitizedOptions,
  scanDocs,
  sessionDetail,
  sessionViews,
  filterSessions,
  sidePath,
  sortSessions,
  statePathOf,
  summaryForCard,
  displayPath,
  writeAtomic,
  writeOptionsFile,
} from "./store.mjs";
import { publishSummaryObject, readSummaries, summaryConfig, testSummaryStorage } from "./summary.mjs";

const ROOT = dirname(fileURLToPath(import.meta.url));
const PAGE_DIR = join(ROOT, "page");
const VERSION = readVersion();

const STATIC_FILES = new Map([
  ["/", ["ui.html", "text/html; charset=utf-8"]],
  ["/index.html", ["ui.html", "text/html; charset=utf-8"]],
  ["/ui.html", ["ui.html", "text/html; charset=utf-8"]],
  ["/ui.css", ["ui.css", "text/css; charset=utf-8"]],
  ["/ui.js", ["ui.js", "text/javascript; charset=utf-8"]],
  ["/bridge.js", ["bridge.js", "text/javascript; charset=utf-8"]],
  ["/icon.svg", ["icon.svg", "image/svg+xml"]],
]);

function readVersion() {
  try {
    return JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version || "0.0.0";
  } catch {
    return "0.0.0";
  }
}

function optionsFilePath(options) {
  return process.env.MSH_OPTIONS_PATH || join(dirname(sidePath(options, "state.json")), "ui-options.json");
}

function mergeRuntime(raw, standalone) {
  const base = { ...raw };
  if (standalone) {
    const file = readOptionsFile(optionsFilePath(base));
    // The file is the user's settings; where this process keeps state,
    // its log and its listener stays the caller's (env/test) choice.
    return normalizeOptions({
      ...base,
      ...file,
      statePath: base.statePath || file.statePath,
      debugLog: base.debugLog || file.debugLog,
      port: base.port || file.port,
    });
  }
  return normalizeOptions(base);
}

function json(res, code, value, extra = {}) {
  const body = JSON.stringify(value);
  res.writeHead(code, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "content-length": Buffer.byteLength(body),
    ...extra,
  });
  res.end(body);
}

function readBody(req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error("body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8");
      if (!text) return resolve({});
      try {
        resolve(JSON.parse(text));
      } catch {
        reject(new Error("invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

function originAllowed(req, uiOrigin) {
  const origin = req.headers.origin;
  if (!origin) return true; // a navigation, or Magpie's desktop frame
  if (origin === "null") return true; // Magpie's sandboxed frame
  const host = req.headers.host || "";
  const self = `http://${host}`;
  const selfTls = `https://${host}`;
  return origin === self || origin === selfTls || origin === uiOrigin;
}

// A sandboxed Magpie frame has an opaque origin, so every fetch it makes
// arrives with Origin: null and needs CORS. The desktop window and
// magpie web both run the page this way; a plain loopback tab needs none.
function corsFor(req) {
  const origin = req.headers.origin;
  if (!origin) return {};
  const host = req.headers.host || "";
  const allowed = origin === "null" || origin === `http://${host}` || origin === `https://${host}`;
  if (!allowed) return {};
  return {
    "access-control-allow-origin": origin === "null" ? "null" : origin,
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type",
    "access-control-max-age": "600",
    vary: "Origin",
  };
}

function cspFor(req, uiOrigin) {
  const host = req.headers.host || "127.0.0.1";
  const self = `http://${host}`;
  const extra = uiOrigin && /^https?:\/\//.test(uiOrigin) ? ` ${uiOrigin}` : "";
  return [
    `default-src 'self'${extra}`,
    `script-src 'self'${extra}`,
    `style-src 'self' 'unsafe-inline'${extra}`,
    `img-src 'self' data:${extra}`,
    `connect-src 'self'${extra}`,
    `font-src 'self' data:${extra}`,
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
}

function sendStatic(req, res, pathname, uiOrigin = "") {
  const hit = STATIC_FILES.get(pathname);
  if (!hit) return false;
  const [name, type] = hit;
  try {
    const file = join(PAGE_DIR, name);
    const st = statSync(file);
    if (!st.isFile()) return false;
    const body = readFileSync(file);
    res.writeHead(200, {
      "content-type": type,
      "content-length": body.length,
      "cache-control": "no-cache",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      "content-security-policy": cspFor(req, uiOrigin),
    });
    if (req.method === "HEAD") {
      res.end();
      return true;
    }
    res.end(body);
    return true;
  } catch {
    return false;
  }
}

export function createService(rawOptions = {}, admin = null, env = {}) {
  const standalone = Boolean(env.standalone ?? !admin);
  let options = mergeRuntime(rawOptions, standalone);
  let startedAt = Date.now();
  let remoteCache = { at: 0, value: null };
  let publishTimer = null;

  if (admin?.adminInit) {
    try {
      admin.adminInit(options);
    } catch {}
  }

  const docsCache = { at: 0, rowsKey: "", value: [] };
  function docsNow(rows) {
    const key = rows.map((r) => `${r.key}|${r.cwd}|${r.updatedAt}`).join("\n");
    if (docsCache.at && docsCache.rowsKey === key && Date.now() - docsCache.at < 4000) return docsCache.value;
    const value = scanDocs(rows, options);
    docsCache.at = Date.now();
    docsCache.rowsKey = key;
    docsCache.value = value;
    return value;
  }

  async function safeCatalog() {
    try {
      return await fetchCatalog(false, options);
    } catch {
      return null;
    }
  }

  function currentRows() {
    return readState(options);
  }

  function currentSessions({ catalog = null, docs = [], events = [], samples = [] } = {}) {
    return sortSessions(sessionViews({ rows: currentRows(), options, events, samples, catalog, docs }));
  }

  function summaryObject() {
    const rows = currentRows();
    const events = readEvents(options, 20000);
    const docs = docsNow(rows);
    const catalog = null;
    const sessions = sortSessions(sessionViews({ rows, options, events, samples: [], catalog, docs }));
    return buildLocalSummary({ sessions, docs, events, options, machine: machineName() });
  }

  function fileAction(key, action) {
    const rows = currentRows();
    const row = rows.find((r) => r.key === key);
    if (!row) return { ok: false, error: "unknown session" };
    const now = Date.now();
    switch (action) {
      case "force":
        if (row.status === "muted" || row.status === "handled") return { ok: false, error: "session is not active" };
        row.force = true;
        row.forceAt = now;
        break;
      case "mute":
        row.status = "muted";
        row.force = false;
        row.mutedAt = now;
        break;
      case "handled":
        row.status = "handled";
        row.force = false;
        row.handledAt = now;
        break;
      case "resume":
      case "unmute":
      case "unhandle":
        row.status = "active";
        row.resumedAt = now;
        break;
      default:
        return { ok: false, error: "unknown action" };
    }
    row.updatedAt = now;
    writeAtomic(statePathOf(options), JSON.stringify(rows));
    try {
      const line = JSON.stringify({
        ts: now,
        key,
        level: row.level || "low",
        steps: row.steps || 0,
        turns: row.turns || 0,
        ratio: row.ratio || 0,
        kind: action,
      });
      appendFileSync(sidePath(options, "events.jsonl"), line + "\n");
    } catch {}
    return { ok: true, key, action, status: row.status || "active", force: row.force === true };
  }

  const server = createServer(async (req, res) => {
    const started = Date.now();
    try {
      const url = new URL(req.url || "/", `http://${req.headers.host || "127.0.0.1"}`);
      const pathname = url.pathname;
      const uiOrigin = url.searchParams.get("uiOrigin") || "";

      if (!originAllowed(req, uiOrigin)) {
        return json(res, 403, { error: "this service only answers its own page" });
      }
      for (const [k, v] of Object.entries(corsFor(req))) res.setHeader(k, v);
      if (req.method === "OPTIONS") {
        res.writeHead(204);
        return res.end();
      }

      if (req.method === "GET" || req.method === "HEAD") {
        if (pathname === "/health" || pathname === "/api/health") {
          return json(res, 200, {
            ok: true,
            version: VERSION,
            machine: machineName(),
            port: options.port,
            mode: standalone ? "standalone" : "magpie",
            state: "ok",
            uptime: Math.round((Date.now() - startedAt) / 1000),
          });
        }
        if (pathname === "/api/options") {
          return json(res, 200, {
            ...sanitizedOptions(options),
            mode: standalone ? "standalone" : "magpie",
            gateway: gatewayBase(),
          });
        }
        if (pathname === "/api/catalog") {
          try {
            const catalog = await fetchCatalog(url.searchParams.get("force") === "1", options);
            return json(res, 200, catalog);
          } catch (e) {
            return json(res, 200, { gateway: gatewayBase(), providers: [], fetchedAt: 0, error: String(e?.message ?? e) });
          }
        }
        if (pathname === "/api/overview") {
          const rows = currentRows();
          const events = readEvents(options, 20000);
          const samples = readSamples(options, 50000);
          const catalog = await safeCatalog();
          const docs = docsNow(rows);
          const sessions = sessionViews({ rows, options, events, samples, catalog, docs });
          return json(res, 200, overviewView({
            sessions,
            events,
            docs,
            options,
            machine: machineName(),
            catalog,
            enabled: options.enabled,
          }));
        }
        if (pathname === "/api/sessions") {
          const offset = clampInt(url.searchParams.get("offset"), 0, 100000, 0);
          const limit = clampInt(url.searchParams.get("limit"), 1, 100, 20);
          const q = url.searchParams.get("q") || "";
          const status = url.searchParams.get("status") || "";
          const level = url.searchParams.get("level") || "";
          const rows = currentRows();
          const events = readEvents(options, 20000);
          const samples = readSamples(options, 50000);
          const catalog = await safeCatalog();
          const docs = docsNow(rows);
          const all = filterSessions(sessionViews({ rows, options, events, samples, catalog, docs }), { q, status, level });
          const sorted = sortSessions(all);
          const page = sorted.slice(offset, offset + limit);
          return json(res, 200, {
            sessions: page,
            total: sorted.length,
            offset,
            nextOffset: offset + page.length < sorted.length ? offset + page.length : null,
            updatedAt: Date.now(),
          });
        }
        if (pathname === "/api/session") {
          const key = url.searchParams.get("key") || "";
          const rows = currentRows();
          const events = readEvents(options, 20000);
          const samples = readSamples(options, 50000);
          const catalog = await safeCatalog();
          const docs = docsNow(rows);
          const all = sessionViews({ rows, options, events, samples, catalog, docs });
          const row = all.find((r) => r.key === key);
          if (!row) return json(res, 404, { error: "unknown session" });
          return json(res, 200, sessionDetail({ session: row, events, samples, docs }));
        }
        if (pathname === "/api/docs") {
          const offset = clampInt(url.searchParams.get("offset"), 0, 100000, 0);
          const limit = clampInt(url.searchParams.get("limit"), 1, 100, 20);
          const q = String(url.searchParams.get("q") || "").trim().toLowerCase();
          const rows = currentRows();
          const docs = docsNow(rows)
            .filter((d) => !q || `${d.name} ${d.cwd}`.toLowerCase().includes(q))
            .map((d) => ({
              path: d.path,
              displayPath: displayPath(d.path),
              name: d.name,
              cwd: d.cwd,
              cwdDisplay: displayPath(d.cwd),
              folder: basename(d.cwd || ""),
              size: d.size,
              mtime: d.mtime,
            }));
          const page = docs.slice(offset, offset + limit);
          return json(res, 200, {
            docs: page,
            total: docs.length,
            offset,
            nextOffset: offset + page.length < docs.length ? offset + page.length : null,
          });
        }
        if (pathname === "/api/doc") {
          const rows = currentRows();
          const doc = readDoc(rows, options, url.searchParams.get("path") || "");
          if (!doc) return json(res, 404, { error: "document not found or outside the handoff folders" });
          return json(res, 200, { ...doc, displayPath: displayPath(doc.path) });
        }
        if (pathname === "/api/machines") {
          const local = summaryObject();
          const cfg = summaryConfig(options);
          if (!cfg.configured) {
            return json(res, 200, { configured: false, local: summaryForCard(local, { local: true }), remote: [], errors: [] });
          }
          if (!url.searchParams.get("force") && remoteCache.value && Date.now() - remoteCache.at < 30_000) {
            return json(res, 200, { ...remoteCache.value, local: summaryForCard(local, { local: true }) });
          }
          const got = await readSummaries(cfg);
          const remote = got.summaries
            .filter((s) => String(s.machine || "") !== machineName())
            .map((s) => summaryForCard(s, { local: false }))
            .filter(Boolean);
          const value = { configured: true, remote, errors: got.errors, fetchedAt: Date.now() };
          remoteCache = { at: Date.now(), value };
          return json(res, 200, { ...value, local: summaryForCard(local, { local: true }) });
        }
        if (pathname === "/api/version") return json(res, 200, { version: VERSION });
      }

      if (req.method === "POST") {
        if (pathname === "/api/options") {
          const body = await readBody(req);
          const nextRaw = { ...options, ...(body && typeof body === "object" ? body : {}) };
          if (!nextRaw.summarySecretKey) nextRaw.summarySecretKey = options.summarySecretKey;
          const next = normalizeOptions(nextRaw);
          next.statePath = options.statePath;
          next.debugLog = options.debugLog;
          next.port = options.port;
          options = next;
          if (standalone) writeOptionsFile(optionsFilePath(next), options);
          if (admin?.adminInit) {
            try {
              admin.adminInit(options);
            } catch {}
          }
          schedulePublish();
          return json(res, 200, { ...sanitizedOptions(options), mode: standalone ? "standalone" : "magpie", saved: true });
        }
        if (pathname === "/api/action") {
          const body = await readBody(req);
          const key = String(body?.key || "");
          const action = String(body?.action || "");
          if (!key || !["force", "mute", "handled", "resume", "unmute", "unhandle"].includes(action)) {
            return json(res, 400, { error: "key and a known action are required" });
          }
          const result = admin?.adminAction ? admin.adminAction(key, action, options) : fileAction(key, action);
          return json(res, result?.ok ? 200 : 400, result);
        }
        if (pathname === "/api/summary/publish") {
          const cfg = summaryConfig(options);
          if (!cfg.configured) return json(res, 400, { error: "summary storage is not configured" });
          const summary = summaryObject();
          const key = await publishSummaryObject(cfg, machineName(), summary);
          remoteCache = { at: 0, value: null };
          return json(res, 200, { ok: true, key, machine: machineName(), updatedAt: summary.updatedAt });
        }
        if (pathname === "/api/summary/test") {
          const cfg = summaryConfig(options);
          if (!cfg.configured) return json(res, 400, { error: "summary storage is not configured" });
          try {
            const got = await testSummaryStorage(cfg);
            return json(res, 200, got);
          } catch (e) {
            return json(res, 400, { error: String(e?.message ?? e) });
          }
        }
      }

      if (sendStatic(req, res, pathname, uiOrigin)) return;
      if (pathname.startsWith("/api/")) return json(res, 404, { error: "not found" });
      if (req.method === "GET" && !extname(pathname)) {
        // A relative navigation that lost its trailing slash: send the
        // page, whose relative asset URLs then resolve from the root.
        const hit = STATIC_FILES.get("/");
        if (hit) return sendStatic(req, res, "/", uiOrigin);
      }
      json(res, 404, { error: "not found" });
    } catch (e) {
      json(res, 500, { error: String(e?.message ?? e) });
    } finally {
      if (process.env.MSH_HTTP_LOG) {
        console.error(`[session-handoff] ${req.method} ${req.url} ${Date.now() - started}ms`);
      }
    }
  });

  function schedulePublish() {
    if (publishTimer) clearInterval(publishTimer);
    publishTimer = null;
    if (!options.publishMinutes || options.publishMinutes <= 0) return;
    const every = Math.max(60_000, options.publishMinutes * 60_000);
    publishTimer = setInterval(() => {
      const cfg = summaryConfig(options);
      if (!cfg.configured) return;
      publishSummaryObject(cfg, machineName(), summaryObject()).catch(() => {});
    }, every);
    publishTimer.unref?.();
  }

  function listen(port = options.port, host = "127.0.0.1") {
    options.port = port;
    return new Promise((resolve, reject) => {
      const onError = (err) => {
        server.off("listening", onListening);
        reject(err);
      };
      const onListening = () => {
        server.off("error", onError);
        startedAt = Date.now();
        const actual = server.address()?.port || port;
        options.port = actual;
        schedulePublish();
        resolve({ server, port: actual, host });
      };
      server.once("error", onError);
      server.once("listening", onListening);
      server.listen(port, host);
    });
  }

  function close() {
    if (publishTimer) clearInterval(publishTimer);
    return new Promise((resolve) => server.close(resolve));
  }

  return {
    server,
    listen,
    close,
    get options() {
      return options;
    },
    setOptions(next) {
      options = normalizeOptions({ ...options, ...next });
      if (admin?.adminInit) {
        try {
          admin.adminInit(options);
        } catch {}
      }
      schedulePublish();
    },
  };
}

function clampInt(v, lo, hi, d) {
  const n = Number(v);
  if (!Number.isFinite(n)) return d;
  return Math.min(hi, Math.max(lo, Math.floor(n)));
}

export async function startService(rawOptions = {}, admin = null, env = {}) {
  const svc = createService(rawOptions, admin, env);
  const port = Number(process.env.MSH_PORT || svc.options.port || 3491);
  await svc.listen(port, "127.0.0.1");
  console.error(`[session-handoff] page service on http://127.0.0.1:${port} (${admin ? "magpie" : "standalone"})`);
  return svc;
}

// Kept for the standalone tools and tests: a service on its own, reading
// the state and options paths the env names.
export { agentName, nowStart, summaryForCard };
