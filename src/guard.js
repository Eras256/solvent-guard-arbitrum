'use strict';

const { evaluateIntent } = require('./evaluate');

// The Guard wires policy + ledger + executor together:
//
//   submit(intent)
//     1. compute today's executed total from the ledger
//     2. evaluate the intent against the policy
//     3. if (and only if) allowed, hand it to the executor
//     4. append ONE audit entry recording intent + decision + reasons
//        + executed flag + tx reference
//     5. return the full result
//
// submit() never throws on a bad intent: the evaluator denies it and the
// denial itself is written to the ledger.

function storableIntent(intent) {
  try {
    return JSON.parse(JSON.stringify(intent));
  } catch {
    return { unserializable: true, kind: typeof intent };
  }
}

class Guard {
  constructor({ policy, ledger, executor }) {
    this.policy = policy;
    this.ledger = ledger;
    this.executor = executor || null;
  }

  async submit(intent) {
    const asset =
      intent && typeof intent === 'object' && typeof intent.asset === 'string' && intent.asset
        ? intent.asset
        : 'NEAR';
    const spentToday = this.ledger.spentToday(asset);
    const { decision, reasons } = evaluateIntent(this.policy, intent, { spentToday });

    let executed = false;
    let txRef = null;
    let execError = null;
    if (decision === 'allow' && this.executor) {
      try {
        const result = await this.executor.execute(intent);
        executed = true;
        txRef = result && result.txRef ? result.txRef : null;
      } catch (err) {
        execError = err && err.message ? err.message : String(err);
      }
    }

    const entry = this.ledger.append({
      type: 'intent',
      intent: storableIntent(intent),
      decision,
      reasons,
      executed,
      txRef,
      ...(execError ? { execError } : {}),
    });

    return { decision, reasons, executed, txRef, execError, entry };
  }
}

module.exports = { Guard };
