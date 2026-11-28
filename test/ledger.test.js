'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Ledger } = require('../src/ledger');

function tmpLedger() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'solvent-guard-ledger-'));
  return new Ledger(path.join(dir, 'audit.jsonl'));
}

const record = (amount, executed = true, decision = 'allow') => ({
  type: 'intent',
  intent: { kind: 'transfer', to: 'research-provider.testnet', amount, asset: 'NEAR' },
  decision,
  reasons: [],
  executed,
  txRef: executed ? 'mock-tx-0001' : null,
});

test('append + read back: sequence numbers and hash chain verify', () => {
  const ledger = tmpLedger();
  ledger.append(record('0.50'));
  ledger.append(record('0.25'));
  const entries = ledger.entries();
  assert.equal(entries.length, 2);
  assert.equal(entries[0].seq, 1);
  assert.equal(entries[1].seq, 2);
  assert.equal(entries[1].prev, entries[0].hash);
  assert.deepEqual(ledger.verify(), { ok: true, checked: 2 });
});

test('tampering with a historical entry breaks verification', () => {
  const ledger = tmpLedger();
  ledger.append(record('0.50'));
  ledger.append(record('0.25'));
  const text = fs.readFileSync(ledger.path, 'utf8');
  fs.writeFileSync(ledger.path, text.replace('"amount":"0.50"', '"amount":"0.05"'));
  const v = ledger.verify();
  assert.equal(v.ok, false);
  assert.equal(v.firstBadSeq, 1);
});

test('deleting a line breaks verification', () => {
  const ledger = tmpLedger();
  ledger.append(record('0.50'));
  ledger.append(record('0.25'));
  ledger.append(record('0.10'));
  const lines = fs.readFileSync(ledger.path, 'utf8').trim().split('\n');
  fs.writeFileSync(ledger.path, lines.filter((_, i) => i !== 1).join('\n') + '\n');
  assert.equal(ledger.verify().ok, false);
});

test('spentToday sums only executed, allowed entries from today', () => {
  const ledger = tmpLedger();
  ledger.append(record('0.50', true));
  ledger.append(record('0.25', true));
  ledger.append(record('9.99', false, 'deny')); // denied: must not count
  ledger.append(record('0.90', false, 'needs_human')); // not executed: must not count
  assert.equal(ledger.spentToday('NEAR'), '0.75');
  assert.equal(ledger.spentToday('USDC'), '0');
});

test('spentToday ignores entries from other days', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'solvent-guard-ledger-'));
  const file = path.join(dir, 'audit.jsonl');
  const line = (ts, amount) =>
    JSON.stringify({
      seq: 0, ts, type: 'intent',
      intent: { kind: 'transfer', to: 'x.testnet', amount, asset: 'NEAR' },
      decision: 'allow', reasons: [], executed: true, txRef: 'mock-tx-1', prev: 'x', hash: 'y',
    });
  const today = new Date().toISOString().slice(0, 10);
  fs.writeFileSync(file, line('2020-01-01T00:00:00.000Z', '7.00') + '\n' + line(`${today}T00:00:00.000Z`, '1.25') + '\n');
  assert.equal(new Ledger(file).spentToday('NEAR'), '1.25');
});
