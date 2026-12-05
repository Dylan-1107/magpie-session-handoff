// 第 0 步门禁：只调用指定的本机网关，不读取或保存任何凭据。
// 实测会消耗模型额度；必须得到任务授权后才运行。
import { createHash, randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const gateway = "http://127.0.0.1:3425";
const model = "xingchiapi/gpt-6.1-sol";
const session = `handoff-v05-gate-${randomUUID()}`;
const stamp = () => new Date(Date.now() + 8 * 3600_000).toISOString().replace("Z", "+08:00");
const startedAt = stamp();
const out = join(root, `gate-${startedAt.slice(0, 19).replaceAll(":", "-")}`);
await mkdir(out, { recursive: true });

const history = [{ role: "system", content: "这是历史计数验证。只回复 OK，不需要工具。" }];
for (let n = 1; n <= 101; n++) {
  history.push({ role: "user", content: `确认 ${n}。` });
  history.push({ role: "assistant", content: "好。" });
}
history.push({ role: "user", content: "历史已经结束。只回复 OK。" });
const compact = [
  { role: "system", content: "摘要：此前用户逐项请求确认 1 至 99，助手均已确认，无其他任务。只回复 OK，不需要工具。" },
  ...history.slice(-5),
];
const sha256 = (text) => createHash("sha256").update(text).digest("hex");

async function send(name, messages) {
  const requestBody = JSON.stringify({
    model, messages, stream: false, reasoning_effort: "low", max_completion_tokens: 1024,
  }, null, 2);
  const request = {
    url: `${gateway}/v1/chat/completions`,
    method: "POST",
    headers: { "content-type": "application/json", "x-magpie-session": session },
    assistantReplies: messages.filter((message) => message.role === "assistant").length,
    startedAt: stamp(),
  };
  await writeFile(join(out, `${name}.request.json`), requestBody + "\n");
  await writeFile(join(out, `${name}.request-meta.json`), JSON.stringify(request, null, 2) + "\n");
  let responseBody = "";
  let responseMeta;
  try {
    const response = await fetch(request.url, {
      method: request.method, headers: request.headers, body: requestBody,
      signal: AbortSignal.timeout(180_000),
    });
    responseBody = await response.text();
    // 响应头白名单：排除 cookies 等与门禁无关的身份信息。
    responseMeta = {
      status: response.status, statusText: response.statusText,
      headers: Object.fromEntries(["content-type", "x-request-id", "request-id"]
        .filter((key) => response.headers.has(key)).map((key) => [key, response.headers.get(key)])),
      finishedAt: stamp(),
    };
  } catch (error) {
    responseMeta = { status: null, error: String(error.message), finishedAt: stamp() };
  }
  await writeFile(join(out, `${name}.response.txt`), responseBody);
  await writeFile(join(out, `${name}.response-meta.json`), JSON.stringify(responseMeta, null, 2) + "\n");
  let parsed = {};
  try { parsed = JSON.parse(responseBody); } catch {}
  const result = {
    name, assistantReplies: request.assistantReplies, ...responseMeta,
    errorCode: parsed.error?.code ?? parsed.code ?? null,
    errorMessage: parsed.error?.message ?? null,
    assistantContent: parsed.choices?.[0]?.message?.content ?? null,
    requestSha256: sha256(requestBody + "\n"), responseSha256: sha256(responseBody),
  };
  console.log(JSON.stringify(result));
  return result;
}

const long = await send("01-long-history", history);
// 必须沿用同一个会话标识、同一个模型，只更换呈上的历史。
const short = await send("02-compact-history", compact);
const longRejected = long.status === 400 && long.errorCode === "session_turn_limit_exceeded";
const shortAccepted = short.status >= 200 && short.status < 300 && typeof short.assistantContent === "string" && short.assistantContent.trim().length > 0;
const verdict = longRejected && shortAccepted ? "PASS" : "STOP";
const result = {
  startedAt, finishedAt: stamp(), gateway, model, session,
  long, short, verdict,
  conclusion: verdict === "PASS"
    ? "同一会话的 101 条 assistant 历史被轮次上限拒绝，缩短为摘要加 2 条近期回复后成功；门禁通过，可以继续施工。"
    : "门禁未通过，不能据此确认按呈上历史压缩可以续命；停止功能施工，保留两组原始证据等待裁决。",
};
await writeFile(join(out, "result.json"), JSON.stringify(result, null, 2) + "\n");
console.log(`${verdict}: ${result.conclusion}`);
console.log(`证据目录：${out}`);
process.exitCode = verdict === "PASS" ? 0 : 2;
