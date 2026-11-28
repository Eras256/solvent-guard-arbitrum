'use strict';

// Exact decimal handling for money amounts.
//
// Amounts travel through the system as decimal strings ("0.5", "12.25").
// Internally they are converted to BigInt scaled by 10^18 so comparisons
// never suffer binary float error (0.1 + 0.2 !== 0.3 problems included).

const SCALE_DIGITS = 18;
const SCALE = 10n ** BigInt(SCALE_DIGITS);

/**
 * Parse a decimal string (or finite number) into a scaled BigInt.
 * Returns null when the value is not a valid decimal with at most
 * SCALE_DIGITS fractional digits. Never throws.
 */
function parseDecimal(value) {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    value = String(value);
  }
  if (typeof value !== 'string') return null;
  const s = value.trim();
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const negative = s.startsWith('-');
  const body = negative ? s.slice(1) : s;
  const [intPart, fracPart = ''] = body.split('.');
  if (fracPart.length > SCALE_DIGITS) return null; // refuse to silently round money
  const scaled = BigInt(intPart) * SCALE + BigInt(fracPart.padEnd(SCALE_DIGITS, '0'));
  return negative ? -scaled : scaled;
}

/** Format a scaled BigInt back into a plain decimal string. */
function formatDecimal(scaled) {
  const negative = scaled < 0n;
  const abs = negative ? -scaled : scaled;
  const intPart = abs / SCALE;
  const fracPart = abs % SCALE;
  let out = intPart.toString();
  if (fracPart !== 0n) {
    out += '.' + fracPart.toString().padStart(SCALE_DIGITS, '0').replace(/0+$/, '');
  }
  return (negative ? '-' : '') + out;
}

module.exports = { parseDecimal, formatDecimal, SCALE_DIGITS };
