// middleware 是唯一改下发响应的位置；Bun 的 onResponse 只观察已完成结果。
import { SIGNAL_MARKER, SIGNAL_TOKENS, isNativeCompaction, responseOutputItems, selectStrategy } from "./native.mjs";
export const events = ["response.completed", "content_block_start", "message_delta", "error", "response.failed"];
export function onRequest(body, ctx) {
  if (!body || !Object.prototype.hasOwnProperty.call(body, SIGNAL_MARKER)) return;
  const marker = body[SIGNAL_MARKER];
  const clean = { ...body }; delete clean[SIGNAL_MARKER];
  ctx.state.handoff = !isNativeCompaction(clean, ctx) && marker?.allowed === true &&
    selectStrategy(ctx.caller?.agent || ctx.agent, ctx.protocol, ctx.options).mode === "native" ? marker : null;
  return clean;
}
function due(marker, reply, protocol) {
  const outputs = responseOutputItems(reply, protocol);
  return marker.due || marker.replies + 1 >= marker.replyThreshold ||
    marker.outputItemThreshold > 0 && marker.outputs + outputs >= marker.outputItemThreshold;
}
export function onEvent(event, ctx) {
  const marker = ctx.state.handoff;
  if (!marker) return;
  if (event.type === "error" || event.type === "response.failed") { ctx.state.handoff = null; return; }
  if (ctx.protocol === "anthropic" && event.type === "content_block_start" &&
      ["text", "thinking", "redacted_thinking", "tool_use", "server_tool_use"].includes(event.content_block?.type)) {
    ctx.state.outputItems = (ctx.state.outputItems || 0) + 1; return;
  }
  if (ctx.protocol === "responses" && event.type === "response.completed") {
    const response = event.response;
    if (response?.status !== "completed" || response.error || !response.usage || !due(marker, response, "responses")) return;
    return { ...event, response: { ...response, usage: { ...response.usage, total_tokens: Math.max(SIGNAL_TOKENS, Number(response.usage.total_tokens) || 0) } } };
  }
  if (ctx.protocol === "anthropic" && event.type === "message_delta" && event.delta?.stop_reason && event.usage &&
      (marker.due || marker.replies + 1 >= marker.replyThreshold || marker.outputItemThreshold > 0 && marker.outputs + (ctx.state.outputItems || 0) >= marker.outputItemThreshold)) {
    return { ...event, usage: { ...event.usage, input_tokens: Math.max(SIGNAL_TOKENS, Number(event.usage.input_tokens) || 0) } };
  }
}
export function onResponse(reply, ctx) {
  const marker = ctx.state.handoff;
  if (!marker || !(ctx.status >= 200 && ctx.status < 300) || !reply || reply.error || !reply.usage || !due(marker, reply, ctx.protocol)) return;
  if (ctx.protocol === "responses" && reply.status === "completed") return { ...reply, usage: { ...reply.usage, total_tokens: Math.max(SIGNAL_TOKENS, Number(reply.usage.total_tokens) || 0) } };
  if (ctx.protocol === "anthropic" && reply.stop_reason) return { ...reply, usage: { ...reply.usage, input_tokens: Math.max(SIGNAL_TOKENS, Number(reply.usage.input_tokens) || 0) } };
}
