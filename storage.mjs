// 钩子和页面服务共用的文件协议；密钥只留在原来的凭据文件。
import { closeSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import { resolveOptions } from "./pressure.mjs";

export const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
export function workDir(options = {}) {
  return resolve(process.env.MAGPIE_HANDOFF_WORKDIR || (options.statePath ? dirname(options.statePath) : join(homedir(), ".config", "magpie", "plugin-work", "session-handoff")));
}
export function stateFile(options = {}) {
  return process.env.MAGPIE_HANDOFF_WORKDIR ? join(workDir(options), "state.json") : options.statePath || join(workDir(options), "state.json");
}
export function readJSON(path, fallback = {}) {
  try { return JSON.parse(readFileSync(path, "utf8")); } catch { return fallback; }
}
export function atomicJSON(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  const temp = `${path}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    writeFileSync(temp, JSON.stringify(value, null, 2) + "\n", { mode: 0o600 });
    renameSync(temp, path);
  } finally {
    try { unlinkSync(temp); } catch {}
  }
}

const overridesCache = new Map();
export function overrides(options = {}) {
  const file = join(workDir(options), "overrides.json");
  try {
    const st = statSync(file);
    const sig = `${st.mtimeMs}|${st.ctimeMs}|${st.size}|${st.ino}`;
    if (overridesCache.get(file)?.sig === sig) return overridesCache.get(file).value;
    const raw = JSON.parse(readFileSync(file, "utf8"));
    const value = isObject(raw) ? raw : {};
    overridesCache.set(file, { sig, value });
    return value;
  } catch {
    overridesCache.delete(file);
    return {};
  }
}
export function effectiveOptions(options = {}) {
  return resolveOptions({ ...options, ...overrides(options) });
}
export function commands(options = {}) {
  const value = readJSON(join(workDir(options), "commands.json"));
  return isObject(value) ? value : {};
}
export function updateCommands(options, update) {
  const dir = workDir(options);
  mkdirSync(dir, { recursive: true });
  const lock = join(dir, "commands.lock");
  let fd;
  try {
    // 两个宿主/服务同时操作时不覆盖别人的命令；钩子拿不到锁照常放行。
    try { if (Date.now() - statSync(lock).mtimeMs > 30000) unlinkSync(lock); } catch {}
    fd = openSync(lock, "wx", 0o600);
    const value = commands(options);
    update(value);
    atomicJSON(join(dir, "commands.json"), value);
    return value;
  } finally {
    if (fd !== undefined) { closeSync(fd); try { unlinkSync(lock); } catch {} }
  }
}
