// Two tiny loopback stand-ins for the page's own verification:
//  - a gateway that serves /v1/models (the settings catalog),
//  - an S3-compatible bucket that lists and serves summaries/ objects
//    and accepts PUTs there. Signatures are not checked: the point is the
//    HTTP shape, the prefix, and the page's rendering.

import { createServer } from "node:http";

const MODELS = [
  ["xingchiapi/gpt-6.1-sol", "GPT-6.1 Sol", "xingchiapi", 1050000],
  ["xingchiapi/gpt-6-astra", "GPT-6 Astra", "xingchiapi", 200000],
  ["luna/gpt-6.2-astra", "GPT-6.2 Astra", "luna", 1050000],
  ["luna/gpt-6.2-sol", "GPT-6.2 Sol", "luna", 1050000],
  ["ay/gpt-6.1-sol", "GPT-6.1 Sol", "ay", 1050000],
  ["ffreegg/gpt-6.1-sol", "GPT-6.1 Sol", "ffreegg", 1050000],
  ["gptxiaoyi/gpt-6.2-astra", "GPT-6.2 Astra", "gptxiaoyi", 1050000],
  ["gptxiaoyi/gpt-6.2-sol", "GPT-6.2 Sol", "gptxiaoyi", 1050000],
  ["gptxiaoyi/gemini-4-argon", "Gemini 4 Argon", "gptxiaoyi", 1048576],
  ["gptxiaoyi/gemini-4-hydrogen", "Gemini 4 Hydrogen", "gptxiaoyi", 1048576],
  ["tokenrhythm/deepseek-v4.1-flash-1017", "deepseek-v4.1-flash-1017", "tokenrhythm", 1048576],
  ["tokenrhythm/glm-5.3-flash", "GLM-5.3-Flash", "tokenrhythm", 1048576],
  ["opencsg/glm-5.3-flash", "GLM-5.3-Flash", "opencsg", 1000000],
  ["opencsg/deepseek-v4.1-flash-1017", "DeepSeek V4.1 Flash 1017", "opencsg", 1048576],
  ["astra/gpt-6-astra", "GPT-6 Astra", "astra", 922000],
  ["zhishang/gpt-6.2-sol", "GPT-6.2 Sol", "zhishang", 1050000],
  ["zhishang/gpt-6.2-astra", "GPT-6.2 Astra", "zhishang", 1050000],
  ["google/models/gemini-4-argon", "Gemini 4 Argon", "google", 1048576],
  ["google/models/gemini-3.8-flash", "Gemini 3.8 Flash", "google", 1048576],
  ["siliconflow/deepseek-ai/DeepSeek-V4.1-Flash", "DeepSeek V4.1 Flash", "siliconflow", 1048576],
  ["hiyo/gpt-6.1-sol", "GPT-6.1 Sol", "hiyo", 1050000],
  ["auto/gpt-6.2-sol", "GPT-6.2 Sol", "zhishang", 1050000],
];

export function startMockGateway(port = 4390) {
  const server = createServer((req, res) => {
    if (req.method === "POST" && req.url === "/v1/chat/completions") {
      req.resume();
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ choices: [{ message: { content: ["目标", "已完成", "剩余", "关键上下文", "已定的决策", "下一步"].map((s) => `## ${s}\n合成演示摘要，非真实工作结果。`).join("\n\n") } }] }));
      return;
    }
    if (req.url?.split("?")[0] === "/v1/models") {
      const data = MODELS.map(([id, display, provider, ctx]) => ({
        id,
        object: "model",
        owned_by: provider,
        display_name: display,
        context_window: ctx,
        context_length: ctx,
        type: "model",
      }));
      const body = JSON.stringify({ object: "list", data });
      res.writeHead(200, { "content-type": "application/json", "content-length": Buffer.byteLength(body) });
      res.end(body);
      return;
    }
    res.writeHead(404, { "content-type": "application/json" });
    res.end('{"error":"not found"}');
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => {
    server.port = server.address().port;
    resolve(server);
  }));
}

function summaryXml(keys) {
  const items = keys
    .map((key) => `<Contents><Key>${key}</Key><Size>1</Size><LastModified>2026-12-04T00:00:00Z</LastModified></Contents>`)
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?><ListBucketResult><Name>fixture-bucket</Name><Prefix>summaries/</Prefix><KeyCount>${keys.length}</KeyCount>${items}<IsTruncated>false</IsTruncated></ListBucketResult>`;
}

export function startMockS3(port = 4391, machine = "fixture-pc") {
  const now = Date.now();
  const objects = new Map([
    [
      "summaries/studio-mini.json",
      JSON.stringify({
        schema: 1,
        machine: "studio-mini",
        updatedAt: now - 4 * 60_000,
        activeSessions: 8,
        totalSessions: 12,
        levels: { low: 3, watch: 2, recommended: 2, urgent: 1 },
        todayReminders: 14,
        todayHandoffs: 2,
        top: [
          {
            title: "把导出流程的验收清单补完",
            client: "Codex",
            model: "GPT-6.1 Sol",
            level: "urgent",
            ratio: 0.91,
            steps: 96,
            folder: "export-kit",
            updatedAt: now - 5 * 60_000,
          },
          {
            title: "整理切换主题时的对比度",
            client: "Claude Code",
            model: "GPT-6.2 Astra",
            level: "recommended",
            ratio: 0.72,
            steps: 83,
            folder: "theme-lab",
            updatedAt: now - 22 * 60_000,
          },
        ],
      }),
    ],
    [
      "summaries/edge-01.json",
      JSON.stringify({
        schema: 1,
        machine: "edge-01",
        updatedAt: now - 3.4 * 3600_000,
        activeSessions: 3,
        totalSessions: 5,
        levels: { low: 1, watch: 1, recommended: 0, urgent: 1 },
        todayReminders: 2,
        todayHandoffs: 0,
        top: [
          {
            title: "把旧会话迁到新的 plugin-work",
            client: "ZCode",
            model: "GPT-6.1 Sol",
            level: "urgent",
            ratio: 0.88,
            steps: 94,
            folder: "migration",
            updatedAt: now - 3.4 * 3600_000,
          },
        ],
      }),
    ],
  ]);

  const server = createServer((req, res) => {
    const url = new URL(req.url || "/", `http://127.0.0.1:${port}`);
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts[0] !== "fixture-bucket") {
      res.writeHead(404).end();
      return;
    }
    if (parts.length === 1) {
      if (req.method === "GET" && url.searchParams.get("list-type") === "2") {
        const body = summaryXml([...objects.keys()]);
        res.writeHead(200, { "content-type": "application/xml", "content-length": Buffer.byteLength(body) });
        res.end(body);
        return;
      }
      res.writeHead(400).end();
      return;
    }
    const key = parts.slice(1).join("/");
    if (!key.startsWith("summaries/")) {
      res.writeHead(403).end();
      return;
    }
    if (req.method === "GET") {
      const body = objects.get(key);
      if (!body) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, { "content-type": "application/json", "content-length": Buffer.byteLength(body) });
      res.end(body);
      return;
    }
    if (req.method === "PUT") {
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        objects.set(key, Buffer.concat(chunks).toString("utf8"));
        console.log(`[mock-s3] put ${key}`);
        res.writeHead(200, { etag: '"fixture"' });
        res.end();
      });
      return;
    }
    res.writeHead(405).end();
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => {
    server.port = server.address().port;
    resolve(server);
  }));
}
