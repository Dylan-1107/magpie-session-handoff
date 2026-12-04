// Start the fixture gateway, the fixture S3 bucket and the page service
// on 3493. This is the verification instance: it never touches the shared
// Magpie on 3425, its plugin host or its options.
//
// Usage:
//   node tools/fixture.mjs
//   node tools/serve-fixture.mjs

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { startMockGateway, startMockS3 } from "./mock-servers.mjs";
import { startService } from "../server.mjs";

const ROOT = resolve(".fixture");
const statePath = resolve(ROOT, "state", "state.json");
const optionsPath = resolve(ROOT, "state", "ui-options.json");
if (!existsSync(statePath) || !existsSync(optionsPath)) {
  console.error("fixture missing: run `node tools/fixture.mjs` first");
  process.exit(1);
}

process.env.MSH_MACHINE = "fixture-pc";
process.env.MSH_GATEWAY = "http://127.0.0.1:4390";
process.env.MSH_PORT = "3493";
process.env.MSH_STATE_PATH = statePath;
process.env.MSH_OPTIONS_PATH = optionsPath;
process.env.MSH_DISPLAY_ROOT = ROOT;
process.env.MSH_HTTP_LOG = "1";

const options = JSON.parse(readFileSync(optionsPath, "utf8"));
options.statePath = statePath;
options.port = 3493;
options.summaryEndpoint = "http://127.0.0.1:4391";
options.summaryBucket = "fixture-bucket";
options.summaryAccessKey = "FIXTUREACCESSKEY";
options.summarySecretKey = "FIXTURESECRETKEY";

const gateway = await startMockGateway(4390);
const s3 = await startMockS3(4391);
const service = await startService(options, null, { standalone: true });

console.log("fixture ready:");
console.log("  page      http://127.0.0.1:3493/");
console.log("  catalog   http://127.0.0.1:4390/v1/models");
console.log("  summaries http://127.0.0.1:4391/fixture-bucket/");
console.log("  state     " + statePath);

const stop = async () => {
  await service.close().catch(() => {});
  gateway.close();
  s3.close();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
