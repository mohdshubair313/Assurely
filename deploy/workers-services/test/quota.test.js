import test from 'node:test';
import assert from 'node:assert/strict';
import worker, {SessionQuota} from '../src/index.js';

function fixture() {
  const values = new Map();
  let queue = Promise.resolve();
  const storage = {async get(k) { return structuredClone(values.get(k)); },
    async put(k, v) { values.set(k, structuredClone(v)); }, async delete(k) { values.delete(k); },
    async setAlarm(v) { this.alarm = v; }, transaction(fn) {
      const result = queue.then(() => fn(this));
      queue = result.catch(() => {});
      return result;
    }};
  return {storage, object: new SessionQuota({storage})};
}
const request = (action, extra = {}) => new Request(`https://internal/${action}`, {
  method: 'POST', body: JSON.stringify({max_calls: 2, max_tokens: 100, ...extra}),
});

test('there is no public quota API', async () => {
  assert.equal((await worker.fetch(request('call'))).status, 404);
});
test('concurrent calls share an atomic fixed-minute budget and survive recreation', async () => {
  const {storage, object} = fixture();
  const results = await Promise.all(Array.from({length: 12}, async () =>
    (await object.fetch(request('call'))).json()));
  assert.equal(results.filter(r => r.allowed).length, 2);
  const restarted = new SessionQuota({storage});
  const stats = await (await restarted.fetch(request('stats'))).json();
  assert.equal(stats.calls_used_minute, 12);
  assert.equal(stats.calls_remaining_minute, 0);
});
test('token usage cannot be erased by calls or object restarts', async () => {
  const {storage, object} = fixture();
  assert.equal((await (await object.fetch(request('tokens', {tokens: 80}))).json()).allowed, true);
  const restarted = new SessionQuota({storage});
  const result = await (await restarted.fetch(request('tokens', {tokens: 30}))).json();
  assert.equal(result.allowed, false);
  assert.equal(result.tokens_used_session, 110);
});
test('expiration and cleanup remain durable', async () => {
  const {storage, object} = fixture();
  await object.fetch(request('tokens', {tokens: 50}));
  const original = Date.now;
  Date.now = () => storage.alarm + 1;
  try { await object.alarm(); } finally { Date.now = original; }
  assert.equal(await storage.get('quota'), undefined);
  assert.equal((await (await object.fetch(request('stats'))).json()).tokens_used_session, 0);
});
test('malformed, oversized and invalid token inputs fail closed', async () => {
  const {object} = fixture();
  for (const tokens of [-1, 1.5, 1e12, '10'])
    assert.equal((await object.fetch(request('tokens', {tokens}))).status, 400);
  assert.equal((await object.fetch(new Request('https://internal/call', {
    method: 'POST', body: 'x'.repeat(513),
  }))).status, 413);
});
