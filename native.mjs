// 纯协议识别：同时供 Bun hooks 和网关的 moejs middleware 使用，不依赖 Node。
export const SIGNAL_MARKER = "__magpie_session_handoff_v06";
export const SIGNAL_TOKENS = 1000000000;
export function turnMetadata(body = {}) {
  const outer = { ...(body.metadata || {}), ...(body.client_metadata || {}) };
  let nested = outer["x-codex-turn-metadata"];
  if (typeof nested === "string") { try { nested = JSON.parse(nested); } catch { nested = null; } }
  return { ...outer, ...(nested && typeof nested === "object" ? nested : {}) };
}
export function textParts(value) {
  if (typeof value === "string") return [value];
  return Array.isArray(value) ? value.filter((p) => typeof p?.text === "string").map((p) => p.text) : [];
}
export function isNativeCompaction(body = {}, ctx = {}) {
  const meta = turnMetadata(body);
  if (/\/responses\/compact\/?$/.test(ctx.path || "") || meta.request_kind === "compaction" || meta.purpose === "compaction") return true;
  const items = body.input ?? body.messages;
  const lastUser = Array.isArray(items) ? [...items].reverse().find((i) => i?.role === "user") : null;
  return textParts(lastUser?.content).some((text) => {
    const s = text.trimStart();
    return s.startsWith("You are now acting as a compaction engine for this AI coding assistant.") ||
      (s.startsWith("CRITICAL: Respond with TEXT ONLY. Do NOT call any tools.") &&
       s.includes("Your task is to create a detailed summary of the conversation so far,") &&
       s.includes("an <analysis> block followed by a <summary> block"));
  });
}
export function nativeWindow(body = {}, protocol = "responses") {
  const meta = turnMetadata(body);
  const source = protocol === "responses" ? body.input : body.messages;
  const items = Array.isArray(source) ? source.filter((i) => !["system", "developer"].includes(i?.role)) : [];
  let start = 0, boundary = "";
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item?.type === "compaction") { start = i; boundary = JSON.stringify(item); continue; }
    if (item?.role !== "user") continue;
    for (const text of textParts(item.content)) {
      const s = text.trimStart();
      if (s.startsWith("This session is being continued from a previous conversation that ran out of context.") ||
          s.startsWith("<compacted-summary>") || s.startsWith("This is an automatically generated checkpoint condensing an earlier span of the conversation")) {
        start = i; boundary = s;
      }
    }
  }
  return { id: String(meta.window_id || meta["x-codex-window-id"] || meta.context_window_id || boundary || ""), start, items };
}
export function windowHistory(body, protocol) {
  const window = nativeWindow(body, protocol);
  return { ...body, [protocol === "responses" ? "input" : "messages"]: window.items.slice(window.start) };
}
export function countOutputItems(body = {}, protocol = "responses") {
  const { items, start } = nativeWindow(body, protocol);
  let count = 0;
  for (const item of items.slice(start)) {
    if (protocol === "responses") {
      if (item?.role === "assistant" || ["reasoning", "function_call", "custom_tool_call", "web_search_call", "file_search_call", "computer_call", "image_generation_call", "code_interpreter_call", "local_shell_call", "mcp_call", "mcp_list_tools"].includes(item?.type)) count++;
    } else if (item?.role === "assistant") {
      if (protocol === "anthropic" && Array.isArray(item.content)) count += item.content.filter((p) => ["text", "thinking", "redacted_thinking", "tool_use", "server_tool_use"].includes(p?.type)).length;
      else { if (item.content) count++; if (item.reasoning_content) count++; count += item.tool_calls?.length || 0; }
    }
  }
  return count;
}
export function responseOutputItems(reply, protocol) {
  if (!reply || typeof reply !== "object") return 0;
  if (protocol === "responses") return countOutputItems({ input: reply.output || [] }, protocol);
  if (protocol === "anthropic") return countOutputItems({ messages: [{ role: "assistant", content: reply.content || [] }] }, protocol);
  return (reply.choices || []).reduce((sum, choice) => sum + countOutputItems({ messages: [{ role: "assistant", ...choice.message }] }, protocol), 0);
}
export function selectStrategy(agent, protocol, options = {}) {
  const id = String(agent || "").toLowerCase();
  const verdict = id === "codex" && protocol === "responses" || id === "zcode" && protocol === "anthropic" ? "信号可用" : "未查明";
  const enabled = options.compressionStrategy !== "gateway" && options.clientStrategies?.[id] !== "gateway";
  return { mode: enabled && verdict === "信号可用" ? "native" : "gateway", verdict,
    field: id === "codex" && protocol === "responses" ? "total_tokens" : id === "zcode" && protocol === "anthropic" ? "input_tokens" : "" };
}
export function signalDelivered(reply, protocol) {
  return protocol === "responses" ? Number(reply?.usage?.total_tokens) >= SIGNAL_TOKENS :
    protocol === "anthropic" ? Number(reply?.usage?.input_tokens) >= SIGNAL_TOKENS : false;
}
