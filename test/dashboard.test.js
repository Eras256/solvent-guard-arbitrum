'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Ledger } = require('../src/ledger');
const { loadPolicy } = require('../src/policy');
const { buildDashboardData, renderDashboardHtml } = require('../src/dashboard-data');

const TX = '7kDMgw98Qu1CokmvrZ3cRMoSeFSiHN23QDBZ3c6JKnKH';

function fixtureLedger() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'solvent-guard-dashboard-'));
  const ledger = new Ledger(path.join(dir, 'demo-ledger.jsonl'));
  const base = {
    type: 'intent',
    intent: {
      kind: 'contract_call',
      contract: 'vault.solvent-guard.testnet',
      method: 'release',
      to: 'solvent-provider.testnet',
      asset: 'USDC',
    },
  };
  ledger.append({ ...base, intent: { ...base.intent, amount: '0.50', memo: 'research summary' }, decision: 'allow', reasons: ['ok'], executed: true, txRef: TX });
  ledger.append({ ...base, intent: { ...base.intent, amount: '2.50' }, decision: 'deny', reasons: ['per-tx-cap: ...'], executed: false, txRef: null });
  ledger.append({ ...base, intent: { ...base.intent, amount: '0.90' }, decision: 'needs_human', reasons: ['approval-threshold: ...'], executed: false, txRef: null });
  return ledger;
}

function fixtureData() {
  const policy = loadPolicy(path.join(__dirname, '..', 'policy.arb.json'));
  return buildDashboardData({
    policy,
    ledger: fixtureLedger(),
    networkId: 'testnet',
    asset: 'USDC',
    accounts: {
      agent: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      vault: '0x0000000000000000000000000000000000000000',
      payee: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      token: '0xcccccccccccccccccccccccccccccccccccccccc',
    },
    generatedAt: new Date(),
  });
}

test('dashboard data: valid JSON with the expected totals from a fixture ledger', () => {
  const data = fixtureData();
  const roundTripped = JSON.parse(JSON.stringify(data)); // must be plain JSON

  assert.equal(roundTripped.totals.entries, 3);
  assert.deepEqual(roundTripped.totals.byDecision, { allow: 1, deny: 1, needs_human: 1, other: 0 });
  // Only the one allowed + executed 0.50 counts toward the caps.
  assert.equal(roundTripped.totals.executedToday, '0.5');
  assert.equal(roundTripped.totals.executedAllTime, '0.5');
  assert.equal(roundTripped.totals.dailyCap, '5.00');
  assert.equal(roundTripped.totals.capUsedPct, 10);
  assert.equal(roundTripped.integrity.ok, true);
  assert.equal(roundTripped.integrity.checked, 3);
});

test('dashboard data: entries carry decisions, reasons and explorer links', () => {
  const data = fixtureData();
  const [a, b] = data.entries;
  assert.equal(a.decision, 'allow');
  assert.equal(a.executed, true);
  assert.equal(a.explorerUrl, `https://sepolia.arbiscan.io/tx/${TX}`);
  assert.equal(b.decision, 'deny');
  assert.equal(b.executed, false);
  assert.equal(b.explorerUrl, undefined);
  assert.equal(data.latestTx.txRef, TX);
  assert.equal(data.accounts.vault.url, 'https://sepolia.arbiscan.io/address/0x0000000000000000000000000000000000000000');
  assert.equal(data.policy.limits.perTxCap, '1.00');
});

test('dashboard render: data is inlined, placeholder is gone, JSON re-parses', () => {
  const template = fs.readFileSync(path.join(__dirname, '..', 'dashboard-template.html'), 'utf8');
  const html = renderDashboardHtml(template, fixtureData());
  assert.ok(!html.includes('__SG_DATA__'));
  const m = html.match(/<script id="sg-data" type="application\/json">([\s\S]*?)<\/script>/);
  assert.ok(m, 'embedded data block present');
  const embedded = JSON.parse(m[1]);
  assert.equal(embedded.totals.executedAllTime, '0.5');
  assert.equal(embedded.entries.length, 3);
});
