// The summaries shared between machines: one small JSON object per
// machine, under summaries/ in an S3-compatible bucket (Cloudflare R2).
// Requests are signed with AWS Signature Version 4 and use path-style
// addresses, which R2, MinIO and most S3-compatible services accept.
// Only summaries/ is ever written; every object key made here goes
// through prefixKey().

import { createHash, createHmac } from "node:crypto";

export const SUMMARY_PREFIX = "summaries/";
const MAX_OBJECT = 1024 * 1024;

export function summaryConfig(options = {}) {
  const endpoint = String(options.summaryEndpoint || "").trim().replace(/\/+$/, "");
  const bucket = String(options.summaryBucket || "").trim();
  const accessKey = String(options.summaryAccessKey || "").trim();
  const secretKey = String(options.summarySecretKey || "");
  let http = false;
  try {
    http = /^https?:$/.test(new URL(endpoint).protocol);
  } catch {}
  return {
    endpoint,
    bucket,
    accessKey,
    secretKey,
    configured: Boolean(http && endpoint && bucket && accessKey && secretKey),
  };
}

function sha256(data) {
  return createHash("sha256").update(data).digest("hex");
}

function hmac(key, data) {
  return createHmac("sha256", key).update(data).digest();
}

function encSegment(s) {
  return encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
}

function encodeKey(key) {
  return key.split("/").map(encSegment).join("/");
}

export function prefixKey(name) {
  const raw = String(name || "").replace(/[\\/]+/g, "-").replace(/[^\w.\-@\u4e00-\u9fa5]/g, "-").replace(/^-+|-+$/g, "");
  return "summaries/" + (raw || "machine") + ".json";
}

function amzDate(d = new Date()) {
  return d.toISOString().replace(/[:-]|\.\d{3}/g, "");
}

async function signedFetch(cfg, method, key, { query = "", body = null, contentType = "" } = {}) {
  if (!cfg.configured) throw new Error("summary storage is not configured");
  if (key && !key.startsWith(SUMMARY_PREFIX)) throw new Error("refusing a key outside summaries/");
  const base = new URL(cfg.endpoint);
  const basePath = base.pathname.replace(/\/+$/, "");
  const canonicalUri = `${basePath}/${encSegment(cfg.bucket)}${key ? "/" + encodeKey(key) : ""}`.replace(/\/+/g, "/");
  const url = new URL(base.origin);
  url.pathname = canonicalUri;
  if (query) url.search = query;
  const payload = body ?? "";
  const payloadHash = sha256(payload);
  const now = new Date();
  const stamp = amzDate(now);
  const date = stamp.slice(0, 8);
  const host = url.host;
  const canonicalQuery = url.search ? [...url.searchParams.entries()]
    .map(([k, v]) => [encSegment(k), encSegment(v)])
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join("&") : "";
  const headers = {
    host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": stamp,
  };
  if (contentType) headers["content-type"] = contentType;
  const signedHeaders = Object.keys(headers).sort();
  const canonicalHeaders = signedHeaders.map((h) => `${h}:${headers[h]}\n`).join("");
  const canonicalRequest = [
    method,
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders.join(";"),
    payloadHash,
  ].join("\n");
  const scope = `${date}/auto/s3/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", stamp, scope, sha256(canonicalRequest)].join("\n");
  const kDate = hmac(`AWS4${cfg.secretKey}`, date);
  const kRegion = hmac(kDate, "auto");
  const kService = hmac(kRegion, "s3");
  const kSigning = hmac(kService, "aws4_request");
  const signature = createHmac("sha256", kSigning).update(stringToSign).digest("hex");
  const authorization = `AWS4-HMAC-SHA256 Credential=${cfg.accessKey}/${scope}, SignedHeaders=${signedHeaders.join(";")}, Signature=${signature}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetch(url, {
      method,
      signal: controller.signal,
      headers: {
        ...headers,
        authorization,
        ...(contentType ? { "content-type": contentType } : {}),
      },
      body: method === "PUT" ? payload : undefined,
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`summary storage answered ${res.status}${text ? `: ${text.slice(0, 200)}` : ""}`);
    }
    return { status: res.status, text, headers: res.headers };
  } finally {
    clearTimeout(timer);
  }
}

function decodeXML(s) {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

export async function listSummaryKeys(cfg) {
  const query = `list-type=2&prefix=${encodeURIComponent(SUMMARY_PREFIX)}&max-keys=100`;
  const res = await signedFetch(cfg, "GET", "", { query });
  const keys = [];
  for (const m of res.text.matchAll(/<Key>([\s\S]*?)<\/Key>/g)) {
    const key = decodeXML(m[1]);
    if (key.startsWith(SUMMARY_PREFIX) && key.endsWith(".json")) keys.push(key);
  }
  return keys;
}

export async function getSummary(cfg, key) {
  if (!key.startsWith(SUMMARY_PREFIX)) throw new Error("refusing a key outside summaries/");
  const res = await signedFetch(cfg, "GET", key);
  if (res.text.length > MAX_OBJECT) throw new Error("summary object is too large");
  return JSON.parse(res.text);
}

export async function putSummary(cfg, key, summary) {
  if (!key.startsWith(SUMMARY_PREFIX)) throw new Error("refusing a key outside summaries/");
  const body = JSON.stringify(summary, null, 2);
  if (body.length > MAX_OBJECT) throw new Error("summary object is too large");
  await signedFetch(cfg, "PUT", key, { body, contentType: "application/json; charset=utf-8" });
}

export async function readSummaries(cfg) {
  if (!cfg.configured) return { configured: false, summaries: [], errors: [] };
  const errors = [];
  let keys = [];
  try {
    keys = await listSummaryKeys(cfg);
  } catch (e) {
    return { configured: true, summaries: [], errors: [String(e?.message ?? e)] };
  }
  const picked = keys.slice(0, 12);
  const summaries = [];
  await Promise.all(
    picked.map(async (key) => {
      try {
        const value = await getSummary(cfg, key);
        if (value && typeof value === "object") summaries.push({ key, ...value });
      } catch (e) {
        errors.push(`${key}: ${String(e?.message ?? e)}`);
      }
    }),
  );
  summaries.sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
  return { configured: true, summaries, errors };
}

export async function testSummaryStorage(cfg) {
  const keys = await listSummaryKeys(cfg);
  return { ok: true, objects: keys.length };
}

export async function publishSummaryObject(cfg, machine, summary) {
  const key = prefixKey(machine);
  await putSummary(cfg, key, summary);
  return key;
}
