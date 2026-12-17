import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import solc from 'solc';
import { createPublicClient, createWalletClient, http, parseEther } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { foundry } from 'viem/chains';
import { entryPoint07Address } from 'viem/account-abstraction';

const chainDirectory = fileURLToPath(new URL('.', import.meta.url));
const transport = http('http://127.0.0.1:8545', { retryCount: 0 });
const reader = createPublicClient({ chain: foundry, transport });
for (let attempt = 0; ; attempt++) {
  try {
    if (await reader.getChainId() !== foundry.id) throw new Error('Wrong chain');
    break;
  } catch (error) {
    if (attempt === 19) throw new Error('Anvil no responde en 127.0.0.1:8545.', { cause: error });
    await new Promise(resolve => setTimeout(resolve, 500));
  }
}
const wallet = createWalletClient({ chain: foundry, transport });
const [deployer] = await wallet.getAddresses();
const outputDirectory = fileURLToPath(new URL('../.wallet/', import.meta.url));
const deploymentFile = join(outputDirectory, 'chain.json');
const previous = await readFile(deploymentFile, 'utf8').then(JSON.parse).catch(() => null);
if (previous && await reader.getCode({ address: previous.factory })) {
  console.log('Contratos locales disponibles en ' + deploymentFile);
  process.exit(0);
}
const base = '@account-abstraction/contracts/core/';
const sources = Object.fromEntries(await Promise.all(
  ['Wallet.sol', 'Paymaster.sol', base + 'EntryPoint.sol', base + 'EntryPointSimulations.sol'].map(async name => [
    name, { content: await readFile(join(chainDirectory, name.startsWith('@') ? 'node_modules/' + name : name), 'utf8') },
  ]),
));
const compilation = JSON.parse(solc.compile(JSON.stringify({
  language: 'Solidity', sources,
  settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: 'cancun', outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } } },
}), { import: (name: string) => {
  try { return { contents: readFileSync(join(chainDirectory, 'node_modules', name), 'utf8') }; }
  catch { return { error: 'Import unavailable: ' + name }; }
} }));
const errors = compilation.errors?.filter((item: any) => item.severity === 'error') ?? [];
if (errors.length) throw new Error(errors.map((item: any) => item.formattedMessage).join('\n'));
async function deploy(file: string, name: string, args: unknown[] = []) {
  const contract = compilation.contracts[file][name];
  const hash = await wallet.deployContract({ account: deployer, abi: contract.abi, bytecode: '0x' + contract.evm.bytecode.object as `0x${string}`, args });
  const receipt = await reader.waitForTransactionReceipt({ hash });
  if (!receipt.contractAddress || receipt.status !== 'success') throw new Error('Deployment failed: ' + name);
  return { address: receipt.contractAddress, abi: contract.abi };
}
const entryPoint = await deploy(base + 'EntryPoint.sol', 'EntryPoint');
const entryPointCode = await reader.getCode({ address: entryPoint.address });
if (!entryPointCode) throw new Error('Missing EntryPoint runtime code.');
// Match the standard v0.7 address on the isolated local chain.
await (reader.request as any)({ method: 'anvil_setCode', params: [entryPoint07Address, entryPointCode] });
const simulations = await deploy(base + 'EntryPointSimulations.sol', 'EntryPointSimulations');
const factory = await deploy('Wallet.sol', 'DemoFactory', [entryPoint07Address]);
const paymaster = await deploy('Paymaster.sol', 'DemoPaymaster', [entryPoint07Address, factory.address]);
async function fund(functionName: string, value: bigint, args: unknown[] = []) {
  const hash = await wallet.writeContract({ account: deployer, address: paymaster.address, abi: paymaster.abi, functionName, args, value });
  if ((await reader.waitForTransactionReceipt({ hash })).status !== 'success') throw new Error('Paymaster funding failed.');
}
await fund('deposit', parseEther('5'));
await fund('addStake', parseEther('1'), [1]);
const bundlerKey = generatePrivateKey();
const funding = await wallet.sendTransaction({ account: deployer, to: privateKeyToAccount(bundlerKey).address, value: parseEther('10') });
await reader.waitForTransactionReceipt({ hash: funding });
const lookup = (functionName: string) => reader.readContract({ address: factory.address, abi: factory.abi, functionName });
await mkdir(outputDirectory, { recursive: true });
await writeFile(join(outputDirectory, 'alto.json'), JSON.stringify({
  'network-name': 'iaf-local', 'rpc-url': 'http://anvil:8545', port: 4337, 'safe-mode': false,
  entrypoints: entryPoint07Address,
  'entrypoint-simulation-contract-v7': simulations.address,
  'executor-private-keys': bundlerKey, 'utility-private-key': bundlerKey,
  'min-executor-balance': '1000000000000000000', 'max-bundle-wait': 2, 'api-version': 'v2',
}, null, 2));
await writeFile(deploymentFile, JSON.stringify({
  entryPoint: entryPoint07Address, factory: factory.address, paymaster: paymaster.address,
  token: await lookup('token'), validator: await lookup('validator'), executor: await lookup('executor'),
}, null, 2));
console.log('Cuenta modular, token y paymaster desplegados en Anvil.');
