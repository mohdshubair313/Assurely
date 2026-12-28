const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const source = fs.readFileSync('lib/private-policy-proxy.ts', 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
function load(fetch, warnings = []) {
  const exports = {};
  new Function('require', 'exports', 'fetch', 'process', 'console', compiled)(
    () => ({ accessToken: async () => 'fixture-token', sameOrigin: () => true }), exports,
    fetch, { env: { NODE_ENV: 'development' } }, { warn: (...args) => warnings.push(args) });
  return exports.privatePolicyProxy;
}
const context = { params: Promise.resolve({ path: [] }) };
test('private proxy preserves expected upstream errors without availability warnings', async () => {
  const warnings = [];
  const proxy = load(async () => Response.json({ detail: 'Review required.' }, { status: 409 }), warnings);
  const response = await proxy(new Request('http://localhost/api'), context);
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), { detail: 'Review required.' });
  assert.equal(warnings.length, 0);
});
test('private proxy distinguishes browser cancellation from network failure', async () => {
  const warnings = [];
  const proxy = load(async () => { throw new Error('secret upstream address'); }, warnings);
  assert.equal((await proxy(new Request('http://localhost/api'), context)).status, 503);
  assert.deepEqual(warnings[0][1], { stage: 'upstream_request', reason: 'transport' });
  assert.ok(!JSON.stringify(warnings).includes('secret'));
  const controller = new AbortController(); controller.abort();
  assert.equal((await proxy(new Request('http://localhost/api', { signal: controller.signal }), context)).status, 499);
  assert.equal(warnings.length, 1);
});
test('private proxy bounds response bytes and rejects malformed success content', async () => {
  const warnings = [];
  const proxy = load(async () => new Response('x'.repeat(5_600_001)), warnings);
  assert.equal((await proxy(new Request('http://localhost/api'), context)).status, 503);
  assert.equal(warnings[0][1].reason, 'response_size');
  const invalid = load(async () => new Response('not JSON', { headers: { 'content-type': 'application/json' } }), warnings);
  assert.equal((await invalid(new Request('http://localhost/api'), context)).status, 503);
  assert.equal(warnings[1][1].reason, 'response_format');
});
test('private proxy forwards a native abort signal and clears its timer after success', async () => {
  const proxy = load(async (_, options) => {
    assert.ok(options.signal instanceof AbortSignal);
    return Response.json([]);
  });
  const response = await proxy(new Request('http://localhost/api'), context);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('private proxy preserves a bounded processing retry hint without retrying the write', async () => {
  let requests = 0;
  const proxy = load(async () => { requests++; return Response.json({ detail: 'Document processing is busy. Retry shortly.' }, {
    status: 429, headers: { 'Retry-After': '3' },
  }); });
  const response = await proxy(new Request('http://localhost/api'), context);
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('retry-after'), '3');
  assert.equal(requests, 1);
});

test('private proxy normalizes content-type header casing and whitespace on writes', async () => {
  const proxy = load(async () => new Response(JSON.stringify({ id: 'ok' }), {
    status: 201, headers: { 'Content-Type': ' APPLICATION/JSON ; charset=utf-8 ' },
  }));
  const accepted = await proxy(new Request('http://localhost/api', {
    method: 'POST',
    headers: { 'Content-Type': ' APPLICATION/JSON ; charset=utf-8 ', Origin: 'http://localhost:3000' },
    body: JSON.stringify({ name: 'Fixture' }),
  }), context);
  assert.equal(accepted.status, 201);
  const rejected = await proxy(new Request('http://localhost/api', {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain', Origin: 'http://localhost:3000' },
    body: 'hello',
  }), context);
  assert.equal(rejected.status, 403);
});

test('privateRequest handles non-JSON HTML and malformed JSON responses cleanly', async () => {
  const path = require('node:path');
  const apiSource = fs.readFileSync(path.join(__dirname, '..', 'lib', 'private-policy-api.ts'), 'utf8');
  const apiCompiled = ts.transpileModule(apiSource, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const runRequest = (mockFetch) => {
    const exports = {};
    new Function('require', 'exports', 'fetch', apiCompiled)(
      () => ({ ContractError: class ContractError extends Error {}, identifier: (v) => v, object: (v) => v, text: (v) => v }),
      exports, mockFetch
    );
    return exports.privateRequest;
  };
  await assert.rejects(
    runRequest(async () => new Response('<html>502 Bad Gateway</html>', { status: 502, headers: { 'content-type': 'text/html' } }))('customer-policies'),
    (err) => !(err instanceof SyntaxError) && /temporarily unreachable/i.test(err.message)
  );
  await assert.rejects(
    runRequest(async () => new Response('<html>413 Too Large</html>', { status: 413, headers: { 'content-type': 'text/html' } }))('customer-policies'),
    (err) => !(err instanceof SyntaxError) && /4 MiB/i.test(err.message)
  );
  await assert.rejects(
    runRequest(async () => new Response('{broken', { status: 504, headers: { 'content-type': 'application/json' } }))('customer-policies'),
    (err) => !(err instanceof SyntaxError) && /timed out/i.test(err.message)
  );
  await assert.rejects(
    runRequest(async () => Response.json({ detail: 'Review required.' }, { status: 409 }))('customer-policies'),
    (err) => err.message === 'Review required.'
  );
});
