// Reading the session-handoff plugin's files for the page: state.json,
// events.jsonl, samples.jsonl and the handoff documents under each
// watched working directory. Everything here is ordinary JSON/JSONL on
// disk; the gateway hooks own the writes and the page never talks to the
// gateway's API.

import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir, hostname } from "node:os";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";

import { bareModel, LEVELS, rank } from "./pressure.mjs";

export const DEFAULT_HANDOFF_DIR = ".magpie/handoffs";

export const UI_DEFAULTS = {
  enabled: true,
  models: ["gpt-6.1-sol", "gpt-6.2-sol", "gpt-6.2-astra", "gpt-6.1-astra"],
  stepsWatch: 60,
  stepsSoft: 80,
  stepsUrgent: 92,
  turnsWatch: 30,
  turnsSoft: 50,
  turnsUrgent: 70,
  contextWatch: 0.4,
  contextSoft: 0.6,
  contextUrgent: 0.85,
  modelWindows: {},
  handoffDir: DEFAULT_HANDOFF_DIR,
  language: "zh",
  statePath: "",
  debugLog: "",
  port: 3491,
  summaryEndpoint: "",
  summaryBucket: "",
  summaryAccessKey: "",
  summarySecretKey: "",
  summaryPrefix: "summaries/",
  publishMinutes: 0,
};

const AGENT_NAMES = {
  codex: "Codex",
  zcode: "ZCode",
  dsh: "DeepSeek Harness",
  "deepseek-harness": "DeepSeek Harness",
  claude: "Claude Code",
  "claude-code": "Claude Code",
  opencode: "OpenCode",
  gemini: "Gemini CLI",
  "gemini-cli": "Gemini CLI",
  qwen: "Qwen Code",
  "qwen-code": "Qwen Code",
  pi: "Pi",
  workbuddy: "WorkBuddy",
  "workbuddy-ai": "WorkBuddy",
  cursor: "Cursor",
  orca: "Orca",
  antigravity: "Antigravity",
  agy: "AGY",
  copilot: "Copilot",
  "copilot-cli": "Copilot CLI",
  opencode_review: "OpenCode Review",
};

const AGENT_MONOGRAMS = {
  codex: "CX",
  zcode: "ZC",
  dsh: "DS",
  claude: "CC",
  opencode: "OC",
  gemini: "GM",
  qwen: "QW",
  pi: "PI",
  workbuddy: "WB",
  cursor: "CU",
  orca: "OR",
  antigravity: "AG",
  agy: "AG",
  copilot: "CP",
};

export function agentName(agent) {
  const id = String(agent ?? "").trim();
  return AGENT_NAMES[id] ?? (id || "未知客户端");
}

export function agentMonogram(agent) {
  const id = String(agent ?? "").trim();
  return AGENT_MONOGRAMS[id] ?? (id ? id.slice(0, 2).toUpperCase() : "??");
}

export function machineName() {
  return process.env.MSH_MACHINE || hostname();
}

export function statePathOf(options = {}) {
  if (options.statePath) return options.statePath;
  return join(homedir(), ".config", "magpie", "plugin-work", "session-handoff", "state.json");
}

export function sidePath(options, name) {
  return join(dirname(statePathOf(options)), name);
}

export function readJSON(path, fallback) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return fallback;
  }
}

export function readState(options = {}) {
  const rows = readJSON(statePathOf(options), []);
  return Array.isArray(rows) ? rows.filter((r) => r && typeof r.key === "string") : [];
}

export function readEvents(options = {}, limit = 5000) {
  return readJSONL(sidePath(options, "events.jsonl"), limit);
}

export function readSamples(options = {}, limit = 50000) {
  return readJSONL(sidePath(options, "samples.jsonl"), limit);
}

function readJSONL(path, limit) {
  try {
    const raw = readFileSync(path, "utf8");
    const lines = raw.split("\n");
    const out = [];
    for (let i = Math.max(0, lines.length - limit); i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      try {
        const row = JSON.parse(line);
        if (row && typeof row === "object") out.push(row);
      } catch {}
    }
    return out;
  } catch {
    return [];
  }
}

// ---- options ---------------------------------------------------------------

const pickString = (v, d = "") => (typeof v === "string" ? v : d);
const pickNumber = (v, d, min, max) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d;
};
const pickBool = (v, d) => (typeof v === "boolean" ? v : d);

export function normalizeOptions(raw = {}) {
  const o = { ...UI_DEFAULTS, ...raw };
  const out = {
    enabled: pickBool(o.enabled, true),
    models: Array.isArray(o.models) ? o.models.map(String).filter(Boolean) : [...UI_DEFAULTS.models],
    stepsWatch: Math.floor(pickNumber(o.stepsWatch, 60, 1, 10000)),
    stepsSoft: Math.floor(pickNumber(o.stepsSoft, 80, 1, 10000)),
    stepsUrgent: Math.floor(pickNumber(o.stepsUrgent, 92, 1, 10000)),
    turnsWatch: Math.floor(pickNumber(o.turnsWatch, 30, 1, 10000)),
    turnsSoft: Math.floor(pickNumber(o.turnsSoft, 50, 1, 10000)),
    turnsUrgent: Math.floor(pickNumber(o.turnsUrgent, 70, 1, 10000)),
    contextWatch: pickNumber(o.contextWatch, 0.4, 0.01, 1),
    contextSoft: pickNumber(o.contextSoft, 0.6, 0.01, 1),
    contextUrgent: pickNumber(o.contextUrgent, 0.85, 0.01, 1),
    modelWindows: isObject(o.modelWindows) ? { ...o.modelWindows } : {},
    handoffDir: pickString(o.handoffDir, DEFAULT_HANDOFF_DIR).trim() || DEFAULT_HANDOFF_DIR,
    language: pickString(o.language, "zh") === "en" ? "en" : "zh",
    statePath: pickString(o.statePath, ""),
    debugLog: pickString(o.debugLog, ""),
    port: Math.floor(pickNumber(o.port, 3491, 1, 65535)),
    summaryEndpoint: pickString(o.summaryEndpoint, "").trim().replace(/\/+$/, ""),
    summaryBucket: pickString(o.summaryBucket, "").trim(),
    summaryAccessKey: pickString(o.summaryAccessKey, "").trim(),
    summarySecretKey: pickString(o.summarySecretKey, ""),
    summaryPrefix: "summaries/",
    publishMinutes: Math.floor(pickNumber(o.publishMinutes, 0, 0, 24 * 60)),
  };
  // The three thresholds are ladders: a later rung never sits under the
  // one before it, whatever a hand-edited file says.
  out.stepsSoft = Math.max(out.stepsWatch, out.stepsSoft);
  out.stepsUrgent = Math.max(out.stepsSoft, out.stepsUrgent);
  out.turnsSoft = Math.max(out.turnsWatch, out.turnsSoft);
  out.turnsUrgent = Math.max(out.turnsSoft, out.turnsUrgent);
  out.contextSoft = Math.max(out.contextWatch, out.contextSoft);
  out.contextUrgent = Math.max(out.contextSoft, out.contextUrgent);
  return out;
}

function isObject(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

export function sanitizedOptions(o) {
  const { summarySecretKey, ...rest } = normalizeOptions(o);
  return { ...rest, summarySecretKeySet: Boolean(summarySecretKey) };
}

export function readOptionsFile(path) {
  return readJSON(path, {});
}

export function writeOptionsFile(path, options) {
  writeAtomic(path, JSON.stringify(options, null, 2) + "\n");
}

export function writeAtomic(path, text) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, text);
  try {
    renameSync(tmp, path);
  } catch {
    writeFileSync(path, text);
  }
}

// ---- catalog ---------------------------------------------------------------

let catalogCache = { at: 0, key: "", value: null, error: "" };

export function gatewayBase() {
  const fromEnv = process.env.MSH_GATEWAY || process.env.MAGPIE_ADDR || "";
  let base = fromEnv || "http://127.0.0.1:3425";
  if (!/^https?:\/\//i.test(base)) base = `http://${base}`;
  base = base.replace(/^(https?:\/\/)(0\.0\.0\.0|\[::\]):/i, "$1127.0.0.1:");
  return base.replace(/\/+$/, "");
}

export async function fetchCatalog(force = false, options = {}) {
  const base = gatewayBase();
  const key = base;
  const now = Date.now();
  if (!force && catalogCache.value && catalogCache.key === key && now - catalogCache.at < 60_000) {
    return catalogCache.value;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`${base}/v1/models`, {
      signal: controller.signal,
      headers: { accept: "application/json" },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json();
    const rows = Array.isArray(body?.data) ? body.data : [];
    const providers = new Map();
    for (const m of rows) {
      const id = String(m?.id ?? "");
      if (!id) continue;
      const provider = String(m?.owned_by || id.split("/")[0] || "other");
      const row = {
        id,
        bare: bareModel(id),
        display: String(m?.display_name || id),
        context: Number(m?.context_window || m?.context_length || 0) || 0,
        type: m?.type || "",
      };
      if (!providers.has(provider)) providers.set(provider, []);
      providers.get(provider).push(row);
    }
    const value = {
      gateway: base,
      fetchedAt: now,
      providers: [...providers.entries()]
        .map(([id, models]) => ({
          id,
          models: models.sort((a, b) => a.display.localeCompare(b.display) || a.id.localeCompare(b.id)),
        }))
        .sort((a, b) => a.id.localeCompare(b.id)),
    };
    catalogCache = { at: now, key, value, error: "" };
    return value;
  } catch (e) {
    catalogCache = { ...catalogCache, key, error: String(e?.message ?? e) };
    if (catalogCache.value) return catalogCache.value;
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

export function catalogContext(catalog, model, options = {}) {
  const bare = bareModel(model);
  const fromOptions = options.modelWindows?.[bare] ?? options.modelWindows?.[model];
  if (Number.isFinite(fromOptions) && fromOptions > 0) return Number(fromOptions);
  if (catalog?.providers) {
    for (const p of catalog.providers) {
      for (const m of p.models) {
        if (m.id === model || m.bare === bare) return m.context || 0;
      }
    }
  }
  return 0;
}

export function catalogDisplay(catalog, model) {
  const bare = bareModel(model);
  if (catalog?.providers) {
    for (const p of catalog.providers) {
      for (const m of p.models) {
        if (m.id === model || m.bare === bare) return m.display;
      }
    }
  }
  return "";
}

// ---- sessions --------------------------------------------------------------

export function nowStart() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function clamp(n, lo, hi) {
  return Math.min(hi, Math.max(lo, n));
}

export function sessionViews({ rows, options, events = [], samples = [], catalog = null, docs = [] }) {
  const o = normalizeOptions(options);
  const today = nowStart();
  const eventByKey = new Map();
  const sampleByKey = new Map();
  for (const e of events) {
    if (!e?.key) continue;
    if (!eventByKey.has(e.key)) eventByKey.set(e.key, []);
    eventByKey.get(e.key).push(e);
  }
  for (const s of samples) {
    if (!s?.key) continue;
    if (!sampleByKey.has(s.key)) sampleByKey.set(s.key, []);
    sampleByKey.get(s.key).push(s);
  }
  const docsByCwd = new Map();
  for (const d of docs) {
    const k = normalizePath(d.cwd);
    if (!docsByCwd.has(k)) docsByCwd.set(k, []);
    docsByCwd.get(k).push(d);
  }

  return rows.map((row) => {
    const model = bareModel(row.modelId || row.model || "");
    const windowSize = catalogContext(catalog, row.modelId || row.model || "", o);
    const ratio =
      Number.isFinite(row.ratio) && row.ratio >= 0
        ? row.ratio
        : windowSize > 0 && Number(row.lastInputTokens) > 0
          ? Number(row.lastInputTokens) / windowSize
          : 0;
    const stepsLevel = grade(Number(row.steps || 0), o.stepsWatch, o.stepsSoft, o.stepsUrgent);
    const turnsLevel = grade(Number(row.turns || 0), o.turnsWatch, o.turnsSoft, o.turnsUrgent);
    const contextLevel = ratio > 0 ? grade(ratio, o.contextWatch, o.contextSoft, o.contextUrgent) : "low";
    const level = worstLevel(stepsLevel, turnsLevel, contextLevel);
    const evs = eventByKey.get(row.key) ?? [];
    const injects = evs.filter((e) => e.kind === "inject" || e.kind === "force");
    const todayInjects = injects.filter((e) => Number(e.ts) >= today).length;
    const keySamples = sampleByKey.get(row.key) ?? [];
    if (keySamples.length === 0 && Array.isArray(row.samples)) {
      for (const s of row.samples) keySamples.push(s);
    }
    keySamples.sort((x, y) => Number(x.at ?? x.ts ?? 0) - Number(y.at ?? y.ts ?? 0));
    const cwd = String(row.cwd ?? "");
    const cwdDocs = docsByCwd.get(normalizePath(cwd)) ?? [];
    const lastEvent = evs.length ? Math.max(...evs.map((e) => Number(e.ts) || 0)) : 0;
    const updatedAt = Number(row.updatedAt || row.lastSeenAt || lastEvent || row.createdAt || 0);
    const status = row.status === "muted" || row.status === "handled" ? row.status : "active";
    const title = String(row.title || "").trim() || "未命名会话";
    const score = rank(level) * 1e12 + clamp(ratio, 0, 2) * 1e9 + Number(row.steps || 0) * 1e5;
    return {
      key: row.key,
      base: row.base || "",
      title,
      agent: row.agent || "",
      client: agentName(row.agent),
      monogram: agentMonogram(row.agent),
      model,
      modelId: row.modelId || row.model || "",
      modelName: catalogDisplay(catalog, row.modelId || row.model || "") || model || "未知模型",
      cwd,
      cwdShort: shortPath(cwd),
      cwdDisplay: displayPath(cwd),
      turns: Number(row.turns || 0),
      steps: Number(row.steps || 0),
      lastInputTokens: Number(row.lastInputTokens || 0),
      window: windowSize,
      ratio,
      pct: Math.round(ratio * 1000) / 10,
      level,
      levelRank: rank(level),
      levels: { steps: stepsLevel, turns: turnsLevel, context: contextLevel },
      status,
      force: row.force === true,
      lastInjectedRank: Number(row.lastInjectedRank || 0),
      createdAt: Number(row.createdAt || 0),
      updatedAt,
      todayReminders: todayInjects,
      reminders: injects.length,
      sampleCount: keySamples.length,
      docs: cwdDocs.length,
      score,
    };
  });
}

function grade(value, watch, soft, urgent) {
  if (value >= urgent) return "urgent";
  if (value >= soft) return "recommended";
  if (value >= watch) return "watch";
  return "low";
}

function worstLevel(...levels) {
  let out = "low";
  for (const level of levels) if (rank(level) > rank(out)) out = level;
  return out;
}

export function sortSessions(list) {
  return [...list].sort(
    (a, b) =>
      b.score - a.score ||
      b.updatedAt - a.updatedAt ||
      a.title.localeCompare(b.title),
  );
}

export function filterSessions(list, { q = "", status = "", level = "" } = {}) {
  const needle = String(q ?? "").trim().toLowerCase();
  return list.filter((s) => {
    if (status && s.status !== status) return false;
    if (level && s.level !== level) return false;
    if (!needle) return true;
    return [s.title, s.client, s.modelName, s.model, s.cwd, s.key]
      .join(" ")
      .toLowerCase()
      .includes(needle);
  });
}

export function overviewView({ sessions, events = [], docs = [], options, machine, catalog = null, enabled = true }) {
  const today = nowStart();
  const levels = { low: 0, watch: 0, recommended: 0, urgent: 0 };
  const clients = new Map();
  const active = sessions.filter((s) => s.status === "active");
  for (const s of active) {
    levels[s.level] = (levels[s.level] ?? 0) + 1;
    const name = s.client;
    clients.set(name, (clients.get(name) ?? 0) + 1);
  }
  const todayReminders = events.filter(
    (e) => Number(e.ts) >= today && (e.kind === "inject" || e.kind === "force"),
  ).length;
  const todayHandoffs = docs.filter((d) => Number(d.mtime) >= today).length;
  const top = sortSessions(active).slice(0, 6);
  const recent = docs
    .filter((d) => d.mtime > 0)
    .sort((a, b) => b.mtime - a.mtime)[0] ?? null;
  return {
    machine,
    enabled,
    activeSessions: active.length,
    totalSessions: sessions.length,
    todayReminders,
    todayHandoffs,
    levels,
    clients: [...clients.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    top,
    recentHandoff: recent
      ? {
          name: recent.name,
          path: recent.path,
          displayPath: displayPath(recent.path),
          cwd: recent.cwd,
          cwdDisplay: displayPath(recent.cwd),
          folder: basename(recent.cwd || ""),
          mtime: recent.mtime,
          size: recent.size,
        }
      : null,
    lastActivity: sessions.length ? Math.max(...sessions.map((s) => s.updatedAt)) : 0,
    catalogAt: catalog?.fetchedAt ?? 0,
    levelsOrder: LEVELS,
  };
}

export function sessionDetail({ session, events = [], samples = [], docs = [] }) {
  const evs = events
    .filter((e) => e?.key === session.key)
    .sort((a, b) => Number(b.ts || 0) - Number(a.ts || 0));
  const ss = samples
    .filter((s) => s?.key === session.key)
    .map((s) => ({
      ts: Number(s.ts ?? s.at ?? 0),
      steps: Number(s.steps ?? 0),
      turns: Number(s.turns ?? 0),
      ratio: Number(s.ratio ?? 0),
      level: s.level || "low",
    }))
    .filter((s) => s.ts > 0)
    .sort((a, b) => a.ts - b.ts);
  if (ss.length === 0 && Array.isArray(session.samples)) {
    for (const s of session.samples) ss.push({ ...s, ts: Number(s.ts ?? s.at ?? 0) });
  }
  const cwdDocs = docs
    .filter((d) => normalizePath(d.cwd) === normalizePath(session.cwd))
    .sort((a, b) => b.mtime - a.mtime);
  return {
    session,
    samples: ss.slice(-400),
    events: evs.slice(0, 100),
    docs: cwdDocs,
  };
}

// ---- documents -------------------------------------------------------------

export function normalizePath(p) {
  return String(p || "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
}

// displayPath hides a fixture root (and, in production, nothing) from the
// screen. It is only a display string; reads still use the real path.
export function displayPath(p) {
  const root = process.env.MSH_DISPLAY_ROOT;
  if (!root || !p) return p;
  const norm = (x) => String(x || "").replace(/\\/g, "/").replace(/\/+$/, "");
  const base = norm(root);
  const full = norm(p);
  if (full === base) return "~";
  if (full.startsWith(base + "/")) return "~" + full.slice(base.length);
  return p;
}

export function shortPath(p) {
  if (!p) return "";
  const parts = String(p).split(/[\\/]/).filter(Boolean);
  if (parts.length <= 2) return String(p);
  return "…/" + parts.slice(-2).join("/");
}

function handoffDirFor(cwd, options) {
  const dir = options.handoffDir || DEFAULT_HANDOFF_DIR;
  return isAbsolute(dir) ? dir : resolve(cwd, dir);
}

export function readKnownCwds(options) {
  const list = readJSON(sidePath(options, "cwds.json"), []);
  return Array.isArray(list) ? list.filter((x) => typeof x === "string" && x) : [];
}

export function scanDocs(rows, options) {
  const o = normalizeOptions(options);
  const cwds = [...new Set([
    ...rows.map((r) => String(r.cwd || "").trim()).filter(Boolean),
    ...readKnownCwds(o),
  ])];
  const seen = new Set();
  const out = [];
  for (const cwd of cwds) {
    if (!existsSync(cwd)) continue;
    const dir = handoffDirFor(cwd, o);
    let names = [];
    try {
      names = readdirSync(dir, { withFileTypes: true })
        .filter((d) => d.isFile() && /\.md$/i.test(d.name) && !d.name.startsWith("."))
        .map((d) => d.name);
    } catch {
      continue;
    }
    for (const name of names) {
      const full = resolve(dir, name);
      try {
        const st = statSync(full);
        const real = realpathSync(full);
        if (seen.has(real)) continue;
        seen.add(real);
        out.push({
          path: full,
          name,
          cwd,
          dir,
          size: st.size,
          mtime: st.mtimeMs,
        });
      } catch {}
    }
  }
  return out.sort((a, b) => b.mtime - a.mtime || a.name.localeCompare(b.name));
}

export function readDoc(rows, options, requested) {
  const o = normalizeOptions(options);
  const target = resolve(String(requested || ""));
  const cwds = [...new Set([
    ...rows.map((r) => String(r.cwd || "").trim()).filter(Boolean),
    ...readKnownCwds(o),
  ])];
  const allowed = cwds.map((cwd) => {
    try {
      return realpathSync(handoffDirFor(cwd, o));
    } catch {
      return handoffDirFor(cwd, o);
    }
  });
  let real;
  try {
    real = realpathSync(target);
  } catch {
    return null;
  }
  if (!allowed.some((dir) => real === dir || real.startsWith(dir + sep))) return null;
  try {
    const st = statSync(real);
    if (!st.isFile() || st.size > 2 * 1024 * 1024) return null;
    return { path: target, name: basename(target), text: readFileSync(real, "utf8"), size: st.size, mtime: st.mtimeMs };
  } catch {
    return null;
  }
}

// ---- summary for other machines --------------------------------------------

export function buildLocalSummary({ sessions, docs, events, options, machine }) {
  const o = normalizeOptions(options);
  const active = sessions.filter((s) => s.status === "active");
  const levels = { low: 0, watch: 0, recommended: 0, urgent: 0 };
  for (const s of active) levels[s.level] = (levels[s.level] ?? 0) + 1;
  const top = sortSessions(active).slice(0, 3).map((s) => ({
    title: s.title,
    client: s.client,
    model: s.modelName,
    level: s.level,
    ratio: Math.round(s.ratio * 1000) / 1000,
    steps: s.steps,
    folder: basename(s.cwd || ""),
    updatedAt: s.updatedAt,
  }));
  const today = nowStart();
  return {
    schema: 1,
    machine,
    updatedAt: Date.now(),
    language: o.language,
    activeSessions: active.length,
    totalSessions: sessions.length,
    levels,
    todayReminders: events.filter(
      (e) => Number(e.ts) >= today && (e.kind === "inject" || e.kind === "force"),
    ).length,
    todayHandoffs: docs.filter((d) => Number(d.mtime) >= today).length,
    top,
  };
}

export function summaryForCard(summary, { local = false } = {}) {
  if (!summary || typeof summary !== "object") return null;
  const levels = summary.levels && typeof summary.levels === "object" ? summary.levels : {};
  return {
    machine: String(summary.machine || "未知机器"),
    updatedAt: Number(summary.updatedAt || 0),
    activeSessions: Number(summary.activeSessions || 0),
    totalSessions: Number(summary.totalSessions || 0),
    levels: {
      low: Number(levels.low || 0),
      watch: Number(levels.watch || 0),
      recommended: Number(levels.recommended || 0),
      urgent: Number(levels.urgent || 0),
    },
    todayReminders: Number(summary.todayReminders || 0),
    todayHandoffs: Number(summary.todayHandoffs || 0),
    top: Array.isArray(summary.top) ? summary.top.slice(0, 3) : [],
    local,
  };
}
