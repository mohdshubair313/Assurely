// Run only against the explicit localhost acceptance entry, never a live service.
import assert from 'node:assert/strict';
const origin = 'http://127.0.0.1:8793';
async function call(action, payload = {}) {
  const response = await fetch(`${origin}/${action}`, {method: 'POST',
    body: JSON.stringify({max_calls: 100000, max_tokens: 1000000, ...payload})});
  assert.equal(response.status, 200);
  return response.json();
}
const before = await call('stats');
const minute = Math.floor(Date.now() / 60000);
const results = await Promise.all(Array.from({length: 20}, () => call('call', {
  max_calls: before.calls_used_minute + 2,
})));
assert.equal(Math.floor(Date.now() / 60000), minute, 'Repeat test away from minute boundary');
assert.equal(results.filter(result => result.allowed).length, 2);
const maxTokens = before.tokens_used_session + 100;
assert.equal((await call('tokens', {max_tokens: maxTokens, tokens: 80})).allowed, true);
assert.equal((await call('tokens', {max_tokens: maxTokens, tokens: 30})).allowed, false);
const after = await call('stats');
assert.equal(after.tokens_used_session, before.tokens_used_session + 110);
console.log(JSON.stringify({runtime: 'actual local workerd with SQLite Durable Object',
  concurrent_calls: 20, allowed: 2, tokens_before: before.tokens_used_session,
  tokens_after: after.tokens_used_session, accepted: true}));
