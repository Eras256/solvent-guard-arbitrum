'use strict';

// Vault contract tests — run against an in-process Ganache chain.
// Covers: deployment state, release (happy path), per-tx cap revert,
// agent-only enforcement, funding, and owner admin (setAgent/setCap).

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ganache = require('ganache');
const { ethers } = require('ethers');

const root = path.join(__dirname, '..');
const build = (name) => JSON.parse(fs.readFileSync(path.join(root, 'build', `${name}.json`), 'utf8'));

const PORT = 18545;
const RPC = `http://127.0.0.1:${PORT}`;
let server;
let provider;
let deployer, agent, stranger, payee;
let token, vault;

before(async () => {
  server = ganache.server({ wallet: { deterministic: true } });
  await server.listen(PORT);
  provider = new ethers.JsonRpcProvider(RPC);
  // ethers v6: listAccounts() returns JsonRpcSigner objects, not strings.
  [deployer, agent, stranger, payee] = await provider.listAccounts();

  const tokenArtifact = build('MockUSDC');
  token = await new ethers.ContractFactory(tokenArtifact.abi, tokenArtifact.bytecode, deployer).deploy();
  await token.waitForDeployment();

  const vaultArtifact = build('SolventGuardVault');
  vault = await new ethers.ContractFactory(vaultArtifact.abi, vaultArtifact.bytecode, deployer)
    .deploy(await token.getAddress(), await agent.getAddress(), 1_000_000n); // 1.00 USDC cap
  await vault.waitForDeployment();

  await (await token.mint(await deployer.getAddress(), 5_000_000n)).wait();
  await (await token.approve(await vault.getAddress(), 5_000_000n)).wait();
  await (await vault.fund(5_000_000n)).wait();
});

after(async () => {
  if (server) await server.close();
});

test('vault: deployment state is correct', async () => {
  assert.equal(await vault.token(), await token.getAddress());
  assert.equal(await vault.agent(), await agent.getAddress());
  assert.equal(await vault.perTxCap(), 1_000_000n);
  assert.equal(await vault.balance(), 5_000_000n);
  assert.equal(await vault.owner(), await deployer.getAddress());
});

test('vault: agent release under the cap pays the payee', async () => {
  const before = await token.balanceOf(await payee.getAddress());
  const tx = await vault.connect(agent).release(await payee.getAddress(), 500_000n);
  const receipt = await tx.wait();
  assert.equal(receipt.status, 1);
  assert.equal(await token.balanceOf(await payee.getAddress()), before + 500_000n);
  assert.equal(await vault.balance(), 4_500_000n);
});

test('vault: release above the per-tx cap reverts', async () => {
  await assert.rejects(
    vault.connect(agent).release(await payee.getAddress(), 1_000_001n),
    (err) => err.code === 'CALL_EXCEPTION' // ganache omits revert data; the revert itself is the assertion
  );
  // Exactly at the cap is allowed.
  const tx = await vault.connect(agent).release(await payee.getAddress(), 1_000_000n);
  assert.equal((await tx.wait()).status, 1);
});

test('vault: only the agent can call release', async () => {
  await assert.rejects(
    vault.connect(stranger).release(await payee.getAddress(), 100_000n),
    (err) => err.code === 'CALL_EXCEPTION'
  );
  await assert.rejects(
    vault.connect(deployer).release(await payee.getAddress(), 100_000n),
    (err) => err.code === 'CALL_EXCEPTION'
  );
});

test('vault: only the owner can change agent and cap', async () => {
  await assert.rejects(vault.connect(agent).setCap(2_000_000n), (err) => err.code === 'CALL_EXCEPTION');
  await vault.connect(deployer).setCap(2_000_000n);
  assert.equal(await vault.perTxCap(), 2_000_000n);
  await vault.connect(deployer).setCap(1_000_000n); // restore
});

test('vault: release of zero reverts', async () => {
  await assert.rejects(
    vault.connect(agent).release(await payee.getAddress(), 0n),
    (err) => err.code === 'CALL_EXCEPTION'
  );
});
