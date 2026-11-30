import test from 'node:test';
import assert from 'node:assert/strict';
import limiter from './support/live-rate-limit.cjs';

const response = (status, retryAfter) => ({ status: () => status, headers: () => ({'retry-after': retryAfter}), dispose: async () => {} });

test('live requests retry only a rejected 429 and preserve the eventual business response', async () => {
  const replies = [response(429), response(409)]; const waits = [];
  const result = await limiter.withRateLimit(async () => replies.shift(), {wait: async ms => waits.push(ms), log: () => {}});
  assert.equal(result.status(), 409); assert.deepEqual(waits, [61000]); assert.equal(replies.length, 0);
});

test('Retry-After seconds and HTTP dates are respected with a bounded wait', async () => {
  for (const [header, expected] of [['4', 5000], ['Thu, 01 Jan 2026 00:00:05 GMT', 6000], ['999999', 120000], ['invalid', 61000]]) {
    const replies = [response(429, header), response(204)]; const waits = [];
    await limiter.withRateLimit(async () => replies.shift(), {now: () => Date.parse('2026-01-01T00:00:00Z'), wait: async ms => waits.push(ms), log: () => {}});
    assert.deepEqual(waits, [expected]);
  }
});

test('persistent rate limits stop after the retry budget', async () => {
  let calls = 0; const waits = [];
  const result = await limiter.withRateLimit(async () => { calls++; return response(429); }, {wait: async ms => waits.push(ms), log: () => {}});
  assert.equal(result.status(), 429); assert.equal(calls, 3); assert.equal(waits.length, 2);
});

test('transport failures and non-429 failures are never retried', async () => {
  for (const status of [400, 401, 404, 409, 500, 503]) {
    let calls = 0;
    const result = await limiter.withRateLimit(async () => { calls++; return response(status); });
    assert.equal(calls, 1); assert.equal(result.status(), status);
  }
  let calls = 0;
  await assert.rejects(limiter.withRateLimit(async () => { calls++; throw new Error('connection lost'); }), /connection lost/);
  assert.equal(calls, 1);
});
