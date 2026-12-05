const fs = require('node:fs');
const path = require('node:path');
const solc = require('solc');
const root = process.cwd();
const contractsDir = path.join(root, 'contracts');
const sources = {};
for (const file of fs.readdirSync(contractsDir)) {
  if (!file.endsWith('.sol')) continue;
  sources[file] = { content: fs.readFileSync(path.join(contractsDir, file), 'utf8') };
}
const input = { language: 'Solidity', sources,
  settings: { optimizer: { enabled: true, runs: 200 },
    outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object', 'metadata'] } } } };
const output = JSON.parse(solc.compile(JSON.stringify(input)));
const targets = [
  { name: 'SolventGuardVault', address: '0x7292DC3eddB1ba644935803c6a48319BB1324D0E' },
  { name: 'MockUSDC', address: '0xe68457e6f3aa988B16196841cF3D1a54f4c13367' },
];
for (const t of targets) {
  let compiled = null;
  for (const contracts of Object.values(output.contracts)) if (contracts[t.name]) compiled = contracts[t.name];
  const built = JSON.parse(fs.readFileSync(path.join(root, 'build', t.name + '.json'), 'utf8'));
  if ('0x' + compiled.evm.bytecode.object !== built.bytecode) { console.log(t.name, 'BYTECODE MISMATCH'); process.exit(1); }
  const files = {};
  for (const [f, s] of Object.entries(sources)) files[f] = s.content;
  files['metadata.json'] = compiled.metadata;
  fs.writeFileSync(`/var/tmp/sourcify-${t.name}.json`, JSON.stringify({ address: t.address, chain: '421614', files }));
  console.log(t.name, 'payload written');
}
