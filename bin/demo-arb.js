#!/usr/bin/env node
'use strict';

// Solvent Guard (Arbitrum) — LIVE demo on Arbitrum Sepolia.
//
//   npm run demo:arb
//
// Reads hidden_files/arb.env (written by `npm run setup:arb`) for the
// agent key, token and vault addresses. Scenarios:
//   A  in-policy release, 0.50 mUSDC through the Guard -> ALLOW, on-chain tx
//   B  over-cap release, 2.50 mUSDC                    -> DENY, no tx is sent
//   C  bypass: release 2.50 mUSDC called DIRECTLY on the vault (no Guard)
//      -> the vault itself reverts (AmountExceedsCap). Proves the cap
//         lives on-chain, not just in the off-chain engine.
// Appends to the persistent demo-ledger.jsonl (gitignored).

const fs = require('node:fs');
const path = require('node:path');
const { ethers } = require('ethers');
const { loadPolicy } = require('../src/policy');
const { Ledger } = require('../src/ledger');
const { Guard } = require('../src/guard');
const { ArbExecutor, explorerTxUrl, VAULT_ABI } = require('../src/executor-arb');

const root = path.join(__dirname, '..');
const envFile = path.join(root, 'hidden_files', 'arb.env');

function loadEnvFile(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z_]+)=(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
  }
}

const RULE = '─'.repeat(68);

async function show(guard, label, intent) {
  const r = await guard.submit(intent);
  const badge = r.decision === 'allow' ? 'ALLOW' : r.decision === 'deny' ? 'DENY' : 'NEEDS HUMAN';
  console.log(`\n${label}`);
  console.log(`  intent   : release ${intent.amount} ${intent.asset} -> ${intent.to}`);
  console.log(`  decision : ${badge}`);
  for (const reason of r.reasons) console.log(`  reason   : ${reason}`);
  if (r.executed) console.log(`  executed : ${r.txRef}\n             ${explorerTxUrl(process.env.ARB_NETWORK || 'sepolia', r.txRef)}`);
  if (r.execError) console.log(`  exec err : ${r.execError}`);
  return r;
}

async function main() {
  loadEnvFile(envFile);
  const deployment = JSON.parse(fs.readFileSync(path.join(root, 'deployments.json'), 'utf8'));
  const network = deployment.network;
  const rpcUrl = process.env.ARB_RPC_URL || deployment.rpcUrl;
  const provider = new ethers.JsonRpcProvider(rpcUrl);
  const agentKey = process.env.ARB_AGENT_PRIVATE_KEY;
  if (!agentKey) throw new Error('ARB_AGENT_PRIVATE_KEY missing — run npm run setup:arb first');
  const agent = new ethers.Wallet(agentKey, provider);
  const payee = process.env.ARB_PAYEE || deployment.deployer; // default payee: the human owner (demo provider stand-in)
  const vault = new ethers.Contract(deployment.vault, VAULT_ABI, provider);
  const token = new ethers.Contract(deployment.token, ['function balanceOf(address) view returns (uint256)'], provider);

  const policy = loadPolicy(path.join(root, 'policy.arb.json'));
  const ledger = new Ledger(path.join(root, 'demo-ledger.jsonl'));
  const executor = new ArbExecutor({
    signer: agent, networkId: network,
    tokenAddress: deployment.token, tokenDecimals: 6,
  });
  const guard = new Guard({ policy, ledger, executor });

  console.log('Solvent Guard (Arbitrum) — live demo on Arbitrum Sepolia');
  console.log(RULE);
  console.log(`vault    : ${deployment.vault}`);
  console.log(`token    : ${deployment.token} (MockUSDC, 6 decimals)`);
  console.log(`agent    : ${agent.address}`);
  console.log(`payee    : ${payee}`);
  console.log(`vault bal: ${ethers.formatUnits(await vault.balance(), 6)} mUSDC | payee bal: ${ethers.formatUnits(await token.balanceOf(payee), 6)} mUSDC`);
  console.log(`policy   : per-tx cap ${policy.limits.perTxCap} USDC | daily cap ${policy.limits.dailyCap} USDC`);

  const releaseIntent = (amount) => ({
    kind: 'contract_call', contract: deployment.vault, method: 'release',
    to: payee, amount, asset: 'USDC',
  });

  await show(guard, 'Scenario A — in-policy release (0.50 mUSDC) through the Guard', releaseIntent('0.50'));

  await show(guard, 'Scenario B — over-cap release (2.50 mUSDC) through the Guard', releaseIntent('2.50'));

  console.log('\nScenario C — bypass: call release(2.50) DIRECTLY on the vault, no Guard');
  try {
    const iface = new ethers.Interface(VAULT_ABI);
    const tx = await agent.sendTransaction({
      to: deployment.vault,
      data: iface.encodeFunctionData('release', [payee, 2_500_000n]),
    });
    const receipt = await tx.wait(1);
    if (receipt.status === 1n || receipt.status === 1) {
      console.log('  UNEXPECTED: direct over-cap release succeeded — vault cap NOT enforced!');
    } else {
      console.log(`  vault reverted the direct over-cap release (tx ${tx.hash}, status 0)`);
    }
  } catch (err) {
    console.log(`  vault rejected the direct over-cap release: ${String(err.message).slice(0, 220)}`);
  }

  const v = ledger.verify();
  console.log(`\n${RULE}`);
  console.log(`ledger integrity : ${v.ok ? 'OK' : 'BROKEN'} (${v.checked} entries, hash chain verified)`);
  console.log(`executed today   : ${ledger.spentToday('USDC')} USDC of ${policy.limits.dailyCap} USDC daily cap`);
  console.log(`vault bal now    : ${ethers.formatUnits(await vault.balance(), 6)} mUSDC | payee bal now: ${ethers.formatUnits(await token.balanceOf(payee), 6)} mUSDC`);
  console.log('live demo complete.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
