'use strict';

// ArbExecutor tests — pure intent->action mapping plus execution through
// a stub signer (no chain, no ethers provider needed for the mapping
// tests; the stub signer test proves the executor wires the action
// into a single sendTransaction and reports the hash).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ArbExecutor, intentToAction, decimalToBaseUnits } = require('../src/executor-arb');

const VAULT = '0x1111111111111111111111111111111111111111';
const PAYEE = '0x2222222222222222222222222222222222222222';

test('decimalToBaseUnits: USDC 6 decimals is exact', () => {
  assert.equal(decimalToBaseUnits('0.5', 6), '500000');
  assert.equal(decimalToBaseUnits('1.00', 6), '1000000');
  assert.equal(decimalToBaseUnits('0.000001', 6), '1');
  assert.throws(() => decimalToBaseUnits('0.0000001', 6), /more precision/);
  assert.throws(() => decimalToBaseUnits('abc', 6), /invalid decimal/);
});

test('intentToAction: release intent encodes the vault call', () => {
  const action = intentToAction(
    { kind: 'contract_call', contract: VAULT, method: 'release', to: PAYEE, amount: '0.50', asset: 'USDC' },
    { tokenDecimals: 6 }
  );
  assert.equal(action.type, 'functionCall');
  assert.equal(action.to, VAULT);
  assert.equal(action.value, '0');
  assert.equal(action.data.slice(0, 10), '0x0357371d'); // release(address,uint256) selector
  // The amount is encoded as the last 32-byte word: 500000 = 0x7A120
  assert.ok(action.data.endsWith('000000000000000000000000000000000000000000000000000000000007a120'));
});

test('intentToAction: release without decimals throws (never silently rounds)', () => {
  assert.throws(
    () => intentToAction({ kind: 'contract_call', contract: VAULT, method: 'release', to: PAYEE, amount: '0.50' }),
    /tokenDecimals is required/
  );
});

test('intentToAction: native transfer maps to value in wei', () => {
  const action = intentToAction({ kind: 'transfer', to: PAYEE, amount: '0.01', asset: 'ETH' });
  assert.equal(action.type, 'transfer');
  assert.equal(action.value, '10000000000000000');
  assert.equal(action.data, '0x');
});

test('intentToAction: unknown kind throws', () => {
  assert.throws(() => intentToAction({ kind: 'mint', to: PAYEE, amount: '1' }), /unsupported intent kind/);
});

test('ArbExecutor.execute: stub signer receives one tx and the hash is reported', async () => {
  const sent = [];
  const stubSigner = {
    async sendTransaction(tx) {
      sent.push(tx);
      return {
        hash: '0x' + 'ab'.repeat(32),
        async wait() { return { status: 1 }; },
      };
    },
  };
  const executor = new ArbExecutor({ signer: stubSigner, tokenAddress: VAULT, tokenDecimals: 6 });
  const result = await executor.execute({
    kind: 'contract_call', contract: VAULT, method: 'release', to: PAYEE, amount: '0.50', asset: 'USDC',
  });
  assert.equal(result.txRef, '0x' + 'ab'.repeat(32));
  assert.equal(result.status, 'success');
  assert.match(result.explorerUrl, /sepolia\.arbiscan\.io\/tx\/0xab/);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, VAULT);
});

test('ArbExecutor.execute: reverted tx throws', async () => {
  const stubSigner = {
    async sendTransaction() {
      return { hash: '0x' + 'cd'.repeat(32), async wait() { return { status: 0 }; } };
    },
  };
  const executor = new ArbExecutor({ signer: stubSigner, tokenAddress: VAULT, tokenDecimals: 6 });
  await assert.rejects(
    executor.execute({ kind: 'transfer', to: PAYEE, amount: '0.01', asset: 'ETH' }),
    /reverted/
  );
});
