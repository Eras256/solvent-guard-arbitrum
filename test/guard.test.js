'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Guard } = require('../src/guard');
const { Ledger } = require('../src/ledger');
const { MockExecutor } = require('../src/executor');
const { normalizePolicy } = require('../src/policy');

function tmpGuard(policyData) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'solvent-guard-test-'));
  const ledger = new Ledger(path.join(dir, 'audit.jsonl'));
  const guard = new Guard({ policy: normalizePolicy(policyData), ledger, executor: new MockExecutor() });
  return { guard, ledger };
}

const basePolicy = {
  killSwitch: false,
  limits: { perTxCap: '1.00', dailyCap: '5.00', approvalThreshold: '0.75' },
  allowlist: { recipients: ['research-provider.testnet'], contracts: [] },
  denylist: { accounts: [], contracts: [] },
};

test('allowed intent is executed and recorded with its tx reference', async () => {
  const { guard, ledger } = tmpGuard(basePolicy);
  const r = await guard.submit({ kind: 'transfer', to: 'research-provider.testnet', amount: '0.50', asset: 'NEAR' });
  assert.equal(r.decision, 'allow');
  assert.equal(r.executed, true);
  assert.match(r.txRef, /^mock-tx-/);
  const entries = ledger.entries();
  assert.equal(entries.length, 1);
  assert.equal(entries[0].decision, 'allow');
  assert.equal(entries[0].txRef, r.txRef);
  assert.equal(ledger.verify().ok, true);
});

test('denied intent is recorded but never executed', async () => {
  const { guard, ledger } = tmpGuard(basePolicy);
  const r = await guard.submit({ kind: 'transfer', to: 'research-provider.testnet', amount: '2.50', asset: 'NEAR' });
  assert.equal(r.decision, 'deny');
  assert.equal(r.executed, false);
  assert.equal(r.txRef, null);
  assert.equal(ledger.entries().length, 1);
  assert.equal(ledger.spentToday('NEAR'), '0');
});

test('needs_human intent is recorded but not executed', async () => {
  const { guard } = tmpGuard(basePolicy);
  const r = await guard.submit({ kind: 'transfer', to: 'research-provider.testnet', amount: '0.90', asset: 'NEAR' });
  assert.equal(r.decision, 'needs_human');
  assert.equal(r.executed, false);
});

test('daily cap accumulates across submissions through the ledger', async () => {
  const { guard, ledger } = tmpGuard({
    ...basePolicy,
    limits: { perTxCap: '1.00', dailyCap: '1.20', approvalThreshold: null },
  });
  const pay = () => guard.submit({ kind: 'transfer', to: 'research-provider.testnet', amount: '0.50', asset: 'NEAR' });
  assert.equal((await pay()).decision, 'allow'); // 0.50 executed
  assert.equal((await pay()).decision, 'allow'); // 1.00 executed
  assert.equal(ledger.spentToday('NEAR'), '1');
  const third = await pay(); // 1.00 + 0.50 would exceed the 1.20 daily cap
  assert.equal(third.decision, 'deny');
  assert.ok(third.reasons.some((x) => x.startsWith('daily-cap')));
  assert.equal(ledger.entries().length, 3); // the denial is audited too
});

test('malformed intent through the guard is denied, audited, and does not throw', async () => {
  const { guard, ledger } = tmpGuard(basePolicy);
  const r = await guard.submit(null);
  assert.equal(r.decision, 'deny');
  assert.equal(r.executed, false);
  assert.equal(ledger.entries().length, 1);
});
