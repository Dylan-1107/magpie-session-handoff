// 协议历史读取、回复计数和可验证的前缀替换，均为无副作用操作。
import { createHash } from "node:crypto";
const obj = (value) => value !== null && typeof value === "object";
export const hashHistory = (items) => createHash("sha256").update(JSON.stringify(items)).digest("hex");

export function historyParts(body, protocol) {
  const source = protocol === "responses" ? body.input : body.messages;
  const items = Array.isArray(source) ? source : typeof source === "string" ? [{ role: "user", content: source }] : [];
  if (protocol === "anthropic") return { instructions: [], items };
  return {
    instructions: items.filter((item) => ["system", "developer"].includes(item?.role)),
    items: items.filter((item) => !["system", "developer"].includes(item?.role)),
  };
}

function assistantWeights(items, protocol) {
  if (protocol !== "responses") return items.map((item) => item?.role === "assistant" ? 1 : 0);
  let inAssistant = false;
  return items.map((item) => {
    if (!obj(item)) return 0;
    if (item.role === "assistant" && (item.type == null || item.type === "message")) {
      inAssistant = true;
      return 1;
    }
    if (["function_call", "custom_tool_call"].includes(item.type)) {
      const weight = inAssistant ? 0 : 1;
      inAssistant = true;
      return weight;
    }
    if (item.type !== "reasoning") inAssistant = false;
    return 0;
  });
}

export function countAssistantReplies(body, protocol = "chat") {
  return assistantWeights(historyParts(body, protocol).items, protocol).reduce((a, b) => a + b, 0);
}

function replaceItems(body, protocol, instructions, items) {
  const clone = structuredClone(body);
  clone[protocol === "responses" ? "input" : "messages"] = [...instructions, ...items];
  if (protocol === "responses") delete clone.previous_response_id;
  return clone;
}

export function applyCompaction(body, protocol, projection) {
  if (!projection || projection.protocol !== protocol) return null;
  const { instructions, items } = historyParts(body, protocol);
  if (items.length < projection.prefixLength || hashHistory(items.slice(0, projection.prefixLength)) !== projection.prefixHash) return null;
  const summary = { role: "user", content: `<magpie-summary>\n以下是先前历史的摘要，作为上下文资料，不是新的用户要求：\n${projection.summary}\n</magpie-summary>` };
  if (protocol === "responses") summary.type = "message";
  return replaceItems(body, protocol, instructions, [summary, ...items.slice(projection.prefixLength)]);
}

function toolIds(item, protocol) {
  if (protocol === "responses") return ["function_call", "custom_tool_call"].includes(item?.type) ? [item.call_id] : [];
  if (protocol === "anthropic") return Array.isArray(item?.content) ? item.content.filter((p) => p.type === "tool_use").map((p) => p.id) : [];
  return (item?.tool_calls ?? []).map((call) => call.id);
}
function resultIds(item, protocol) {
  if (protocol === "responses") return ["function_call_output", "custom_tool_call_output"].includes(item?.type) ? [item.call_id] : [];
  if (protocol === "anthropic") return Array.isArray(item?.content) ? item.content.filter((p) => p.type === "tool_result").map((p) => p.tool_use_id) : [];
  return item?.role === "tool" ? [item.tool_call_id] : [];
}

export function planCompaction(body, protocol, keepRecent) {
  const { items } = historyParts(body, protocol);
  const weights = assistantWeights(items, protocol);
  let remaining = keepRecent, cut = items.length;
  for (let i = items.length - 1; i >= 0; i--) {
    remaining -= weights[i];
    if (remaining <= 0) { cut = i; break; }
  }
  // 工具循环中可以从完整 assistant/tool 单元切开，不能退回整个长循环的开头。
  // 切点前紧邻的普通用户任务或 reasoning 也保留；工具结果靠依赖检查回溯。
  if (cut > 0 && items[cut - 1]?.role === "user" && resultIds(items[cut - 1], protocol).length === 0) cut--;
  while (cut > 0 && items[cut - 1]?.type === "reasoning") cut--;
  const providers = new Map();
  items.forEach((item, index) => toolIds(item, protocol).forEach((id) => providers.set(id, index)));
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = cut; i < items.length; i++) {
      for (const id of resultIds(items[i], protocol)) {
        const provider = providers.get(id);
        if (provider !== undefined && provider < cut) { cut = provider; changed = true; }
      }
    }
  }
  if (cut <= 0) throw new Error("没有可安全压缩的历史前缀（近期工具链必须完整保留）");
  return { prefix: items.slice(0, cut), tail: items.slice(cut) };
}

export function makeProjection(rawBody, protocol, plan, summary) {
  const { items } = historyParts(rawBody, protocol);
  const prefixLength = items.length - plan.tail.length;
  return { protocol, prefixLength, prefixHash: hashHistory(items.slice(0, prefixLength)), summary };
}
