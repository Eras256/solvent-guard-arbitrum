#!/usr/bin/env node
'use strict';

// Solvent Guard (Arbitrum) — dashboard generator.
//
//   npm run dashboard            # run the live Sepolia demo, then rebuild
//   npm run dashboard -- --no-run   # rebuild from the existing ledger only
//   npm run dashboard -- --ledger <path>
//
// Pipeline: (optionally) run bin/demo-arb.js, which appends its scenarios
// to the PERSISTENT ledger (demo-ledger.jsonl); then read policy.arb.json
// + that ledger, build the dashboard data document (src/dashboard-data.js),
// and emit:
//   dashboard/data.json   — the data, standalone (for tooling/judges)
//   dashboard/index.html  — template + data inlined in one file, so it
//                           renders identically over HTTP and file://
//
// Only public testnet data lands in the output (addresses, tx hashes,
// policy, decisions). The agent's private key is used by the demo
// subprocess via env / hidden_files/arb.env and is never read here
// beyond the agent address, and never written to the dashboard.

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { loadPolicy } = require('../src/policy');
const { Ledger } = require('../src/ledger');
const { buildDashboardData, renderDashboardHtml } = require('../src/dashboard-data');

function loadEnvFile(file) {
  const found = {};
  if (!fs.existsSync(file)) return found;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m) found[m[1]] = m[2];
  }
  return found;
}

function main() {
  const root = path.join(__dirname, '..');
  const args = process.argv.slice(2);
  const noRun = args.includes('--no-run');
  const ledgerFlag = args.indexOf('--ledger');
  const ledgerPath =
    (ledgerFlag >= 0 && args[ledgerFlag + 1]) ||
    process.env.SOLVENT_GUARD_LEDGER ||
    path.join(root, 'demo-ledger.jsonl');

  if (!noRun) {
    console.log('dashboard: running the live Sepolia demo (npm run demo:arb equivalent)…');
    const res = spawnSync(process.execPath, [path.join(root, 'bin', 'demo-arb.js')], {
      cwd: root,
      stdio: 'inherit',
      env: { ...process.env, NODE_USE_ENV_PROXY: process.env.NODE_USE_ENV_PROXY || '1' },
    });
    if (res.status !== 0) {
      console.error(`dashboard: demo:arb exited with ${res.status}; refusing to build a dashboard from a failed run.`);
      console.error('dashboard: re-run with --no-run to render the existing ledger instead.');
      process.exit(res.status || 1);
    }
  }

  if (!fs.existsSync(ledgerPath)) {
    console.error(`dashboard: no ledger at ${ledgerPath}. Run \`npm run demo:arb\` once first.`);
    process.exit(2);
  }

  const policy = loadPolicy(path.join(root, 'policy.arb.json'));
  const ledger = new Ledger(ledgerPath);

  const deployment = JSON.parse(fs.readFileSync(path.join(root, 'deployments.json'), 'utf8'));
  const envFile = path.join(root, 'hidden_files', 'arb.env');
  const fileEnv = loadEnvFile(envFile);
  const agent = fileEnv.ARB_AGENT_PRIVATE_KEY
    ? new (require('ethers').Wallet)(fileEnv.ARB_AGENT_PRIVATE_KEY).address
    : deployment.agent;

  const data = buildDashboardData({
    policy,
    ledger,
    networkId: deployment.network,
    asset: 'USDC',
    accounts: {
      agent,
      vault: deployment.vault,
      payee: deployment.deployer,
      token: deployment.token,
    },
  });

  const template = fs.readFileSync(path.join(root, 'dashboard-template.html'), 'utf8');
  const html = renderDashboardHtml(template, data);

  const outDir = path.join(root, 'dashboard');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'data.json'), JSON.stringify(data, null, 2) + '\n');
  fs.writeFileSync(path.join(outDir, 'index.html'), html);

  console.log('dashboard: wrote dashboard/index.html + dashboard/data.json');
  console.log(`dashboard: ${data.totals.entries} ledger entries · executed today ${data.totals.executedToday} ${data.asset} of ${data.totals.dailyCap} ${data.asset} cap · integrity ${data.integrity.ok ? 'OK' : 'BROKEN'}`);
  console.log('dashboard: serve with any static server (e.g. `npx serve dashboard`) or open dashboard/index.html directly.');
}

main();
