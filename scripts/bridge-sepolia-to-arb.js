#!/usr/bin/env node
'use strict';

// DRAFT — prepared 2026-12-05 ~09:35 CST by Sol (research stage). NOT RUN.
// Bridge L1 Sepolia ETH -> Arbitrum Sepolia ETH for the Solvent Guard deployer,
// so the Arbitrum Dubai submission can deploy once the pk910 PoW faucet claim lands.
//
// Context: Zalalena is blocked by a Cloudflare Turnstile check from this VM's
// egress (main agent tried 3 ways, 2026-12-05 09:20 CST); PoW mining on
// https://sepolia-faucet.pk910.de/ started 09:20 CST, minimum claim 0.05 L1
// Sepolia ETH, address-only, no captcha. This script is the next step after
// the claim: it moves the mined ETH to Arbitrum Sepolia without importing the
// deployer key into any browser wallet.
//
//   npm install @arbitrum/sdk        # in this goal workspace, once
//   NODE_USE_ENV_PROXY=1 node scripts/bridge-sepolia-to-arb.js [amountEth]
//
// Reads ARB_PRIVATE_KEY from hidden_files/arb.env (same pattern as
// scripts/setup-arb.js). Testnet only; no real funds. Defaults: bridge
// 0.04 ETH, keeping ~0.01 ETH on L1 Sepolia for the deposit tx's own gas
// (deposit gas is paid from the same wallet, on top of the bridged amount).
// Deployment needs <0.005 Arbitrum Sepolia ETH + 0.002 for the agent wallet,
// so 0.04 leaves ample margin. Funds normally land on L2 in ~15-30 min
// (Arbitrum bridge docs); this script polls the L2 balance for up to 40 min.
//
// VERIFY BEFORE RUNNING:
//  1. `node -e "console.log(Object.keys(require('@arbitrum/sdk')))"` —
//     this script tolerates getArbitrumNetwork / getL2Network naming, but
//     confirm the installed SDK version accepts an ethers-v6 signer.
//     (Older SDK 4.x was typed against ethers v5; if deposit() rejects the
//     v6 signer, install ethers@5 in a separate scratch dir for this script
//     only — do NOT downgrade the workspace's ethers v6.)
//  2. L1 RPC: default https://ethereum-sepolia.publicnode.com is PATTERN-
//     MATCHED from the workspace's working arbitrum-sepolia.publicnode.com
//     and NOT yet verified live. The script refuses to proceed unless the
//     L1 endpoint reports chain 11155111 and the L2 endpoint 421614, so a
//     wrong URL fails safe — set L1_RPC_URL to a known-good Sepolia RPC if
//     the default does not answer.
//  3. Never run with an amount above the mined balance minus gas.

const fs = require('node:fs');
const path = require('node:path');
const { ethers } = require('ethers');

const root = path.join(__dirname, '..');
const envFile = path.join(root, 'hidden_files', 'arb.env');

function loadEnvFile(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z_]+)=(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
  }
}

async function main() {
  loadEnvFile(envFile);
  if (!process.env.ARB_PRIVATE_KEY) {
    throw new Error('ARB_PRIVATE_KEY is required in hidden_files/arb.env');
  }
  const amountEth = process.argv[2] || '0.04';
  const amount = ethers.parseEther(amountEth);
  const l1Rpc = process.env.L1_RPC_URL || 'https://ethereum-sepolia.publicnode.com';
  const l2Rpc = process.env.ARB_RPC_URL || 'https://arbitrum-sepolia.publicnode.com';

  const l1Provider = new ethers.JsonRpcProvider(l1Rpc);
  const l2Provider = new ethers.JsonRpcProvider(l2Rpc);
  const l1Chain = (await l1Provider.getNetwork()).chainId;
  const l2Chain = (await l2Provider.getNetwork()).chainId;
  if (l1Chain !== 11155111n) throw new Error(`L1 RPC is chain ${l1Chain}, expected Sepolia 11155111 — check L1_RPC_URL`);
  if (l2Chain !== 421614n) throw new Error(`L2 RPC is chain ${l2Chain}, expected Arbitrum Sepolia 421614`);

  const l1Signer = new ethers.Wallet(process.env.ARB_PRIVATE_KEY, l1Provider);
  const l1Bal = await l1Provider.getBalance(l1Signer.address);
  const l2BalBefore = await l2Provider.getBalance(l1Signer.address);
  console.log(`deployer: ${l1Signer.address}`);
  console.log(`L1 Sepolia balance: ${ethers.formatEther(l1Bal)} ETH (bridging ${amountEth})`);
  console.log(`Arbitrum Sepolia balance before: ${ethers.formatEther(l2BalBefore)} ETH`);
  if (l1Bal < amount + ethers.parseEther('0.005')) {
    throw new Error('Not enough L1 Sepolia ETH: need bridged amount + ~0.005 for deposit gas. Wait for a bigger PoW claim.');
  }

  // @arbitrum/sdk resolves the Arbitrum Sepolia inbox/gateway addresses itself.
  const sdk = require('@arbitrum/sdk');
  const getNet = sdk.getArbitrumNetwork || sdk.getL2Network;
  if (!getNet || !sdk.EthBridger) throw new Error('Installed @arbitrum/sdk does not export getArbitrumNetwork/getL2Network + EthBridger — check version');
  const l2Network = await getNet(421614);
  const ethBridger = new sdk.EthBridger(l2Network);
  const tx = await ethBridger.deposit({ amount, l1Signer, l2Provider });
  console.log(`L1 deposit tx sent: ${tx.hash}`);
  const l1Receipt = await tx.wait();
  console.log(`L1 deposit confirmed in block ${l1Receipt.blockNumber}`);

  // Wait for the L2 side (retryable ticket redemption). Poll balance as the
  // simple ground truth; SDK message-status wait is the precise check.
  try {
    const { L1TransactionReceipt, L1ToL2MessageStatus } = sdk;
    const l1TxnReceipt = new L1TransactionReceipt(l1Receipt);
    const messages = await l1TxnReceipt.getL1ToL2Messages(l2Provider);
    console.log(`Waiting for L2 redemption (message ${messages[0].retryableCreationId})...`);
    await messages[0].waitForStatus(L1ToL2MessageStatus.REDEEMED);
    console.log('L2 message REDEEMED.');
  } catch (e) {
    console.log(`SDK status wait unavailable (${e.message}); falling back to balance polling.`);
  }
  for (let i = 0; i < 40; i++) {
    const bal = await l2Provider.getBalance(l1Signer.address);
    console.log(`  L2 balance check ${i + 1}/40: ${ethers.formatEther(bal)} ETH`);
    if (bal > l2BalBefore) {
      console.log(`\nBridged ${ethers.formatEther(bal - l2BalBefore)} ETH to Arbitrum Sepolia.`);
      console.log('Next: NODE_USE_ENV_PROXY=1 npm run setup:arb  (deploys MockUSDC + vault)');
      return;
    }
    await new Promise((r) => setTimeout(r, 60_000));
  }
  throw new Error('L2 balance did not move within 40 min — check the L1 tx on Sepolia Etherscan and the retryable ticket on sepolia.arbiscan.io before retrying.');
}

main().catch((e) => { console.error(`bridge failed: ${e.message}`); process.exit(1); });
