#!/usr/bin/env node
'use strict';

// Compile contracts/SolventGuardVault.sol + contracts/MockUSDC.sol with
// solc-js (bundled compiler — no download, no network). Writes ABI +
// bytecode to build/<Contract>.json. Usage: npm run compile

const fs = require('node:fs');
const path = require('node:path');
const solc = require('solc');

const root = path.join(__dirname, '..');
const contractsDir = path.join(root, 'contracts');
const outDir = path.join(root, 'build');

function compile() {
  const sources = {};
  for (const file of fs.readdirSync(contractsDir)) {
    if (!file.endsWith('.sol')) continue;
    sources[file] = { content: fs.readFileSync(path.join(contractsDir, file), 'utf8') };
  }
  const input = {
    language: 'Solidity',
    sources,
    settings: {
      optimizer: { enabled: true, runs: 200 },
      outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } },
    },
  };
  const output = JSON.parse(solc.compile(JSON.stringify(input)));
  const errors = (output.errors || []).filter((e) => e.severity === 'error');
  const warnings = (output.errors || []).filter((e) => e.severity === 'warning');
  for (const w of warnings) console.error(`warning: ${w.formattedMessage}`);
  if (errors.length) {
    for (const e of errors) console.error(e.formattedMessage);
    throw new Error(`compilation failed with ${errors.length} error(s)`);
  }
  fs.mkdirSync(outDir, { recursive: true });
  for (const [source, contracts] of Object.entries(output.contracts)) {
    for (const [name, compiled] of Object.entries(contracts)) {
      const out = {
        contractName: name,
        source,
        abi: compiled.abi,
        bytecode: '0x' + compiled.evm.bytecode.object,
      };
      fs.writeFileSync(path.join(outDir, `${name}.json`), JSON.stringify(out, null, 2) + '\n');
      console.log(`compiled ${name} (${source}) — bytecode ${compiled.evm.bytecode.object.length / 2} bytes`);
    }
  }
}

compile();
