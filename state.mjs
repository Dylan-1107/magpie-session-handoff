// v0.6：计数与会话资料分开保存；所有修改均由跨进程锁串行化。
import { createHash, randomUUID } from "node:crypto";
import {
  closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync,
  readdirSync, renameSync, statSync, unlinkSync, writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

const COUNTER_FIELDS = [
  "epoch", "attempts", "replies", "outputAttempts", "outputs", "compactions",
  "steps", "turns", "signalAttempts", "lifetimeAttempts", "lifetimeOutputItems",
];
const COUNTER_KEYS = new Set(["version", ...COUNTER_FIELDS]);
// 同会话需等两次独立摘要（各至多60秒）及落盘完成；不提前放弃串行计数。
const STALE_MS = 2000, WAIT_MS = 127_000;
const MAX_ENTRY_BYTES = 64 * 1024, MAX_LOG_BYTES = 8 * 1024 * 1024;
const sha = (value) => createHash("sha256").update(String(value)).digest("hex");
const object = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const number = (value) => Number.isFinite(Number(value))
  ? Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, Math.floor(Number(value)))) : 0;

export function statePaths(options = {}, key = "") {
  const root = resolve(options.statePath || join(homedir(), ".config", "magpie", "plugin-work", "session-handoff", "state.json"));
  const dir = dirname(root), hash = sha(key);
  return {
    root, dir, hash,
    counters: join(dir, "counters", `${hash}.json`),
    record: join(dir, "records", `${hash}.json`),
    snapshot: join(dir, "sessions", `${hash}.json`),
    legacySnapshot: join(dir, "sessions", `${hash.slice(0, 16)}.json`),
    lock: join(dir, "locks", `${hash}.lock`),
  };
}

// 同目录唯一临时文件；失败时保留旧目标，不退化为直接覆盖。
export function writeAtomic(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  const temp = `${path}.${process.pid}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temp, typeof value === "string" || Buffer.isBuffer(value) ? value : JSON.stringify(value), { mode: 0o600 });
    renameSync(temp, path);
  } finally {
    try { unlinkSync(temp); } catch (error) { if (error.code !== "ENOENT") throw error; }
  }
}

function readJSON(path, fallback = null) {
  try { return JSON.parse(readFileSync(path, "utf8")); }
  catch (error) {
    if (["ENOENT", "ENOTDIR"].includes(error.code) || error instanceof SyntaxError) return fallback;
    throw error;
  }
}

function countersFrom(value = {}) {
  const out = { version: 6 };
  for (const field of COUNTER_FIELDS) out[field] = number(value?.[field]);
  return out;
}

function recordFrom(value) {
  return Object.fromEntries(Object.entries(value).filter(([key]) => !COUNTER_KEYS.has(key)));
}

function legacyCounters(row) {
  const counters = countersFrom(row);
  counters.attempts = Math.max(counters.attempts, counters.replies);
  counters.outputAttempts = Math.max(counters.outputAttempts, counters.outputs);
  counters.lifetimeAttempts = Math.max(counters.lifetimeAttempts, counters.attempts);
  counters.lifetimeOutputItems = Math.max(counters.lifetimeOutputItems, counters.outputAttempts);
  return counters;
}

function legacyRows(options) {
  const root = readJSON(statePaths(options).root, []);
  return Array.isArray(root) ? root.filter((row) => object(row) && typeof row.key === "string") : [];
}

export function readSession(options, key) {
  const paths = statePaths(options, key);
  let record = readJSON(paths.record);
  if (!object(record) || record.key !== key) record = null;
  const legacy = record ? null : legacyRows(options).find((row) => row.key === key);
  const diskCounters = readJSON(paths.counters);
  return {
    record: record ? recordFrom(record) : legacy ? recordFrom(legacy) : null,
    counters: object(diskCounters) ? countersFrom(diskCounters) : legacy ? legacyCounters(legacy) : countersFrom(),
  };
}

// 调用者须持有 withSessionLock；两份文件各自原子替换。
export function writeSession(options, record, counters) {
  if (!object(record) || typeof record.key !== "string" || !record.key) throw new TypeError("会话资料缺少 key");
  const paths = statePaths(options, record.key);
  writeAtomic(paths.record, recordFrom(record));
  writeAtomic(paths.counters, countersFrom(counters));
}

export function readSessions(options = {}) {
  const rows = new Map(legacyRows(options).map((row) => {
    const stored = readJSON(statePaths(options, row.key).counters);
    return [row.key, { ...recordFrom(row), ...(object(stored) ? countersFrom(stored) : legacyCounters(row)) }];
  }));
  const dir = join(statePaths(options).dir, "records");
  let names;
  try { names = readdirSync(dir); }
  catch (error) { if (error.code === "ENOENT") return [...rows.values()]; throw error; }
  for (const name of names) {
    if (!/^[a-f0-9]{64}\.json$/.test(name)) continue;
    const record = readJSON(join(dir, name));
    if (!object(record) || typeof record.key !== "string" || `${sha(record.key)}.json` !== name) continue;
    const session = readSession(options, record.key);
    if (session.record) rows.set(record.key, { ...session.record, ...session.counters });
  }
  return [...rows.values()];
}

function alive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; }
  catch (error) { return error.code !== "ESRCH"; }
}

function inspectLock(path) {
  try {
    const raw = readFileSync(path, "utf8"), info = statSync(path);
    let owner;
    try { owner = JSON.parse(raw); } catch { owner = null; }
    return { owner, fingerprint: sha(raw), age: Date.now() - Math.max(info.mtimeMs, Number(owner?.createdAt) || 0) };
  } catch (error) { if (error.code === "ENOENT") return null; throw error; }
}

function releaseLock(path, token) {
  // 活所有者持锁时不会被回收；只释放仍属于本次调用的锁。
  if (inspectLock(path)?.owner?.token === token) {
    try { unlinkSync(path); } catch (error) { if (error.code !== "ENOENT") throw error; }
  }
}

function tryLock(path, depth = 0) {
  mkdirSync(dirname(path), { recursive: true });
  const token = randomUUID();
  let fd;
  try {
    fd = openSync(path, "wx", 0o600);
    writeFileSync(fd, JSON.stringify({ pid: process.pid, token, createdAt: Date.now() }));
    return () => releaseLock(path, token);
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  } finally { if (fd !== undefined) closeSync(fd); }
  const stale = inspectLock(path);
  if (!stale || stale.age < STALE_MS || alive(stale.owner?.pid) || depth >= 5) return null;

  // 同一个死锁代际只允许一名回收者检查/删除，避免两个回收者误删后来者的新锁。
  // 回收者自身若中途退出，其守卫锁也能按相同规则回收。
  const guardPath = `${path}.${stale.fingerprint.slice(0, 24)}.reap`;
  const unlockGuard = tryLock(guardPath, depth + 1);
  if (!unlockGuard) return null;
  try {
    const current = inspectLock(path);
    if (current?.fingerprint === stale.fingerprint && current.age >= STALE_MS && !alive(current.owner?.pid)) {
      try { unlinkSync(path); } catch (error) { if (error.code !== "ENOENT") throw error; }
    }
  } finally { unlockGuard(); }
  // 下次循环重新用 wx 争锁，不能把已回收等同于已取得锁。
  return null;
}

async function withFileLock(path, fn) {
  const deadline = Date.now() + WAIT_MS;
  while (true) {
    const unlock = tryLock(path);
    if (unlock) {
      try { return await fn(); } finally { unlock(); }
    }
    if (Date.now() >= deadline) throw new Error(`等待状态文件锁超时：${basename(path)}`);
    await new Promise((done) => setTimeout(done, 15 + Math.floor(Math.random() * 20)));
  }
}

export async function ensureState(options = {}) {
  const paths = statePaths(options);
  if (number(readJSON(paths.root)?.version) >= 6) return;
  const migrationLock = join(paths.dir, "locks", `${sha(paths.root)}.manifest.lock`);
  await withFileLock(migrationLock, async () => {
    const root = readJSON(paths.root);
    if (number(root?.version) >= 6) return;
    const rows = Array.isArray(root) ? root.filter((row) => object(row) && typeof row.key === "string" && row.key) : [];
    for (const row of rows) {
      const session = statePaths(options, row.key);
      await withFileLock(session.lock, () => {
        // 迁移重试只补缺项，不把已更新的 v0.6 计数或资料覆盖回旧值。
        if (!existsSync(session.record)) writeAtomic(session.record, recordFrom(row));
        if (!existsSync(session.counters)) writeAtomic(session.counters, legacyCounters(row));
        if (!existsSync(session.snapshot) && existsSync(session.legacySnapshot)) {
          writeAtomic(session.snapshot, readFileSync(session.legacySnapshot));
        }
      });
    }
    writeAtomic(paths.root, { version: 6 });
  });
}

export async function withSessionLock(options, key, fn) {
  await ensureState(options);
  return withFileLock(statePaths(options, key).lock, fn);
}

function readLogTail(path) {
  let fd;
  try {
    fd = openSync(path, "r");
    const size = statSync(path).size;
    const start = Math.max(0, size - MAX_LOG_BYTES), bytes = Buffer.alloc(size - start);
    readSync(fd, bytes, 0, bytes.length, start);
    let text = bytes.toString("utf8");
    if (start) text = text.slice(text.indexOf("\n") + 1);
    return text.split(/\r?\n/).filter((line) => {
      if (!line || Buffer.byteLength(line) > MAX_ENTRY_BYTES) return false;
      try { return object(JSON.parse(line)); } catch { return false; }
    });
  } catch (error) { if (error.code === "ENOENT") return []; throw error; }
  finally { if (fd !== undefined) closeSync(fd); }
}

function boundedEntry(entry) {
  const line = JSON.stringify(entry);
  if (typeof line !== "string") throw new TypeError("日志条目必须可序列化");
  const bytes = Buffer.byteLength(line);
  if (bytes <= MAX_ENTRY_BYTES) return line;
  return JSON.stringify({
    ts: number(entry?.ts), at: String(entry?.at ?? "").slice(0, 64),
    key: String(entry?.key ?? "").slice(0, 512), kind: String(entry?.kind ?? "").slice(0, 80),
    truncated: true, originalBytes: bytes,
  });
}

export async function appendBounded(options, file, entry, limit) {
  const paths = statePaths(options);
  if (basename(file) !== file || !file || file === "." || file === "..") throw new TypeError("日志文件必须位于状态目录");
  const path = join(paths.dir, file), count = Math.min(50_000, number(limit));
  const line = boundedEntry(entry);
  await ensureState(options);
  await withFileLock(join(paths.dir, "locks", `${sha(`log:${file}`)}.log.lock`), () => {
    const lines = count ? [...readLogTail(path), line].slice(-count) : [];
    let bytes = lines.reduce((sum, row) => sum + Buffer.byteLength(row) + 1, 0);
    while (bytes > MAX_LOG_BYTES && lines.length) bytes -= Buffer.byteLength(lines.shift()) + 1;
    writeAtomic(path, lines.length ? lines.join("\n") + "\n" : "");
  });
}
