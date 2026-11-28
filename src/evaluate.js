'use strict';

const { parseDecimal, formatDecimal } = require('./amount');

// The policy evaluator.
//
// evaluateIntent(policy, intent, ctx) -> { decision, reasons }
//   decision: 'allow' | 'deny' | 'needs_human'
//   reasons:  human-readable strings explaining every rule that fired
//
// ctx.spentToday: decimal string of what was already executed today
// (the caller computes it from the audit ledger). Defaults to "0".
//
// HARD RULE: this function NEVER throws. A malformed intent is a denied
// intent. Any unexpected internal error is also a denial — when in
// doubt, the money does not move.

function evaluateIntent(policy, intent, ctx = {}) {
  try {
    return evaluate(policy, intent, ctx || {});
  } catch (err) {
    return {
      decision: 'deny',
      reasons: [`evaluator-error: ${err && err.message ? err.message : String(err)} — denied by default`],
    };
  }
}

function describe(value) {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function evaluate(policy, intent, ctx) {
  const reasons = [];
  let denied = false;
  let needsHuman = false;
  const denyWith = (r) => {
    denied = true;
    reasons.push(r);
  };
  const humanWith = (r) => {
    needsHuman = true;
    reasons.push(r);
  };

  // ---- 0. Shape validation -------------------------------------------------
  if (!intent || typeof intent !== 'object' || Array.isArray(intent)) {
    return { decision: 'deny', reasons: ['malformed-intent: intent must be an object'] };
  }
  const kind = intent.kind;
  if (kind !== 'transfer' && kind !== 'contract_call') {
    return {
      decision: 'deny',
      reasons: [`malformed-intent: kind must be "transfer" or "contract_call", got ${describe(kind)}`],
    };
  }
  const target = kind === 'transfer' ? intent.to : intent.contract;
  const targetField = kind === 'transfer' ? 'to' : 'contract';
  if (typeof target !== 'string' || target.length === 0) {
    return {
      decision: 'deny',
      reasons: [`malformed-intent: "${targetField}" must be a non-empty account id string`],
    };
  }
  if (kind === 'contract_call' && (typeof intent.method !== 'string' || intent.method.length === 0)) {
    return {
      decision: 'deny',
      reasons: ['malformed-intent: "method" must be a non-empty string for contract_call intents'],
    };
  }
  const amount = parseDecimal(intent.amount);
  if (amount === null) {
    return {
      decision: 'deny',
      reasons: [`malformed-intent: amount ${describe(intent.amount)} is not a valid decimal`],
    };
  }
  if (amount <= 0n) {
    return { decision: 'deny', reasons: ['malformed-intent: amount must be greater than zero'] };
  }
  const asset = typeof intent.asset === 'string' && intent.asset ? intent.asset : 'NEAR';
  const amountStr = formatDecimal(amount);

  // ---- 1. Kill switch (checked first, beats everything) --------------------
  if (policy.killSwitch) {
    denyWith('kill-switch: global kill switch is ON — all payments denied');
  }

  // ---- 2. Denylist (beats allowlist) ---------------------------------------
  if (policy.denylist.accounts.includes(target)) {
    denyWith(`denylist: ${target} is on the denylist`);
  }
  if (kind === 'contract_call' && policy.denylist.contracts.includes(target)) {
    denyWith(`denylist: contract ${target} is on the denylist`);
  }

  // ---- 3. Allowlist ----------------------------------------------------------
  if (kind === 'transfer') {
    const allowed = policy.allowlist.recipients;
    if (allowed.length > 0 && !allowed.includes(target)) {
      denyWith(`allowlist: recipient ${target} is not on the recipient allowlist`);
    }
  } else {
    const contracts = policy.allowlist.contracts;
    if (contracts.length > 0) {
      const entry = contracts.find((c) => c.contract === target);
      if (!entry) {
        denyWith(`allowlist: contract ${target} is not on the contract allowlist`);
      } else if (entry.methods.length > 0 && !entry.methods.includes(intent.method)) {
        denyWith(`allowlist: method "${intent.method}" is not allowed on contract ${target}`);
      }
    }
  }

  // ---- 4. Per-transaction cap ------------------------------------------------
  if (policy.limits.perTxCap !== null && policy.limits.perTxCap !== undefined) {
    const cap = parseDecimal(policy.limits.perTxCap);
    if (cap !== null && amount > cap) {
      denyWith(
        `per-tx-cap: amount ${amountStr} ${asset} exceeds the per-transaction cap of ${formatDecimal(cap)} ${asset}`
      );
    }
  }

  // ---- 5. Daily cap (already-executed total comes from the ledger) ---------
  if (policy.limits.dailyCap !== null && policy.limits.dailyCap !== undefined) {
    const cap = parseDecimal(policy.limits.dailyCap);
    const spent = parseDecimal(ctx.spentToday ?? '0') ?? 0n;
    if (cap !== null && spent + amount > cap) {
      denyWith(
        `daily-cap: ${formatDecimal(spent)} ${asset} already executed today + ${amountStr} ${asset} exceeds the daily cap of ${formatDecimal(cap)} ${asset}`
      );
    }
  }

  // ---- 6. Human approval threshold -------------------------------------------
  if (policy.limits.approvalThreshold !== null && policy.limits.approvalThreshold !== undefined) {
    const threshold = parseDecimal(policy.limits.approvalThreshold);
    if (threshold !== null && amount >= threshold) {
      humanWith(
        `approval-threshold: amount ${amountStr} ${asset} is at or above the human-approval threshold of ${formatDecimal(threshold)} ${asset}`
      );
    }
  }

  if (!denied && !needsHuman) reasons.push('ok: intent is within policy');
  const decision = denied ? 'deny' : needsHuman ? 'needs_human' : 'allow';
  return { decision, reasons };
}

module.exports = { evaluateIntent };
