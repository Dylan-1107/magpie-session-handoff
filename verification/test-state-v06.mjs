// v0.6 状态层的真实磁盘、跨进程并发与锁回收验证；不调用模型。
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { appendBounded, ensureState, readSession, readSessions, statePaths, withSessionLock, writeAtomic, writeSession } from "../state.mjs";

const self = fileURLToPath(import.meta.url);
const stamp = () => new Date(Date.now() + 8 * 3600_000).toISOString().replace("Z", "+08:00");
const delay = (ms) => new Promise((done) => setTimeout(done, ms));

if (process.argv[2] === "--worker") {
  const options = { statePath: process.argv[3] }, mode = process.argv[4], id = process.argv[5];
  for (let index = 0; index < 20; index++) {
    if (mode === "log") await appendBounded(options, "events.jsonl", { worker: id, index, at: stamp() }, 5000);
    else await withSessionLock(options, "concurrent-session", async () => {
      const current = readSession(options, "concurrent-session");
      await delay(1);
      current.counters.attempts++;
      current.counters.steps++;
      writeSession(options, current.record ?? { key: "concurrent-session", title: "并发验证" }, current.counters);
    });
  }
  console.log(`WORKER ${mode}/${id}: 20 次完成`);
  process.exit(0);
}

const project = resolve(dirname(self), "..");
const runtime = join(project, "verification/.runtime", `state-v06-${randomUUID()}`);
mkdirSync(runtime, { recursive: true });
const output = join(project, "verification/state-v06-test.txt");
const lines = [`开始 ${stamp()}`, `运行目录 ${runtime}`];
const workerRuns = [];
let passed = 0;
const optionsAt = (name) => ({ statePath: join(runtime, name, "state.json") });
const json = (path) => JSON.parse(readFileSync(path, "utf8"));
async function test(name, fn) {
  await fn();
  passed++;
  lines.push(`PASS ${name}`);
  console.log(`PASS ${name}`);
}
async function worker(options, mode, id) {
  const child = spawn(process.execPath, [self, "--worker", options.statePath, mode, String(id)], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  let stdout = "", stderr = "";
  child.stdout.on("data", (chunk) => { stdout += chunk; });
  child.stderr.on("data", (chunk) => { stderr += chunk; });
  const exit = await new Promise((done, fail) => { child.on("close", done); child.on("error", fail); });
  workerRuns.push({ mode, id, exit, stdout, stderr });
  assert.equal(exit, 0, stderr);
}
let deadPid;
try {
  await test("默认计数与64位哈希文件名，counter只有版本和数字", async () => {
    const options = optionsAt("defaults"), key = "t:含有敏感会话名/../test";
    const empty = readSession(options, key);
    assert.equal(empty.record, null);
    assert.equal(empty.counters.version, 6);
    assert.equal(Object.keys(empty.counters).length, 12);
    for (const [field, value] of Object.entries(empty.counters)) assert.equal(value, field === "version" ? 6 : 0);
    const paths = statePaths(options, key);
    assert.match(paths.hash, /^[a-f0-9]{64}$/);
    assert.equal(paths.snapshot.endsWith(`${paths.hash}.json`), true);
    await withSessionLock(options, key, () => writeSession(options,
      { key, title: "应保留标题", replies: 88, attempts: 99, version: "旧资料" }, { ...empty.counters, attempts: 3, replies: 4 }));
    assert.deepEqual(json(paths.root), { version: 6 });
    assert.deepEqual(json(paths.record), { key, title: "应保留标题" });
    assert.equal(json(paths.counters).attempts, 3);
    assert.equal(readFileSync(paths.counters, "utf8").includes(key), false);
    assert.equal(Object.values(json(paths.counters)).every((value) => typeof value === "number"), true);
    assert.equal(readdirSync(dirname(paths.counters)).every((name) => /^[a-f0-9]{64}\.json$/.test(name)), true);
  });

  await test("旧数组可读，迁移补缺不覆盖新计数/资料，旧16位快照原字节复制", async () => {
    const options = optionsAt("migration"), key = "legacy-key", otherKey = "already-new";
    const old = [{ key, replies: 12, steps: 18, compactions: 2, title: "旧标题" }, { key: otherKey, replies: 2, title: "不应覆盖" }];
    const paths = statePaths(options, key), other = statePaths(options, otherKey);
    writeAtomic(paths.root, old);
    writeAtomic(paths.legacySnapshot, Buffer.from('{"request":{"input":"旧快照"}}\r\n'));
    writeSession(options, { key: otherKey, title: "已有新资料" }, { attempts: 100, replies: 99, compactions: 9 });
    assert.equal(readSession(options, key).counters.attempts, 12);
    assert.equal(readSessions(options).find((row) => row.key === otherKey).attempts, 100);
    await Promise.all([ensureState(options), ensureState(options), ensureState(options)]);
    assert.equal(readSession(options, key).counters.lifetimeAttempts, 12);
    assert.equal(readSession(options, otherKey).counters.attempts, 100);
    assert.equal(readSession(options, otherKey).record.title, "已有新资料");
    assert.equal(readFileSync(paths.snapshot).equals(readFileSync(paths.legacySnapshot)), true);
    assert.equal(readSessions(options).length, 2);
    writeAtomic(paths.root, old);
    await ensureState(options);
    assert.equal(readSession(options, otherKey).counters.attempts, 100);
    assert.equal(existsSync(other.counters), true);
  });

  await test("四个真实子进程并发修改同会话，80次尝试无丢失", async () => {
    const options = optionsAt("concurrent");
    await Promise.all(Array.from({ length: 4 }, (_, index) => worker(options, "counter", index)));
    const session = readSession(options, "concurrent-session");
    assert.equal(session.counters.attempts, 80);
    assert.equal(session.counters.steps, 80);
    assert.equal(readSessions(options)[0].attempts, 80);
    assert.deepEqual(readdirSync(join(dirname(options.statePath), "locks")), []);
  });

  const child = spawn(process.execPath, ["-e", "process.exit(0)"], { windowsHide: true, stdio: "ignore" });
  deadPid = child.pid;
  await new Promise((done) => child.on("close", done));
  const staleLock = (path, token) => {
    writeAtomic(path, { pid: deadPid, token, createdAt: Date.now() - 10_000 });
    utimesSync(path, new Date(Date.now() - 10_000), new Date(Date.now() - 10_000));
  };
  await test("死PID陈旧锁和回收者遗留守卫锁均可回收，竞争后计数正确", async () => {
    const options = optionsAt("stale"), key = "stale-session";
    await ensureState(options);
    const paths = statePaths(options, key);
    staleLock(paths.lock, "dead-owner");
    const fingerprint = createHash("sha256").update(readFileSync(paths.lock, "utf8")).digest("hex");
    staleLock(`${paths.lock}.${fingerprint.slice(0, 24)}.reap`, "dead-reaper");
    await Promise.all(Array.from({ length: 5 }, () => withSessionLock(options, key, async () => {
      const current = readSession(options, key);
      await delay(3);
      current.counters.attempts++;
      writeSession(options, current.record ?? { key }, current.counters);
    })));
    assert.equal(readSession(options, key).counters.attempts, 5);
    assert.deepEqual(readdirSync(dirname(paths.lock)), []);
  });

  await test("活PID的旧锁不能按时间抢占，释放后等待者才进入", async () => {
    const options = optionsAt("live"), key = "live-session";
    await ensureState(options);
    const paths = statePaths(options, key);
    writeAtomic(paths.lock, { pid: process.pid, token: "live-owner", createdAt: Date.now() - 600_000 });
    utimesSync(paths.lock, new Date(Date.now() - 600_000), new Date(Date.now() - 600_000));
    let acquired = false;
    const waiter = withSessionLock(options, key, () => { acquired = true; });
    await delay(150);
    assert.equal(acquired, false);
    assert.equal(json(paths.lock).token, "live-owner");
    unlinkSync(paths.lock);
    await waiter;
    assert.equal(acquired, true);
  });

  await test("异常释放自己的锁；token被替换时绝不删除别人的锁", async () => {
    const options = optionsAt("ownership"), key = "owner-session", paths = statePaths(options, key);
    await assert.rejects(withSessionLock(options, key, () => { throw new Error("验证异常"); }), /验证异常/);
    assert.equal(existsSync(paths.lock), false);
    await withSessionLock(options, key, () => writeAtomic(paths.lock, { pid: process.pid, token: "replacement", createdAt: Date.now() }));
    assert.equal(json(paths.lock).token, "replacement");
    unlinkSync(paths.lock);
  });

  await test("四进程并发日志无丢失，旧日志裁剪，超长条目有界", async () => {
    const options = optionsAt("logs"), dir = dirname(options.statePath);
    await Promise.all(Array.from({ length: 4 }, (_, index) => worker(options, "log", index)));
    const rows = () => readFileSync(join(dir, "events.jsonl"), "utf8").trim().split("\n").map(JSON.parse);
    assert.equal(rows().length, 80);
    assert.equal(new Set(rows().map((row) => `${row.worker}:${row.index}`)).size, 80);
    await appendBounded(options, "events.jsonl", { kind: "last", at: stamp() }, 7);
    assert.equal(rows().length, 7);
    assert.equal(rows().at(-1).kind, "last");
    await appendBounded(options, "events.jsonl", { kind: "large", at: stamp(), text: "长".repeat(100_000) }, 7);
    assert.equal(rows().length, 7);
    assert.equal(rows().at(-1).truncated, true);
    assert.equal(rows().at(-1).originalBytes > 64 * 1024, true);
    await assert.rejects(appendBounded(options, "../escape.jsonl", {}, 7), /日志文件/);
    assert.deepEqual(readdirSync(join(dir, "locks")), []);
  });

  lines.push(`全部通过 ${passed} 项；真实模型调用 0 次；结束 ${stamp()}`);
  console.log(lines.at(-1));
} catch (error) {
  lines.push(`FAIL ${error.stack}`);
  console.error(error);
  process.exitCode = 1;
} finally {
  writeFileSync(output, lines.join("\n") + "\n");
  writeFileSync(join(project, "verification/state-v06-workers.json"), JSON.stringify({ at: stamp(), runs: workerRuns }, null, 2) + "\n");
}
