#!/usr/bin/env node
'use strict';

// Deploy MockUSDC + SolventGuardVault to Arbitrum Sepolia (or --network one),
// fund the vault with 5.00 mUSDC, and record the deployment.
//
//   ARB_PRIVATE_KEY=0x... npm run setup:arb
//
// The deployer is the human (owner). The agent wallet is a SEPARATE fresh
// key generated here and saved to hidden_files/arb.env (mode 600) — the
// agent wallet holds no ETH beyond gas and no token at all; the funds
// live in the vault. Reads hidden_files/arb.env when present.
// Writes deployments.json + updates policy.arb.json with the vault address.
// Testnet only; no real funds.

const fs = require('node:fs');
const path = require('node:path');
const { ethers } = require('ethers');

const root = path.join(__dirname, '..');
const hiddenDir = path.join(root, 'hidden_files');
const envFile = path.join(hiddenDir, 'arb.env');
const deploymentsFile = path.join(root, 'deployments.json');

function loadEnvFile(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z_]+)=(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
  }
}

async function main() {
  loadEnvFile(envFile);
  const network = process.env.ARB_NETWORK || 'sepolia';
  const rpcUrl = process.env.ARB_RPC_URL || (network === 'one' ? 'https://arb1.arbitrum.io/rpc' : 'https://arbitrum-sepolia.publicnode.com');
  const provider = new ethers.JsonRpcProvider(rpcUrl);
  const chainId = (await provider.getNetwork()).chainId;
  console.log(`network : ${network} (chain ${chainId}) via ${rpcUrl}`);

  if (!process.env.ARB_PRIVATE_KEY) {
    throw new Error('ARB_PRIVATE_KEY is required (deployer = human owner). Set it in the environment or hidden_files/arb.env');
  }
  const deployer = new ethers.Wallet(process.env.ARB_PRIVATE_KEY, provider);
  const deployerBal = await provider.getBalance(deployer.address);
  console.log(`deployer: ${deployer.address} (ETH ${ethers.formatEther(deployerBal)})`);
  if (deployerBal === 0n) {
    throw new Error('deployer has 0 ETH — fund it from a Sepolia faucet first (see README), then re-run');
  }

  // Agent wallet: fresh key, saved for the demo/executor. Never funded with token.
  let agentKey = process.env.ARB_AGENT_PRIVATE_KEY;
  if (!agentKey) {
    agentKey = ethers.Wallet.createRandom().privateKey;
    fs.mkdirSync(hiddenDir, { recursive: true });
    const existing = fs.existsSync(envFile) ? fs.readFileSync(envFile, 'utf8') : '';
    fs.writeFileSync(envFile, existing + (existing && !existing.endsWith('\n') ? '\n' : '') + `ARB_AGENT_PRIVATE_KEY=${agentKey}\n`, { mode: 0o600 });
    console.log('agent key generated and saved to hidden_files/arb.env (mode 600)');
  }
  const agent = new ethers.Wallet(agentKey, provider);
  console.log(`agent   : ${agent.address}`);

  const build = (name) => JSON.parse(fs.readFileSync(path.join(root, 'build', `${name}.json`), 'utf8'));

  // 1. MockUSDC
  const tokenArtifact = build('MockUSDC');
  const tokenFactory = new ethers.ContractFactory(tokenArtifact.abi, tokenArtifact.bytecode, deployer);
  const token = await tokenFactory.deploy();
  await token.waitForDeployment();
  const tokenAddress = await token.getAddress();
  console.log(`MockUSDC deployed: ${tokenAddress}`);

  // 2. Vault (per-tx cap 1.00 USDC = 1_000_000 base units at 6 decimals)
  const vaultArtifact = build('SolventGuardVault');
  const vaultFactory = new ethers.ContractFactory(vaultArtifact.abi, vaultArtifact.bytecode, deployer);
  const vault = await vaultFactory.deploy(tokenAddress, agent.address, 1_000_000n);
  await vault.waitForDeployment();
  const vaultAddress = await vault.getAddress();
  console.log(`Vault deployed   : ${vaultAddress} (agent=${agent.address}, perTxCap=1.00 mUSDC)`);

  // 3. Mint 5.00 mUSDC to the deployer, approve the vault, fund it.
  const fundTx = await token.mint(deployer.address, 5_000_000n);
  await fundTx.wait();
  const approveTx = await token.approve(vaultAddress, 5_000_000n);
  await approveTx.wait();
  const fundVaultTx = await vault.fund(5_000_000n);
  await fundVaultTx.wait();
  console.log(`Vault funded     : 5.00 mUSDC (balance ${ethers.formatUnits(await vault.balance(), 6)})`);

  // 4. Fund the agent wallet with a little ETH for gas (0.002 ETH).
  const gasTx = await deployer.sendTransaction({ to: agent.address, value: ethers.parseEther('0.002') });
  await gasTx.wait();
  console.log(`Agent gas funded : 0.002 ETH`);

  const deployment = {
    network, chainId: Number(chainId), rpcUrl,
    token: tokenAddress, vault: vaultAddress,
    deployer: deployer.address, agent: agent.address,
    perTxCap: '1.00', vaultFloat: '5.00', asset: 'mUSDC',
    deployedAt: new Date().toISOString(),
    explorer: network === 'one' ? 'https://arbiscan.io' : 'https://sepolia.arbiscan.io',
  };
  fs.writeFileSync(deploymentsFile, JSON.stringify(deployment, null, 2) + '\n');

  // 5. Point policy.arb.json at the deployed vault.
  const policyPath = path.join(root, 'policy.arb.json');
  let policyText = fs.readFileSync(policyPath, 'utf8');
  policyText = policyText.replace(/0x[0-9a-fA-F]{40}|VAULT_ADDRESS/g, vaultAddress);
  fs.writeFileSync(policyPath, policyText);
  console.log('policy.arb.json updated with the vault address');

  // 6. Save token/vault into the env file for the demo.
  let envText = fs.existsSync(envFile) ? fs.readFileSync(envFile, 'utf8') : '';
  const setVar = (k, v) => {
    const re = new RegExp(`^${k}=.*$`, 'm');
    envText = re.test(envText) ? envText.replace(re, `${k}=${v}`) : envText + `${k}=${v}\n`;
  };
  setVar('ARB_TOKEN', tokenAddress);
  setVar('ARB_VAULT', vaultAddress);
  setVar('ARB_NETWORK', network);
  fs.mkdirSync(hiddenDir, { recursive: true });
  fs.writeFileSync(envFile, envText, { mode: 0o600 });

  console.log('\nDeployment recorded in deployments.json');
  console.log(`  token : ${tokenAddress}`);
  console.log(`  vault : ${vaultAddress}`);
  console.log(`  agent : ${agent.address}`);
}

main().catch((err) => { console.error(err); process.exit(1); });
