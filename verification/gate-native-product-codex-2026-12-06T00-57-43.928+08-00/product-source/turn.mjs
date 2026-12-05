// Reading a request and a reply in each API's own shape (ctx.protocol:
// chat, responses, anthropic, gemini): whether the request carries tools,
// whether it opens a new user turn, where the last user turn lives so a
// block can be appended to it, and how many input tokens a reply reports.
//
// Semantics follow the Magpie gateway hook ecosystem (the same readings
// the fleet notify hook and the deja recall hook use), reimplemented here
// in compact form.

const isObj = (v) => v !== null && typeof v === "object";

// tools: the request offers the model tools. Side calls an agent makes on
// its own (a title, a quota probe) usually offer none, and are not agent
// conversations worth watching.
export function hasTools(body, protocol) {
  if (!isObj(body)) return false;
  if (protocol === "gemini")
    return Array.isArray(body.tools) && body.tools.some((t) => isObj(t) && Object.keys(t).length);
  return Array.isArray(body.tools) && body.tools.length > 0;
}

const texts = (c) =>
  typeof c === "string"
    ? [c]
    : Array.isArray(c)
      ? c.map((p) => (typeof p === "string" ? p : isObj(p) && typeof p.text === "string" ? p.text : ""))
      : [];

// Codex sends some blocks of its own as user messages (environment, AGENTS
// instructions, subagent notifications); they are not the user's words and
// do not open a turn.
const CODEX_CONTEXT = [
  "<environment_context>", "<user_instructions>", "# AGENTS.md instructions",
  "<INSTRUCTIONS>", "<subagent_notification>", "<turn_aborted>",
  "<user_shell_command>", "<skill>", "<model_switch>", "<personality_spec>",
  "<collaboration_mode>", "<apps_instructions>",
];
const codexContext = (c) => {
  const t = texts(c);
  return t.length > 0 && t.every((x) => CODEX_CONTEXT.some((p) => x.trimStart().startsWith(p)));
};
const CODEX_SUMMARY = "<compaction_summary>";

// opensTurn: the newest input is the user's own words, not a tool result.
export function opensTurn(body, protocol) {
  if (!isObj(body)) return false;
  switch (protocol) {
    case "responses": {
      if (typeof body.input === "string") return body.input.trim() !== "";
      if (!Array.isArray(body.input)) return false;
      const last = body.input.at(-1);
      if (!isObj(last)) return false;
      if (last.type != null && last.type !== "message") return false;
      return (
        last.role === "user" &&
        !codexContext(last.content) &&
        !texts(last.content).some((t) => t.includes(CODEX_SUMMARY))
      );
    }
    case "anthropic": {
      const last = Array.isArray(body.messages) ? body.messages.at(-1) : undefined;
      if (!isObj(last) || last.role !== "user") return false;
      if (typeof last.content === "string") return last.content.trim() !== "";
      return (
        Array.isArray(last.content) &&
        last.content.length > 0 &&
        !last.content.some((p) => isObj(p) && p.type === "tool_result")
      );
    }
    case "gemini": {
      const last = Array.isArray(body.contents) ? body.contents.at(-1) : undefined;
      if (!isObj(last) || (last.role != null && last.role !== "user")) return false;
      return Array.isArray(last.parts) && !last.parts.some((p) => isObj(p) && p.functionResponse);
    }
    default: {
      // chat
      const last = Array.isArray(body.messages) ? body.messages.at(-1) : undefined;
      return isObj(last) && last.role === "user";
    }
  }
}

// firstWords: what tells two conversations in one session apart and stays
// the same on every request of one conversation: Codex's thread id when it
// sends one, else the text of the first real user message.
export function firstWords(body, protocol) {
  if (!isObj(body)) return "";
  const text = (c) => texts(c).join("\n");
  switch (protocol) {
    case "responses": {
      const thread = isObj(body.client_metadata) ? body.client_metadata.thread_id : undefined;
      if (typeof thread === "string" && thread) return `codex thread ${thread}`;
      if (typeof body.input === "string") return body.input;
      if (!Array.isArray(body.input)) return "";
      const first = body.input.find(
        (i) => isObj(i) && (i.type == null || i.type === "message") && i.role === "user" && !codexContext(i.content),
      );
      return first ? text(first.content) : "";
    }
    case "gemini": {
      if (!Array.isArray(body.contents)) return "";
      const first = body.contents.find((m) => isObj(m) && (m.role == null || m.role === "user"));
      return first ? text(first.parts) : "";
    }
    default: {
      const list = Array.isArray(body.messages) ? body.messages : [];
      const first = list.find((m) => isObj(m) && m.role === "user" && !codexContext(m.content));
      return first ? text(first.content) : "";
    }
  }
}

// firstUserText: the first real user message's words, whatever identifies
// the conversation. Codex threads are told apart by thread id in
// firstWords, but the page's title should be the user's own words.
export function firstUserText(body, protocol) {
  if (!isObj(body)) return "";
  const text = (c) => texts(c).join("\n");
  switch (protocol) {
    case "responses": {
      if (typeof body.input === "string") return body.input;
      if (!Array.isArray(body.input)) return "";
      const first = body.input.find(
        (i) => isObj(i) && (i.type == null || i.type === "message") && i.role === "user" && !codexContext(i.content),
      );
      return first ? text(first.content) : "";
    }
    case "gemini": {
      if (!Array.isArray(body.contents)) return "";
      const first = body.contents.find((m) => isObj(m) && (m.role == null || m.role === "user"));
      return first ? text(first.parts) : "";
    }
    default: {
      const list = Array.isArray(body.messages) ? body.messages : [];
      const first = list.find((m) => isObj(m) && m.role === "user" && !codexContext(m.content));
      return first ? text(first.content) : "";
    }
  }
}

// lastUserTurn: the newest user message, with an append(text) that adds a
// text part in the protocol's own shape. Returns null when there is no
// user turn to append to. Mutates the body it is given.
export function lastUserTurn(body, protocol) {
  if (!isObj(body)) return null;
  if (protocol === "responses" && typeof body.input === "string") {
    return {
      text: body.input,
      append: (t) => {
        body.input += t;
      },
    };
  }
  const list =
    protocol === "gemini" ? body.contents : protocol === "responses" ? body.input : body.messages;
  if (!Array.isArray(list)) return null;
  for (let i = list.length - 1; i >= 0; i--) {
    const msg = list[i];
    if (!isObj(msg)) continue;
    if (protocol === "responses" && msg.type !== undefined && msg.type !== "message") continue;
    const isUser =
      protocol === "gemini" ? msg.role == null || msg.role === "user" : msg.role === "user";
    if (!isUser) continue;
    const key = protocol === "gemini" ? "parts" : "content";
    if (typeof msg[key] === "string") {
      return {
        text: msg[key],
        append: (t) => {
          msg[key] += t;
        },
      };
    }
    if (Array.isArray(msg[key])) {
      return {
        text: texts(msg[key]).join("\n"),
        append: (t) =>
          msg[key].push(
            protocol === "gemini"
              ? { text: t }
              : { type: protocol === "responses" ? "input_text" : "text", text: t },
          ),
      };
    }
  }
  return null;
}

// inputTokens: the prompt size a finished reply reports, per protocol.
export function inputTokens(reply, protocol) {
  if (!isObj(reply)) return 0;
  const u = isObj(reply.usage) ? reply.usage : isObj(reply.usageMetadata) ? reply.usageMetadata : null;
  if (!u) return 0;
  const n =
    protocol === "gemini"
      ? u.promptTokenCount
      : protocol === "responses"
        ? u.input_tokens
        : protocol === "anthropic"
          ? u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0)
          : u.prompt_tokens;
  return Number.isFinite(n) && n > 0 ? n : 0;
}
