// v0.5：触发只读本次请求的 assistant 历史条数；其他指标只展示。
export const LEVELS = ["low", "watch", "recommended", "urgent"];
export const rank = (level) => LEVELS.indexOf(level);
export const WATCHED_MODELS = ["gpt-6.1-sol", "gpt-6.2-sol", "gpt-6.2-astra", "gpt-6.1-astra"];
export const DEFAULTS = {
  enabled: true, models: WATCHED_MODELS,
  replyThreshold: 85, autoCompact: true, maxCompactions: 3, keepRecent: 6,
  compactModel: "auto/deepseek-v4.1-flash-1017", compactAttempts: 2,
  compactTimeoutMs: 12000, gatewayTimeoutMs: 30000,
  modelWindows: Object.fromEntries(WATCHED_MODELS.map((model) => [model, 1050000])),
  handoffDir: ".magpie/handoffs", language: "zh", statePath: "", debugLog: "",
};
const integer = (value, fallback, min, max) => Number.isFinite(Number(value))
  ? Math.min(max, Math.max(min, Math.floor(Number(value)))) : fallback;

export function resolveOptions(raw = {}) {
  const o = { ...DEFAULTS, modelWindows: { ...DEFAULTS.modelWindows } };
  for (const key of ["enabled", "autoCompact"]) if (typeof raw[key] === "boolean") o[key] = raw[key];
  if (Array.isArray(raw.models)) o.models = raw.models.map(String).filter(Boolean);
  o.replyThreshold = integer(raw.replyThreshold, 85, 2, 99);
  o.maxCompactions = integer(raw.maxCompactions, 3, 1, 100);
  o.keepRecent = integer(raw.keepRecent, 6, 1, o.replyThreshold - 1);
  // 两次尝试最多 24 秒，为 30 秒宿主预算留下落盘与交接余量。
  o.compactAttempts = 2;
  o.compactTimeoutMs = integer(raw.compactTimeoutMs, 12000, 50, 12000);
  for (const key of ["handoffDir", "language", "statePath", "debugLog", "compactModel"])
    if (typeof raw[key] === "string" && (raw[key].trim() || ["statePath", "debugLog"].includes(key))) o[key] = raw[key].trim();
  if (raw.modelWindows && typeof raw.modelWindows === "object") o.modelWindows = { ...o.modelWindows, ...raw.modelWindows };
  return o;
}

export function bareModel(model) {
  const raw = String(model ?? "").replace(/^magpie\//, "");
  return raw.includes("/") ? raw.slice(raw.indexOf("/") + 1) : raw;
}

export function modelWatched(model, o) {
  const raw = String(model ?? "").replace(/^magpie\//, "");
  const bare = bareModel(raw);
  // 即使旧配置含供应商通配符，监测也只限主人指定的四个模型。
  return WATCHED_MODELS.includes(bare) && o.models.some((entry) => entry.endsWith("*")
    ? raw.startsWith(entry.slice(0, -1)) || bare.startsWith(entry.slice(0, -1))
    : entry === raw || entry === bare);
}

export function decideAction(state, o) {
  if (state.status === "handedoff" || Number(state.replies ?? 0) < o.replyThreshold) return "none";
  if (Number(state.compactions ?? 0) >= o.maxCompactions && !state.neverHandoff) return "handoff";
  return o.autoCompact ? "compact" : "none";
}

export function assess(state, o) {
  const window = Number(o.modelWindows[state.model] ?? 0);
  const ratio = window > 0 ? Number(state.lastInputTokens || 0) / window : 0;
  const action = decideAction(state, o);
  return { level: state.status === "handedoff" || action === "handoff" ? "urgent" : action === "compact" ? "recommended" : "low", ratio, window, action };
}
