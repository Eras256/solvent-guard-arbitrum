'use strict';

const { parseDecimal, formatDecimal } = require('./amount');

// Dashboard data builder (Arbitrum port of the NEAR phase-3 builder).
// Same shape as the NEAR version; only the explorer links change
// (Arbiscan instead of NEARBlocks) and accounts are EVM addresses.

function explorerTxUrl(networkId, txHash) {
  const host = networkId === 'one' ? 'arbiscan.io' : 'sepolia.arbiscan.io';
  return `https://${host}/tx/${txHash}`;
}

function explorerAddressUrl(networkId, address) {
  const host = networkId === 'one' ? 'arbiscan.io' : 'sepolia.arbiscan.io';
  return `https://${host}/address/${address}`;
}

/** Sum of executed amounts for one asset across ALL entries (decimal string). */
function executedTotal(ledger, asset) {
  let total = 0n;
  for (const entry of ledger.entries()) {
    if (entry.corrupt || !entry.intent || typeof entry.intent !== 'object') continue;
    if (entry.decision !== 'allow' || entry.executed !== true) continue;
    const entryAsset = typeof entry.intent.asset === 'string' && entry.intent.asset ? entry.intent.asset : 'USDC';
    if (entryAsset !== asset) continue;
    const value = parseDecimal(entry.intent.amount);
    if (value !== null) total += value;
  }
  return formatDecimal(total);
}

function publicIntent(intent) {
  if (!intent || typeof intent !== 'object') return { kind: 'unknown' };
  const out = { kind: typeof intent.kind === 'string' ? intent.kind : 'unknown' };
  for (const key of ['to', 'contract', 'method', 'amount', 'asset', 'memo']) {
    if (typeof intent[key] === 'string' && intent[key]) out[key] = intent[key];
  }
  return out;
}

function publicEntry(entry, networkId) {
  const out = {
    seq: entry.seq,
    ts: entry.ts,
    decision: entry.decision,
    reasons: Array.isArray(entry.reasons) ? entry.reasons : [],
    executed: entry.executed === true,
    intent: publicIntent(entry.intent),
  };
  if (entry.txRef) {
    out.txRef = entry.txRef;
    out.explorerUrl = explorerTxUrl(networkId, entry.txRef);
  }
  if (entry.execError) out.execError = entry.execError;
  out.hash = entry.hash;
  out.prev = entry.prev;
  return out;
}

/**
 * buildDashboardData({ policy, ledger, networkId, accounts, asset, generatedAt })
 *   accounts — { agent, vault, payee, token } (EVM addresses, public data)
 *   asset    — the asset the policy caps are denominated in ('USDC')
 */
function buildDashboardData({ policy, ledger, networkId = 'sepolia', accounts = {}, asset = 'USDC', generatedAt = new Date() }) {
  const raw = ledger.entries();
  const entries = raw.filter((e) => !e.corrupt).map((e) => publicEntry(e, networkId));

  const byDecision = { allow: 0, deny: 0, needs_human: 0, other: 0 };
  for (const e of entries) {
    if (Object.prototype.hasOwnProperty.call(byDecision, e.decision)) byDecision[e.decision] += 1;
    else byDecision.other += 1;
  }

  const executedToday = ledger.spentToday(asset, generatedAt);
  const executedAllTime = executedTotal(ledger, asset);
  const dailyCap = policy.limits.dailyCap;
  const capUsedPct =
    dailyCap !== null && parseDecimal(dailyCap) > 0n
      ? Math.min(100, Math.round((Number(parseDecimal(executedToday)) / Number(parseDecimal(dailyCap))) * 100))
      : null;

  const accountLinks = {};
  for (const [role, id] of Object.entries(accounts)) {
    if (typeof id === 'string' && id) accountLinks[role] = { id, url: explorerAddressUrl(networkId, id) };
  }

  const executed = entries.filter((e) => e.executed && e.explorerUrl);
  const latestTx = executed.length ? executed[executed.length - 1] : null;

  return {
    generatedAt: generatedAt.toISOString(),
    network: networkId,
    asset,
    accounts: accountLinks,
    policy: {
      version: policy.version,
      killSwitch: policy.killSwitch,
      limits: policy.limits,
      allowlist: policy.allowlist,
      denylist: policy.denylist,
    },
    totals: {
      entries: entries.length,
      corruptLines: raw.length - entries.length,
      byDecision,
      executedToday,
      executedAllTime,
      dailyCap,
      capUsedPct,
    },
    integrity: ledger.verify(),
    latestTx: latestTx ? { seq: latestTx.seq, txRef: latestTx.txRef, explorerUrl: latestTx.explorerUrl, ts: latestTx.ts } : null,
    entries,
  };
}

function renderDashboardHtml(template, data) {
  const json = JSON.stringify(data, null, 2).replace(/</g, '\\u003c');
  if (!template.includes('__SG_DATA__')) {
    throw new Error('dashboard template is missing the __SG_DATA__ placeholder');
  }
  return template.replace('__SG_DATA__', () => json);
}

module.exports = { buildDashboardData, renderDashboardHtml, explorerTxUrl, explorerAddressUrl };
