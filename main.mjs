// Entry point Magpie's plugin host loads. Besides being an OpenCode-style
// plugin (it needs no provider hooks), it starts the page's local service
// with the options the user set, when the page's HTML is first served.
// Magpie only treats magpie.page.service as real when the package has a
// main or exports entry, so this file is what makes 127.0.0.1:3491 (or
// the port in `port`) answer.

import * as hooks from "./session-handoff.hooks.mjs";
import { startService } from "./server.mjs";

let starting = null;
let service = null;

async function boot(options) {
  if (service) return service;
  if (starting) return starting;
  starting = startService(options, {
    adminInit: hooks.adminInit,
    adminAction: hooks.adminAction,
  })
    .then((svc) => {
      service = svc;
      return svc;
    })
    .catch((e) => {
      console.error(`[session-handoff] page service failed: ${e?.message ?? e}`);
      starting = null;
      return null;
    });
  return starting;
}

export default {
  id: "magpie-session-handoff",
  async server(_input, options = {}) {
    // Let the host's page wait finish with the service actually
    // listening: a page that redirects to a refused port never retries.
    await boot(options);
    return {};
  },
};
