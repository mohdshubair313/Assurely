import test from 'node:test';
import assert from 'node:assert/strict';
import worker, {Recovery} from '../src/index.js';

const id = '00000000-0000-4000-8000-000000000123';
function fixture() {
  const values = new Map();
  const storage = {alarm: null, async get(k) { return values.get(k); },
    async put(k, v) { values.set(k, v); }, async getAlarm() { return this.alarm; },
    async setAlarm(v) { this.alarm = v; }, async deleteAlarm() { this.alarm = null; },
    async transaction(fn) { return fn(this); }};
  const env = {BACKEND_ORIGIN: 'https://backend.example', RECOVERY_SERVICE_TOKEN: 'r'.repeat(40),
    BACKEND_GATEWAY_TOKEN: 'g'.repeat(40), SCHEDULER_TOKEN: 's'.repeat(40)};
  return {storage, env, object: new Recovery({storage}, env)};
}
test('public requests without the dedicated token never touch the binding', async () => {
  const {env} = fixture();
  assert.equal((await worker.fetch(new Request('https://scheduler.example/wake',
    {method: 'POST'}), env)).status, 403);
});
test('expired automatic retries still leave a durable future alarm', async () => {
  const {object, storage} = fixture();
  await object.fetch(new Request(`https://internal/${id}`));
  const original = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('outage'); };
  try {
    await assert.rejects(object.alarm());
    assert.ok(storage.alarm > Date.now() + 50000);
  } finally { globalThis.fetch = original; }
});
test('completed session stops alarms and duplicate completion stays harmless', async () => {
  const {object, storage} = fixture();
  await object.fetch(new Request(`https://internal/${id}`));
  const original = globalThis.fetch;
  globalThis.fetch = async () => Response.json({next_at: null});
  try {
    await object.alarm();
    assert.equal(storage.alarm, null);
    await object.alarm();
    assert.equal(storage.alarm, null);
  } finally { globalThis.fetch = original; }
});
test('a wake during an in-flight completion cannot be erased by its stale result', async () => {
  const {object, storage} = fixture();
  await object.fetch(new Request(`https://internal/${id}`));
  const original = globalThis.fetch;
  globalThis.fetch = async () => {
    await object.fetch(new Request(`https://internal/${id}`));
    return Response.json({next_at: null});
  };
  try {
    await object.alarm();
    assert.ok(storage.alarm >= Date.now());
    assert.ok(storage.alarm < Date.now() + 2000);
  } finally { globalThis.fetch = original; }
});
test('discovery failures cannot declare healthy or lose the safety alarm', async () => {
  const {object, storage} = fixture();
  const original = globalThis.fetch;
  globalThis.fetch = async () => Response.json({sessions: ['not-a-uuid'], cursor: null});
  try {
    await assert.rejects(object.alarm());
    assert.equal((await object.fetch(new Request('https://internal/health'))).status, 503);
    assert.ok(storage.alarm);
  } finally { globalThis.fetch = original; }
});
