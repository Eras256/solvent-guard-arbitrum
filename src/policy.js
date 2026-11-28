'use strict';

const fs = require('node:fs');
const { parseDecimal } = require('./amount');

// A policy is a human-editable JSON file. To keep it annotatable we allow
// `//` line comments and `/* ... */` block comments in the file; they are
// stripped (string-aware) before JSON.parse. Zero dependencies.

function stripJsonComments(text) {
  let out = '';
  let i = 0;
  let inString = false;
  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1];
    if (inString) {
      out += ch;
      if (ch === '\\') {
        out += next ?? '';
        i += 2;
        continue;
      }
      if (ch === '"') inString = false;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i += 1;
      i += 2;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function stringArray(value) {
  return Array.isArray(value) ? value.filter((v) => typeof v === 'string') : [];
}

function checkLimit(name, value) {
  if (value === null || value === undefined) return null;
  if (parseDecimal(value) === null) {
    throw new Error(`policy: limits.${name} must be a decimal string like "1.0", got ${JSON.stringify(value)}`);
  }
  return value;
}

/**
 * Normalize arbitrary parsed JSON into the policy shape the evaluator uses.
 * Missing pieces default to "no restriction" (except killSwitch=false).
 * Throws only on structurally invalid limit values — that is an operator
 * error and should fail loudly at load time, not at payment time.
 */
function normalizePolicy(data) {
  const d = data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  const limits = d.limits && typeof d.limits === 'object' ? d.limits : {};
  const allow = d.allowlist && typeof d.allowlist === 'object' ? d.allowlist : {};
  const deny = d.denylist && typeof d.denylist === 'object' ? d.denylist : {};

  const contracts = (Array.isArray(allow.contracts) ? allow.contracts : [])
    .filter((c) => c && typeof c === 'object' && typeof c.contract === 'string')
    .map((c) => ({ contract: c.contract, methods: stringArray(c.methods) }));

  return {
    version: typeof d.version === 'number' ? d.version : 1,
    killSwitch: d.killSwitch === true,
    limits: {
      // Decimal strings in the asset's main unit (e.g. NEAR), or null = no limit.
      perTxCap: checkLimit('perTxCap', limits.perTxCap),
      dailyCap: checkLimit('dailyCap', limits.dailyCap),
      approvalThreshold: checkLimit('approvalThreshold', limits.approvalThreshold),
    },
    allowlist: {
      // Non-empty recipients list => transfers may ONLY go to these accounts.
      // Empty list => no recipient restriction (denylist still applies).
      recipients: stringArray(allow.recipients),
      // Non-empty contracts list => contract calls may ONLY target these
      // contracts; an entry with an empty methods list allows any method.
      contracts,
    },
    denylist: {
      accounts: stringArray(deny.accounts),
      contracts: stringArray(deny.contracts),
    },
  };
}

/** Load and normalize a policy file. Throws with a clear message on bad files. */
function loadPolicy(filePath) {
  let raw;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch (err) {
    throw new Error(`policy: cannot read ${filePath}: ${err.message}`);
  }
  let data;
  try {
    data = JSON.parse(stripJsonComments(raw));
  } catch (err) {
    throw new Error(`policy: ${filePath} is not valid JSON: ${err.message}`);
  }
  return normalizePolicy(data);
}

module.exports = { loadPolicy, normalizePolicy, stripJsonComments };
