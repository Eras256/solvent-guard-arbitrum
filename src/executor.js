'use strict';

// Executor interface: anything with
//   async execute(intent) -> { txRef, status }
// The Guard only ever calls execute() for intents the policy engine
// allowed. Phase 1 ships a mock; phase 2 adds a NEAR testnet executor
// (near-api-js) behind exactly this interface — see README,
// "NEAR integration (phase 2)".

class MockExecutor {
  constructor() {
    this.counter = 0;
  }

  async execute(_intent) {
    this.counter += 1;
    return {
      txRef: `mock-tx-${String(this.counter).padStart(4, '0')}`,
      status: 'success (mock — no chain involved in phase 1)',
    };
  }
}

module.exports = { MockExecutor };
