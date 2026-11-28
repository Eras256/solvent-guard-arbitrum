'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { evaluateIntent } = require('../src/evaluate');
const { normalizePolicy } = require('../src/policy');

const policy = normalizePolicy({
  killSwitch: false,
  limits: { perTxCap: '1.00', dailyCap: '5.00', approvalThreshold: '0.75' },
  allowlist: {
    recipients: ['research-provider.testnet'],
    contracts: [{ contract: 'usdc.testnet', methods: ['ft_transfer'] }],
  },
  denylist: { accounts: ['known-scam.testnet'], contracts: [] },
});

const pay = (amount, extra = {}) => ({
  kind: 'transfer',
  to: 'research-provider.testnet',
  amount,
  asset: 'NEAR',
  ...extra,
});

test('in-policy payment is allowed', () => {
  const r = evaluateIntent(policy, pay('0.50'));
  assert.equal(r.decision, 'allow');
  assert.ok(r.reasons.length >= 1);
});

test('per-tx cap: over the cap is denied, exactly at the cap is not denied for cap reasons', () => {
  const over = evaluateIntent(policy, pay('1.50'));
  assert.equal(over.decision, 'deny');
  assert.ok(over.reasons.some((x) => x.startsWith('per-tx-cap')));

  const atCap = evaluateIntent(policy, pay('1.00'));
  assert.ok(!atCap.reasons.some((x) => x.startsWith('per-tx-cap')));
  // 1.00 is at/above the 0.75 approval threshold, so it routes to a human.
  assert.equal(atCap.decision, 'needs_human');
});

test('approval threshold: at/above needs a human, below is allowed', () => {
  assert.equal(evaluateIntent(policy, pay('0.75')).decision, 'needs_human');
  assert.equal(evaluateIntent(policy, pay('0.90')).decision, 'needs_human');
  assert.equal(evaluateIntent(policy, pay('0.74')).decision, 'allow');
});

test('daily cap: spentToday from the ledger counts against the cap', () => {
  const over = evaluateIntent(policy, pay('0.50'), { spentToday: '4.60' });
  assert.equal(over.decision, 'deny');
  assert.ok(over.reasons.some((x) => x.startsWith('daily-cap')));

  const fits = evaluateIntent(policy, pay('0.50'), { spentToday: '4.40' });
  assert.equal(fits.decision, 'allow');

  // Default ctx: nothing spent yet.
  assert.equal(evaluateIntent(policy, pay('0.50')).decision, 'allow');
});

test('allowlist: unknown recipient is denied', () => {
  const r = evaluateIntent(policy, pay('0.50', { to: 'random-stranger.testnet' }));
  assert.equal(r.decision, 'deny');
  assert.ok(r.reasons.some((x) => x.startsWith('allowlist')));
});

test('denylist: denylisted recipient is denied', () => {
  const r = evaluateIntent(policy, pay('0.10', { to: 'known-scam.testnet' }));
  assert.equal(r.decision, 'deny');
  assert.ok(r.reasons.some((x) => x.startsWith('denylist')));
});

test('denylist beats allowlist when an account is on both', () => {
  const both = normalizePolicy({
    limits: {},
    allowlist: { recipients: ['known-scam.testnet'], contracts: [] },
    denylist: { accounts: ['known-scam.testnet'], contracts: [] },
  });
  const r = evaluateIntent(both, pay('0.10', { to: 'known-scam.testnet' }));
  assert.equal(r.decision, 'deny');
  assert.ok(r.reasons.some((x) => x.startsWith('denylist')));
});

test('contract allowlist: right contract+method allowed, wrong method or contract denied', () => {
  const call = (contract, method) => ({ kind: 'contract_call', contract, method, amount: '0.50', asset: 'NEAR' });
  assert.equal(evaluateIntent(policy, call('usdc.testnet', 'ft_transfer')).decision, 'allow');

  const badMethod = evaluateIntent(policy, call('usdc.testnet', 'ft_transfer_all'));
  assert.equal(badMethod.decision, 'deny');
  assert.ok(badMethod.reasons.some((x) => x.includes('method')));

  const badContract = evaluateIntent(policy, call('other-token.testnet', 'ft_transfer'));
  assert.equal(badContract.decision, 'deny');
  assert.ok(badContract.reasons.some((x) => x.startsWith('allowlist')));
});

test('kill switch denies an otherwise-valid payment', () => {
  const killed = normalizePolicy({
    killSwitch: true,
    limits: { perTxCap: '1.00', dailyCap: '5.00', approvalThreshold: '0.75' },
    allowlist: { recipients: ['research-provider.testnet'], contracts: [] },
    denylist: { accounts: [], contracts: [] },
  });
  const r = evaluateIntent(killed, pay('0.10'));
  assert.equal(r.decision, 'deny');
  assert.ok(r.reasons.some((x) => x.startsWith('kill-switch')));
});

test('malformed intents are denied and never throw', () => {
  const bad = [
    null,
    undefined,
    42,
    'pay 0.5',
    [],
    {},
    { kind: 'pigeon', to: 'research-provider.testnet', amount: '0.5' },
    { kind: 'transfer', amount: '0.5' },
    { kind: 'transfer', to: '', amount: '0.5' },
    { kind: 'transfer', to: 'research-provider.testnet' },
    { kind: 'transfer', to: 'research-provider.testnet', amount: 'abc' },
    { kind: 'transfer', to: 'research-provider.testnet', amount: '-1' },
    { kind: 'transfer', to: 'research-provider.testnet', amount: '0' },
    { kind: 'transfer', to: 'research-provider.testnet', amount: '0.0000000000000000001' },
    { kind: 'contract_call', contract: 'usdc.testnet', amount: '0.5' },
    { kind: 'contract_call', method: 'ft_transfer', amount: '0.5' },
  ];
  for (const intent of bad) {
    let r;
    assert.doesNotThrow(() => {
      r = evaluateIntent(policy, intent);
    }, `should not throw for ${JSON.stringify(intent)}`);
    assert.equal(r.decision, 'deny', `should deny ${JSON.stringify(intent)}`);
    assert.ok(Array.isArray(r.reasons) && r.reasons.length >= 1);
    assert.ok(r.reasons[0].startsWith('malformed-intent'), `reasons for ${JSON.stringify(intent)}`);
  }
});

test('no limits configured: any positive payment to anyone is allowed', () => {
  const open = normalizePolicy({});
  const r = evaluateIntent(open, { kind: 'transfer', to: 'anyone.testnet', amount: '999' });
  assert.equal(r.decision, 'allow');
});
