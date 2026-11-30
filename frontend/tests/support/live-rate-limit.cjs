const { setTimeout: sleep } = require('node:timers/promises');

// A 429 is rejected before the handler runs, so only that response can be retried here.
async function withRateLimit(send, { wait = sleep, log = console.log, retries = 2, now = Date.now } = {}) {
  for (let attempt = 0; ; attempt++) {
    const response = await send();
    if (response.status() !== 429 || attempt >= retries) return response;
    const header = response.headers()['retry-after'];
    const seconds = header?.trim() ? Number(header) : NaN;
    const advertised = Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : Date.parse(header) - now();
    const delay = Number.isFinite(advertised) && advertised > 0 ? Math.min(advertised + 1000, 120000) : 61000;
    log(`HTTP 429: waiting ${Math.ceil(delay / 1000)}s before retry ${attempt + 1}/${retries}.`);
    await response.dispose();
    await wait(delay);
  }
}

module.exports = { withRateLimit };
