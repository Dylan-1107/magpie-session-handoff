// Pressure model, ported from dsh-handoff-session (BlueOcean3214, MIT):
// three independent metrics — user turns, steps (requests), and context
// ratio — each graded against watch / soft / urgent thresholds; the
// conversation's level is the worst of the three. Context thresholds are
// ratios of the current model's own window, so a 500k model and a 1M
// model are each reminded against their own size.
//
// The step thresholds here are scaled for a gateway: the relays this
// plugin was built for cap a session at ~100 requests, so the defaults
// (60 / 80 / 92) leave room for the handoff itself before the cap hits.

export const LEVELS = ["low", "watch", "recommended", "urgent"];
export const rank = (level) => LEVELS.indexOf(level);

export const DEFAULTS = {
  enabled: true,
  // Only these models are watched at all. A model matches when it equals
  // an entry, or when the entry ends in "*" and the model starts with it.
  // Everything else passes through untouched.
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
  // Context window per model, for the ratio. A model with no entry gets
  // no context grading (turns and steps still apply).
  modelWindows: {
    "gpt-6.1-sol": 1050000,
    "gpt-6.2-sol": 1050000,
    "gpt-6.2-astra": 1050000,
    "gpt-6.1-astra": 1050000,
  },
  handoffDir: ".magpie/handoffs",
  language: "zh",
  statePath: "",
  debugLog: "",
  port: 3496,
  summary: { endpoint: '', bucket: '', accessKey: '', secretKey: '' },
};

const finite = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
const clamp01 = (v) => Math.min(1, Math.max(0, v));

export function resolveOptions(raw = {}) {
  const o = { ...DEFAULTS };
  if (typeof raw.enabled === "boolean") o.enabled = raw.enabled;
  if (Array.isArray(raw.models)) o.models = raw.models.map((m) => String(m)).filter(Boolean);
  for (const k of ["stepsWatch", "stepsSoft", "stepsUrgent", "turnsWatch", "turnsSoft", "turnsUrgent"])
    o[k] = Math.max(0, Math.floor(finite(raw[k], DEFAULTS[k])));
  o.contextWatch = clamp01(finite(raw.contextWatch, DEFAULTS.contextWatch));
  o.contextSoft = clamp01(Math.max(o.contextWatch, finite(raw.contextSoft, DEFAULTS.contextSoft)));
  o.contextUrgent = clamp01(Math.max(o.contextSoft, finite(raw.contextUrgent, DEFAULTS.contextUrgent)));
  if (raw.modelWindows && typeof raw.modelWindows === "object") {
    o.modelWindows = { ...DEFAULTS.modelWindows };
    for (const [k, v] of Object.entries(raw.modelWindows)) {
      const n = finite(v, 0);
      if (n > 0) o.modelWindows[k] = n;
      else delete o.modelWindows[k];
    }
  }
  if (typeof raw.handoffDir === "string" && raw.handoffDir.trim()) o.handoffDir = raw.handoffDir.trim();
  if (typeof raw.language === "string" && raw.language.trim()) o.language = raw.language.trim();
  if (typeof raw.statePath === "string") o.statePath = raw.statePath;
  if (typeof raw.debugLog === "string") o.debugLog = raw.debugLog;
  if (Number.isInteger(raw.port) && raw.port >= 0 && raw.port <= 65535) o.port = raw.port;
  if (typeof raw.dataDir === 'string') o.dataDir = raw.dataDir;
  if (Array.isArray(raw.documentRoots)) o.documentRoots = raw.documentRoots;
  if (raw.summary && typeof raw.summary === 'object') o.summary = { ...DEFAULTS.summary, ...raw.summary };
  return o;
}

// The gateway hands hooks the routed model id, which carries the
// provider: "xingchiapi/gpt-6.1-sol" (sometimes under a "magpie/"
// prefix). The watch list and the window table use bare model ids.
export function bareModel(model) {
  let m = String(model ?? "");
  if (m.startsWith("magpie/")) m = m.slice("magpie/".length);
  const i = m.indexOf("/");
  return i > 0 ? m.slice(i + 1) : m;
}

export function modelWatched(model, o) {
  const full = String(model ?? '').replace(/^magpie\//, '');
  const bare = bareModel(model);
  if (!bare) return false;
  return o.models.some((m) => {
    const target = m.includes('/') ? full : bare;
    return m.endsWith('*') ? target.startsWith(m.slice(0, -1)) : target === m;
  });
}

function metricLevel(value, watch, soft, urgent) {
  if (value >= urgent) return "urgent";
  if (value >= soft) return "recommended";
  if (value >= watch) return "watch";
  return "low";
}

function higher(a, b) {
  return rank(b) > rank(a) ? b : a;
}

// state: { turns, steps, lastInputTokens, model }
export function assess(state, o) {
  const window = o.modelWindows[state.modelId] ?? o.modelWindows[state.model] ?? 0;
  const ratio = window > 0 && state.lastInputTokens > 0 ? state.lastInputTokens / window : 0;
  const stepsLevel = metricLevel(state.steps, o.stepsWatch, o.stepsSoft, o.stepsUrgent);
  const turnsLevel = metricLevel(state.turns, o.turnsWatch, o.turnsSoft, o.turnsUrgent);
  const contextLevel =
    ratio > 0 ? metricLevel(ratio, o.contextWatch, o.contextSoft, o.contextUrgent) : "low";
  let level = "low";
  level = higher(level, stepsLevel);
  level = higher(level, turnsLevel);
  level = higher(level, contextLevel);
  return { level, ratio, window, stepsLevel, turnsLevel, contextLevel };
}

// The block appended to the current user turn. Chinese when language is
// zh (the fleet's working language), English otherwise. The wording is a
// standing instruction to the model, in the spirit of the original
// plugin's system-prompt policy: at recommended, plan the checkpoint; at
// urgent, write the handoff document at the next durable checkpoint and
// announce it.
export function pressureBlock(state, a, o) {
  const pct = a.ratio > 0 ? `${Math.round(a.ratio * 100)}%` : "—";
  const ctx =
    a.window > 0
      ? `${state.lastInputTokens}/${a.window}`
      : `${state.lastInputTokens}`;
  if (o.language === "zh") {
    const head = `<session-pressure level="${a.level}" turns="${state.turns}" steps="${state.steps}" context="${pct}" context_tokens="${ctx}">`;
    if (a.level === "watch")
      return `${head}\n会话压力提示：这个会话已经不短了（第 ${state.steps} 次请求，上下文占用 ${pct}）。继续干活没问题，但请开始留意收尾点。\n</session-pressure>`;
    if (a.level === "recommended")
      return `${head}\n会话压力提示：这个会话接近上限了（第 ${state.steps} 次请求，上下文占用 ${pct}）。请规划收尾：在下一个能落盘的检查点（活干完一段、文件已保存、状态可复述）准备交接，不要再开启新的大块工作。\n</session-pressure>`;
    return `${head}\n会话交接指令：这个会话已经到 ${state.steps} 次请求、上下文占用 ${pct}，随时可能撞上会话上限。请在下一个能落盘的检查点立刻做交接：\n1. 把手头工作收尾到可复述的状态，代码先提交（git 仓里先 commit 一个 WIP 也行）。\n2. 在当前工作目录的 ${o.handoffDir}/ 下写一份交接文档，文件名 handoff-日期时间.md，固定六节：目标 / 已完成 / 剩余 / 关键上下文 / 已定的决策 / 下一步。写清关键文件路径和验证结果，新会话只看这份文档就要能接手。\n3. 写完后明确告诉用户或调用方：交接文档已写好 + 完整路径，然后停下，不要再开启新工作。\n</session-pressure>`;
  }
  const head = `<session-pressure level="${a.level}" turns="${state.turns}" steps="${state.steps}" context="${pct}" context_tokens="${ctx}">`;
  if (a.level === "watch")
    return `${head}\nSession pressure: this session is getting long (request ${state.steps}, context ${pct}). Keep working, but start watching for a durable checkpoint.\n</session-pressure>`;
  if (a.level === "recommended")
    return `${head}\nSession pressure: this session is nearing its limit (request ${state.steps}, context ${pct}). Plan the handoff: at the next durable checkpoint be ready to hand off, and do not start new large chunks of work.\n</session-pressure>`;
  return `${head}\nSession handoff: this session is at request ${state.steps}, context ${pct}, and may hit the session cap at any time. At the next durable checkpoint, hand off immediately:\n1. Bring the work to a state that can be restated; commit work in progress if this is a git repo.\n2. Write a handoff document under ${o.handoffDir}/ in the current working directory, named handoff-<datetime>.md, with six fixed sections: Goal / Done / Remaining / Key context / Decisions / Next steps. Include key file paths and verification results; a fresh session must be able to take over from this document alone.\n3. Then tell the user or caller plainly: the handoff document is written, with its full path, and stop starting new work.\n</session-pressure>`;
}
