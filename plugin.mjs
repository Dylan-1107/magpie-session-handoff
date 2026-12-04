import { startService } from './lib/service.mjs';

let running;
export default {
  id: 'magpie-session-handoff',
  async server(_input, options = {}) {
    running ||= startService(options).catch(error => { running = null; throw error; });
    await running;
    return {};
  },
};
