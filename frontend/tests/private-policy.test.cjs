const { test } = require('node:test');
const assert = require('node:assert/strict');
const { privateAnswer } = require('../../artifacts/private-policy-client/private-policy-api.js');
const { paise, missingPolicyInputs } = require('../../artifacts/private-policy-client/private-policy-inputs.js');
const policyId = 'abcdef01-0000-4000-8000-000000000456';
const memberId = 'abcdef01-0000-4000-8000-000000000123';
const documentId = 'abcdef01-0000-4000-8000-000000000999';
const source = { policy_id: policyId, document_id: documentId, pdf_page: 2, clause: 'Synthetic fixture clause',
  quote: 'Synthetic clause text', last_verified: '2026-12-02',
  url: `/api/backend/customer-policies/${policyId}/documents/${documentId}/file#page=2` };
const reply = { turn_id: memberId, policy_id: policyId, member_id: memberId, question: 'Synthetic waiting question',
  status: 'answered', delivery_hold: false, explanation: 'Synthetic explanation', simulated: false,
  display_until: new Date(Date.now() + 10000).toISOString(), supporting_clauses: [], review_reference: null,
  missing_inputs: [], claims: [{ text: 'Synthetic explanation', sources: [source] }], calculations: [] };

test('private answers bind policy and member and require a dated exact-document page link', () => {
  assert.equal(privateAnswer(reply, policyId, memberId).claims[0].sources[0].pdf_page, 2);
  assert.throws(() => privateAnswer(reply, memberId));
  assert.throws(() => privateAnswer(reply, policyId, documentId));
  for (const update of [{ url: 'https://untrusted.invalid/file.pdf' }, { url: source.url.replace('page=2', 'page=1') }, { last_verified: 'unknown' }]) {
    assert.throws(() => privateAnswer({ ...reply, claims: [{ text: 'Synthetic', sources: [{ ...source, ...update }] }] }, policyId));
  }
  assert.throws(() => privateAnswer({ ...reply, display_until: new Date(Date.now() + 3600000).toISOString() }, policyId));
});

test('held answers never return hidden factual conclusions or arithmetic', () => {
  const held = privateAnswer({ ...reply, status: 'review_required', delivery_hold: true,
    calculations: [{ hidden: 'unsupported amount' }], supporting_clauses: [source] }, policyId);
  assert.deepEqual(held.claims, []); assert.deepEqual(held.calculations, []);
  assert.equal(held.supporting_clauses.length, 1);
  assert.throws(() => privateAnswer({ ...reply, status: 'review_required' }, policyId));
});

test('INR conversion uses exact paise and rejects ambiguous amounts', () => {
  assert.equal(paise('1000.01'), 100001); assert.equal(paise('0.1'), 10);
  for (const value of ['1,000', '-1', '0.001', '1e3', '', 'Infinity']) assert.throws(() => paise(value));
});

test('history requires explicit confirmation and rejects a foreign member before submission', () => {
  const answer = { ...reply, missing_inputs: [{ key: 'history_confirmed', kind: 'history', label: 'Confirm history' }] };
  const policy = { members: [{ id: memberId }] };
  assert.throws(() => missingPolicyInputs(answer, {}, policy));
  assert.deepEqual(missingPolicyInputs(answer, { [`${memberId}:history_confirmed`]: 'true' }, policy), { history_confirmed: true, claims: [] });
  assert.throws(() => missingPolicyInputs(answer, { [`${memberId}:history_confirmed`]: 'true',
    [`${memberId}:history_count`]: '1', [`${memberId}:claim_0_member`]: documentId }, policy));
});

 test('private policy identity preserves health defaults and requires life product identity', () => {
  const { privatePolicy } = require('../../artifacts/private-policy-client/private-policy-api.js');
  const base = {id:policyId,name:'Fixture',employer:false,revision:1,documents:[],members:[],review:null};
  assert.equal(privatePolicy(base).product_kind,'health');
  assert.throws(() => privatePolicy({...base,product_kind:'life'}));
  const result = privatePolicy({...base,product_kind:'life',product_uin:'SYNTHETIC-UIN',wording_version:'v1',selected_option:'Fixture option'});
  assert.equal(result.selected_option,'Fixture option');
  assert.throws(() => privatePolicy({...base,product_kind:'unsupported'}));
 });
