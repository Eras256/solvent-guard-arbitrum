'use strict';

// ArbExecutor — the Arbitrum executor: same interface as the mock
// (src/executor.js), backed by an EVM chain via ethers v6.
//
//   async execute(intent) -> { txRef, status, explorerUrl }
//
// Intent mapping:
//   { kind: 'transfer',      to, amount }                          -> native ETH transfer
//   { kind: 'contract_call', contract, method: 'release', args }   -> vault release(to, amount)
//   { kind: 'contract_call', contract, method, args }              -> generic contract call
//
// For a `release` intent the amount may be given as a decimal string in
// the token's main unit ("0.5") via `intent.to` + `intent.amount`
// (mirroring the NEAR executor's ft_transfer convenience shape); the
// executor converts to base units using the token's own `decimals()`
// (queried on-chain, cached). Explicit `intent.args` always wins.
//
// Credentials come from the caller (env vars — see ArbExecutor.fromEnv).
// The executor is signer-agnostic: pass a `signer` (ethers Wallet /
// Signer) or let it build one from a private key + RPC URL.
//
// EVM analogue of the NEAR scoping story: on NEAR the agent's only
// credential was a function-call key scoped to vault+release. On an EVM
// chain there is no key scoping — the equivalent layer is that the
// agent wallet itself holds NO token and NO ETH beyond gas: the funds
// live in the vault, and the only way the agent can move them is the
// vault's capped `release`. A compromised agent key can do exactly one
// thing — ask the vault for a <= perTxCap release — and nothing else
// with the funds. ethers is required lazily so the intent->action
// mapping (and its tests, which inject stub signers) never needs the
// package or a network connection.

const { parseDecimal } = require('./amount');

const VAULT_ABI = [
  'function release(address to, uint256 amount)',
  'function balance() view returns (uint256)',
  'function perTxCap() view returns (uint256)',
  'function agent() view returns (address)',
  'function token() view returns (address)',
];
const ERC20_ABI = [
  'function decimals() view returns (uint8)',
  'function balanceOf(address) view returns (uint256)',
];

const RPC_URLS = {
  sepolia: 'https://arbitrum-sepolia.publicnode.com',
  one: 'https://arb1.arbitrum.io/rpc',
};

function explorerTxUrl(networkId, txHash) {
  const host = networkId === 'one' ? 'arbiscan.io' : 'sepolia.arbiscan.io';
  return `https://${host}/tx/${txHash}`;
}

function explorerAddressUrl(networkId, address) {
  const host = networkId === 'one' ? 'arbiscan.io' : 'sepolia.arbiscan.io';
  return `https://${host}/address/${address}`;
}

/**
 * Convert a decimal string in a token's main unit ("0.5") to an integer
 * string of base units at the token's decimals (0.5 USDC @ 6 -> "500000").
 * BigInt-exact; throws when the amount is invalid or has more precision
 * than the token supports (never silently rounds money).
 */
function decimalToBaseUnits(amount, decimals) {
  const scaled = parseDecimal(amount); // scaled by 10^18, or null
  if (scaled === null) {
    throw new Error(`invalid decimal amount: ${JSON.stringify(amount)}`);
  }
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) {
    throw new Error(`invalid token decimals: ${decimals}`);
  }
  let units;
  if (decimals >= 18) {
    units = scaled * 10n ** BigInt(decimals - 18);
  } else {
    const divisor = 10n ** BigInt(18 - decimals);
    if (scaled % divisor !== 0n) {
      throw new Error(`amount ${JSON.stringify(amount)} has more precision than ${decimals} token decimals allow`);
    }
    units = scaled / divisor;
  }
  return units.toString();
}

/**
 * Pure intent -> chain-action mapping. `tokenDecimals` is only consulted
 * for release-style intents that carry `to`/`amount` instead of explicit
 * `args`. Returns { type, to, value, data } — everything needed for a
 * single ethers sendTransaction, plus a human-readable description.
 */
function intentToAction(intent, { tokenDecimals } = {}) {
  if (!intent || typeof intent !== 'object') {
    throw new Error('intent must be an object');
  }
  if (intent.kind === 'transfer') {
    return {
      type: 'transfer',
      to: intent.to,
      value: decimalToBaseUnits(intent.amount, 18),
      data: '0x',
      describe: `native transfer ${intent.amount} ETH -> ${intent.to}`,
    };
  }
  if (intent.kind === 'contract_call') {
    const method = intent.method;
    let data;
    if (intent.args !== undefined && intent.args !== null) {
      const { Interface } = require('ethers');
      const iface = new Interface(VAULT_ABI);
      data = iface.encodeFunctionData(method, Array.isArray(intent.args) ? intent.args : [intent.args.to, intent.args.amount]);
    } else if (method === 'release' && typeof intent.to === 'string') {
      if (tokenDecimals === undefined || tokenDecimals === null) {
        throw new Error('tokenDecimals is required to map a release intent without explicit args');
      }
      const { Interface } = require('ethers');
      const iface = new Interface(VAULT_ABI);
      data = iface.encodeFunctionData('release', [intent.to, decimalToBaseUnits(intent.amount, tokenDecimals)]);
    } else {
      throw new Error(`contract_call intent for method "${method}" needs explicit args`);
    }
    return {
      type: 'functionCall',
      to: intent.contract,
      value: '0',
      data,
      describe: `${method} on ${intent.contract}`,
    };
  }
  throw new Error(`unsupported intent kind: ${JSON.stringify(intent.kind)}`);
}

class ArbExecutor {
  /**
   * @param {object} opts
   * @param {object} [opts.signer]      ethers Signer (injected; tests / advanced wiring)
   * @param {string} [opts.privateKey]  hex private key (0x-prefixed)
   * @param {string} [opts.rpcUrl]      JSON-RPC endpoint (default Arbitrum Sepolia)
   * @param {string} [opts.networkId]   'sepolia' (default) or 'one'
   * @param {string} [opts.tokenAddress] ERC-20 token the vault holds (for decimals lookup)
   * @param {number} [opts.tokenDecimals] override: skip the on-chain decimals() call
   */
  constructor({ signer = null, privateKey = null, rpcUrl = null, networkId = 'sepolia', tokenAddress = null, tokenDecimals = null } = {}) {
    this.networkId = networkId;
    this.rpcUrl = rpcUrl || RPC_URLS[networkId] || RPC_URLS.sepolia;
    this.tokenAddress = tokenAddress;
    this._tokenDecimals = tokenDecimals;
    this._signer = signer;
    this._privateKey = privateKey;
    this._provider = null;
  }

  /** Build an executor from ARB_PRIVATE_KEY / ARB_RPC_URL / ARB_NETWORK (+ optional ARB_TOKEN). */
  static fromEnv(env = process.env) {
    if (!env.ARB_PRIVATE_KEY) {
      throw new Error('missing required environment variable(s): ARB_PRIVATE_KEY');
    }
    return new ArbExecutor({
      privateKey: env.ARB_PRIVATE_KEY,
      rpcUrl: env.ARB_RPC_URL || undefined,
      networkId: env.ARB_NETWORK || 'sepolia',
      tokenAddress: env.ARB_TOKEN || null,
      tokenDecimals: env.ARB_TOKEN_DECIMALS ? Number(env.ARB_TOKEN_DECIMALS) : null,
    });
  }

  _connect() {
    if (this._signer) return this._signer;
    const { ethers } = require('ethers');
    if (!this._provider) this._provider = new ethers.JsonRpcProvider(this.rpcUrl);
    if (!this._signer) this._signer = new ethers.Wallet(this._privateKey, this._provider);
    return this._signer;
  }

  /** Decimals of the vault's token, from its own decimals() (cached). */
  async tokenDecimals() {
    if (this._tokenDecimals !== null && this._tokenDecimals !== undefined) return this._tokenDecimals;
    if (!this.tokenAddress) throw new Error('tokenAddress is required to resolve token decimals');
    const { ethers } = require('ethers');
    if (!this._provider) this._provider = new ethers.JsonRpcProvider(this.rpcUrl);
    const token = new ethers.Contract(this.tokenAddress, ERC20_ABI, this._provider);
    this._tokenDecimals = Number(await token.decimals());
    return this._tokenDecimals;
  }

  async execute(intent) {
    const signer = this._connect();
    let action;
    if (intent && intent.kind === 'contract_call' && intent.args === undefined && typeof intent.to === 'string' && intent.method === 'release') {
      const decimals = await this.tokenDecimals();
      action = intentToAction(intent, { tokenDecimals: decimals });
    } else {
      action = intentToAction(intent);
    }
    const tx = await signer.sendTransaction({ to: action.to, value: action.value, data: action.data });
    const receipt = await tx.wait(1);
    if (receipt.status !== 1n && receipt.status !== 1) {
      throw new Error(`on-chain execution failed: tx ${tx.hash} reverted`);
    }
    return { txRef: tx.hash, status: 'success', explorerUrl: explorerTxUrl(this.networkId, tx.hash) };
  }
}

module.exports = { ArbExecutor, intentToAction, decimalToBaseUnits, explorerTxUrl, explorerAddressUrl, VAULT_ABI, ERC20_ABI };
