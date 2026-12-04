// 只处理 summaries/，不读取、列出或改写信件通道。
import { createHash, createHmac } from "node:crypto";
import { readFileSync } from "node:fs";

const hash = (value) => createHash("sha256").update(value).digest("hex");
const hmac = (key, value) => createHmac("sha256", key).update(value).digest();
const encode = (value) => encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

export function readCredentials(path) {
  try {
    const raw = JSON.parse(readFileSync(path, "utf8"));
    if (!["endpoint", "bucket", "access_key_id", "secret_access_key"].every((k) => typeof raw[k] === "string" && raw[k])) return null;
    const endpoint = new URL(raw.endpoint.startsWith("https://") ? raw.endpoint : `https://${raw.endpoint}`);
    if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password || endpoint.search || endpoint.hash || endpoint.pathname !== "/") return null;
    return { endpoint: endpoint.origin, bucket: raw.bucket, accessKey: raw.access_key_id, secretKey: raw.secret_access_key };
  } catch { return null; }
}

export async function s3Request(cred, method, key = "", query = {}, body = "", transport = fetch) {
  if (key && !key.startsWith("summaries/")) throw new Error("摘要路径无效");
  const date = new Date().toISOString().replace(/[:-]|\.\d{3}/g, "");
  const day = date.slice(0, 8);
  const host = new URL(cred.endpoint).host;
  const path = `/${encode(cred.bucket)}/${key.split("/").map(encode).join("/")}`;
  const search = Object.entries(query).map(([k, v]) => [encode(k), encode(String(v))]).sort(([a], [b]) => a.localeCompare(b, "en")).map(([k, v]) => `${k}=${v}`).join("&");
  const headers = { "content-type": "application/json; charset=utf-8", host, "x-amz-content-sha256": hash(body), "x-amz-date": date };
  const names = Object.keys(headers).sort();
  const signed = names.join(";");
  const canonical = [method, path, search, names.map((k) => `${k}:${headers[k]}`).join("\n") + "\n", signed, hash(body)].join("\n");
  const scope = `${day}/auto/s3/aws4_request`;
  const signingKey = hmac(hmac(hmac(hmac(`AWS4${cred.secretKey}`, day), "auto"), "s3"), "aws4_request");
  const signature = createHmac("sha256", signingKey).update(`AWS4-HMAC-SHA256\n${date}\n${scope}\n${hash(canonical)}`).digest("hex");
  headers.authorization = `AWS4-HMAC-SHA256 Credential=${cred.accessKey}/${scope}, SignedHeaders=${signed}, Signature=${signature}`;
  const response = await transport(`${cred.endpoint}${path}${search ? `?${search}` : ""}`, {
    method, headers, ...(method === "PUT" ? { body } : {}), signal: AbortSignal.timeout(12000), redirect: "error",
  });
  if (!response.ok) { await response.body?.cancel(); throw new Error(`摘要存储返回 HTTP ${response.status}`); }
  return response;
}

export async function publishSummary(credPath, summary, transport = fetch) {
  const cred = readCredentials(credPath);
  if (!cred) return { enabled: false };
  const name = String(summary.machineName).replace(/[/\\\x00-\x1f]/g, "_").slice(0, 128) || "unknown";
  await s3Request(cred, "PUT", `summaries/${name}.json`, {}, JSON.stringify(summary), transport);
  return { enabled: true, publishedAt: Date.now() };
}

const unxml = (value) => value.replace(/&(?:amp|lt|gt|quot|apos);/g, (m) => ({ "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'" })[m]);
export async function fetchSummaries(credPath, transport = fetch) {
  const cred = readCredentials(credPath);
  if (!cred) return { enabled: false, machines: [] };
  const keys = [];
  let continuation = "";
  for (let page = 0; page < 10; page++) {
    const response = await s3Request(cred, "GET", "", { "list-type": "2", prefix: "summaries/", "max-keys": "100", ...(continuation ? { "continuation-token": continuation } : {}) }, "", transport);
    const xml = await response.text();
    if (xml.length > 1024 * 1024) throw new Error("摘要列表过大");
    for (const match of xml.matchAll(/<Key>([\s\S]*?)<\/Key>/g)) {
      const key = unxml(match[1]);
      if (key.startsWith("summaries/") && key.endsWith(".json")) keys.push(key);
    }
    if (!/<IsTruncated>true<\/IsTruncated>/.test(xml)) break;
    continuation = unxml(xml.match(/<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/)?.[1] || "");
    if (!continuation) break;
  }
  const machines = [];
  // 限制并发，坏掉的一份远程摘要不遮住其他机器。
  for (let i = 0; i < Math.min(keys.length, 200); i += 6) {
    const batch = await Promise.allSettled(keys.slice(i, i + 6).map(async (key) => {
      const response = await s3Request(cred, "GET", key, {}, "", transport);
      const text = await response.text();
      if (text.length > 1024 * 1024) throw new Error("摘要过大");
      const value = JSON.parse(text);
      return typeof value.machineName === "string" && Array.isArray(value.sessions) && value.overview ? value : null;
    }));
    for (const result of batch) if (result.status === "fulfilled" && result.value) machines.push(result.value);
  }
  return { enabled: true, machines };
}
