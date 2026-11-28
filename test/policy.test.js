'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadPolicy, stripJsonComments } = require('../src/policy');

test('the shipped example policy loads despite its // comments', () => {
  const policy = loadPolicy(path.join(__dirname, '..', 'policy.example.json'));
  assert.equal(policy.killSwitch, false);
  assert.equal(policy.limits.perTxCap, '1.00');
  assert.equal(policy.limits.dailyCap, '5.00');
  assert.equal(policy.limits.approvalThreshold, '0.75');
  assert.deepEqual(policy.allowlist.recipients, []);
  assert.deepEqual(policy.allowlist.contracts, [{ contract: '0x0000000000000000000000000000000000000000', methods: ['release'] }]);
  assert.deepEqual(policy.denylist.accounts, []);
});

test('comment stripping does not eat // inside strings', () => {
  const out = stripJsonComments('{"a": "https://x.test"} // trailing comment');
  assert.deepEqual(JSON.parse(out), { a: 'https://x.test' });
});

test('an invalid limit value fails loudly at load time', () => {
  const { normalizePolicy } = require('../src/policy');
  assert.throws(() => normalizePolicy({ limits: { perTxCap: 'lots' } }), /perTxCap/);
});
