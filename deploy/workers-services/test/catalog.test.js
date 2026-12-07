import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {ClauseCatalog} from '../src/index.js';

function fixture() {
  const values = new Map();
  const storage = {async get(key) {return structuredClone(values.get(key));},
    async put(key, value) {values.set(key, structuredClone(value));},
    async delete(key) {values.delete(key);}, async transaction(fn) {return fn(this);}};
  return {object: new ClauseCatalog({storage}), storage};
}
const claim = 'SYNTHETIC reviewed source clause with page-specific provenance.';
const record = () => ({id: '1'.repeat(64), claim, product_name: 'Synthetic Health Plan',
  source: 'Synthetic policy page 2', url: 'https://example.com/synthetic',
  last_verified: '2026-12-01', version_hash: '2'.repeat(64),
  indexed_content_hash: createHash('sha256').update(claim).digest('hex')});
const post = (path, body) => new Request('https://private-catalog' + path, {
  method: 'POST', body: JSON.stringify(body)});

test('catalog is unavailable before explicit publication and persists canonical records', async () => {
  const {object, storage} = fixture();
  assert.equal((await object.fetch(new Request('https://private-catalog/manifest'))).status, 503);
  const original = record();
  const published = await object.fetch(post('/publish', {records: [original]}));
  assert.equal(published.status, 200);
  const manifest = await published.json();
  assert.equal(manifest.dimensions, 384);
  const restarted = new ClauseCatalog({storage});
  const result = await (await restarted.fetch(post('/records', {ids: [original.id]}))).json();
  assert.equal(result.revision, manifest.revision);
  assert.deepEqual(result.records[original.id], original);
});
test('tampered content, missing provenance, private namespace fields and insecure URLs are rejected', async () => {
  for (const mutate of [r => {r.claim += ' tampered';}, r => {r.version_hash = '';},
    r => {r.user_id = 'private-owner';}, r => {r.url = 'http://example.com';},
    r => {r.last_verified = 'not-a-date';}]) {
    const {object} = fixture();
    const value = record();
    mutate(value);
    assert.equal((await object.fetch(post('/publish', {records: [value]}))).status, 400);
  }
});
test('old vector IDs cannot read records from the replacement corpus', async () => {
  const {object} = fixture();
  const first = record();
  await object.fetch(post('/publish', {records: [first]}));
  const second = {...record(), id: '3'.repeat(64)};
  await object.fetch(post('/publish', {records: [second]}));
  const result = await (await object.fetch(post('/records', {ids: [first.id]}))).json();
  assert.deepEqual(result.records, {});
});
