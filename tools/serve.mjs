// Run the page service on its own against a state file, for a quick look
// without Magpie. Point MSH_OPTIONS_PATH at a JSON file of options, or let
// it default to ~/.config/magpie/plugin-work/session-handoff/ui-options.json.
//
// Usage: node tools/serve.mjs

import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import { startService } from "../server.mjs";

const fallback = join(homedir(), ".config", "magpie", "plugin-work", "session-handoff", "ui-options.json");
const file = process.env.MSH_OPTIONS_PATH || fallback;
const options = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
if (process.env.MSH_STATE_PATH) options.statePath = process.env.MSH_STATE_PATH;
process.env.MSH_OPTIONS_PATH = file;
const port = Number(process.env.MSH_PORT || options.port || 3491);
await startService({ ...options, port }, null, { standalone: true });
console.log(`page service on http://127.0.0.1:${port}/`);
