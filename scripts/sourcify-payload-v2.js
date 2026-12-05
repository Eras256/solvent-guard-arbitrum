const fs = require('node:fs');
const path = require('node:path');
const root = process.cwd();
const contractsDir = path.join(root, 'contracts');
const sources = {};
for (const file of fs.readdirSync(contractsDir)) {
  if (!file.endsWith('.sol')) continue;
  sources[file] = { content: fs.readFileSync(path.join(contractsDir, file), 'utf8') };
}
const stdJsonInput = { language: 'Solidity', sources,
  settings: { optimizer: { enabled: true, runs: 200 },
    outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object', 'metadata'] } } } };
const targets = [
  { name: 'SolventGuardVault', file: 'SolventGuardVault.sol', address: '0x7292DC3eddB1ba644935803c6a48319BB1324D0E' },
  { name: 'MockUSDC', file: 'MockUSDC.sol', address: '0xe68457e6f3aa988B16196841cF3D1a54f4c13367' },
];
for (const t of targets) {
  const body = { stdJsonInput, compilerVersion: '0.8.39+commit.ce47f2c8',
    contractIdentifier: `${t.file}:${t.name}` };
  fs.writeFileSync(`/var/tmp/sourcify2-${t.name}.json`, JSON.stringify(body));
  console.log(t.name, 'v2 payload written');
}
