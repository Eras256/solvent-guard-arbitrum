#!/usr/bin/env node
'use strict';

// Solvent Guard (Arbitrum) — scripted demo, offline (policy engine + mock executor).
//
//   npm run demo
//
// Scenarios (same shape as the NEAR phase-1 demo, asset USDC):
//   A  in-policy payment            -> ALLOW, executed (mock tx)
//   A2 in-policy but large payment  -> NEEDS HUMAN (approval threshold)
//   B  over-cap payment             -> DENY before any signing
//   C  out-of-scope call            -> live on Arbitrum Sepolia (skipped here)
//   D  kill switch on               -> DENY everything

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadPolicy } = require('../src/policy');
const { Ledger } = require('../src/ledger');
const { MockExecutor } = require('../src/executor');
const { Guard } = require('../src/guard');

const RULE = '─'.repeat(68);

async function show(guard, label, intent) {
  const r = await guard.submit(intent);
  const badge =
    r.decision === 'allow' ? 'ALLOW' : r.decision === 'deny' ? 'DENY' : 'NEEDS HUMAN';
  console.log(`\n${label}`);
  console.log(`  intent   : pay ${intent.amount} ${intent.asset || 'USDC'} -> ${intent.to || intent.contract}` + (intent.memo ? `  (${intent.memo})` : ''));
  console.log(`  decision : ${badge}`);
  for (const reason of r.reasons) console.log(`  reason   : ${reason}`);
  if (r.executed) console.log(`  executed : ${r.txRef}  [mock executor — npm run demo:arb executes on Arbitrum Sepolia]`);
  if (!r.executed && r.decision === 'allow') console.log('  executed : no (executor error — see ledger)');
  return r;
}

async function main() {
  const root = path.join(__dirname, '..');
  const policy = loadPolicy(path.join(root, 'policy.example.json'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'solvent-guard-arb-demo-'));
  const ledger = new Ledger(path.join(dir, 'audit.jsonl'));
  const guard = new Guard({ policy, ledger, executor: new MockExecutor() });

  console.log('Solvent Guard (Arbitrum) — demo');
  console.log(RULE);
  console.log('policy   : policy.example.json');
  console.log(`           per-tx cap ${policy.limits.perTxCap} USDC | daily cap ${policy.limits.dailyCap} USDC | human approval >= ${policy.limits.approvalThreshold} USDC`);
  console.log(`ledger   : ${ledger.path}`);

  await show(guard, 'Scenario A — in-policy payment (agent pays an allowlisted provider via the vault)', {
    kind: 'contract_call', contract: '0x0000000000000000000000000000000000000000', method: 'release',
    to: '0x1111111111111111111111111111111111111111', amount: '0.50', asset: 'USDC', memo: 'research summary',
  });

  await show(guard, 'Scenario A2 — in-policy but large (bonus: the third decision)', {
    kind: 'contract_call', contract: '0x0000000000000000000000000000000000000000', method: 'release',
    to: '0x1111111111111111111111111111111111111111', amount: '0.90', asset: 'USDC', memo: 'large research batch',
  });

  await show(guard, 'Scenario B — over-cap payment', {
    kind: 'contract_call', contract: '0x0000000000000000000000000000000000000000', method: 'release',
    to: '0x1111111111111111111111111111111111111111', amount: '2.50', asset: 'USDC', memo: 'over the per-tx cap',
  });

  console.log('\nScenario C — bypassing the Guard (vault cap enforced on-chain)');
  console.log('  live only : not executed offline. On Arbitrum Sepolia the agent wallet');
  console.log('            holds no token itself, and a direct release above the cap');
  console.log('            reverts in the vault contract. See README: "Arbitrum integration".');

  const killedGuard = new Guard({
    policy: { ...policy, killSwitch: true },
    ledger,
    executor: new MockExecutor(),
  });
  await show(killedGuard, 'Scenario D — kill switch ON (same payment as scenario A)', {
    kind: 'contract_call', contract: '0x0000000000000000000000000000000000000000', method: 'release',
    to: '0x1111111111111111111111111111111111111111', amount: '0.50', asset: 'USDC', memo: 'research summary',
  });

  const v = ledger.verify();
  console.log(`\n${RULE}`);
  console.log(`ledger integrity : ${v.ok ? 'OK' : 'BROKEN'} (${v.checked} entries, hash chain verified)`);
  console.log(`executed today   : ${ledger.spentToday('USDC')} USDC of ${policy.limits.dailyCap} USDC daily cap`);
  console.log('demo complete.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
