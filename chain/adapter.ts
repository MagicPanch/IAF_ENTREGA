import { readFile } from 'node:fs/promises';
import { AppError, assertBalance } from '../server/domain.ts';
import {
  concatHex, createPublicClient, createWalletClient, encodeFunctionData, getAddress, http, isAddress,
  numberToHex, parseAbi, recoverMessageAddress, zeroAddress,
} from 'viem';
import { getUserOperationHash } from 'viem/account-abstraction';
import { foundry } from 'viem/chains';
import type { Address, Hex } from 'viem';

const transport = http('http://127.0.0.1:8545', { retryCount: 0, timeout: 6000 });
const rpc = createPublicClient({ chain: foundry, transport });
const writer = createWalletClient({ chain: foundry, transport });
const factoryAbi = parseAbi(['function accounts(address) view returns (address)', 'function create(address) returns (address)']);
const balanceAbi = parseAbi(['function balanceOf(address) view returns (uint256)']);
const executeAbi = parseAbi(['function execute(bytes32,bytes)']);
const transferAbi = parseAbi(['function send(address,uint256)']);
const entryAbi = parseAbi(['function getNonce(address,uint192) view returns (uint256)']);
const creations = new Map<Address, Promise<Address>>();

type Deployment = { entryPoint: Address; factory: Address; paymaster: Address; token: Address; validator: Address; executor: Address };
type Operation = {
  sender: Address; nonce: Hex; callData: Hex; signature: Hex;
  paymaster: Address; paymasterData: Hex;
  callGasLimit: Hex; verificationGasLimit: Hex; preVerificationGas: Hex;
  maxFeePerGas: Hex; maxPriorityFeePerGas: Hex; paymasterVerificationGasLimit: Hex; paymasterPostOpGasLimit: Hex;
};

async function config(): Promise<Deployment> {
  try { return JSON.parse(await readFile(new URL('../.wallet/chain.json', import.meta.url), 'utf8')); }
  catch { throw new AppError(503, 'Todavía falta desplegar los contratos del MVP2. Consultá el README.'); }
}

async function bundle(method: string, params: unknown[]) {
  let response;
  try {
    response = await fetch('http://127.0.0.1:4337/v2/rpc', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(6500),
    });
    const result = await response.json();
    if (response.ok && !result.error) return result.result;
    if (result.error) throw new AppError(409, 'Alto rechazó la operación: ' + String(result.error.message).slice(0, 240));
  } catch (error) {
    if (error instanceof AppError) throw error;
  }
  throw new AppError(503, 'Alto no responde en el puerto 4337.');
}

function signer(owner: unknown): Address {
  if (typeof owner !== 'string' || !isAddress(owner) || getAddress(owner) === zeroAddress) {
    throw new AppError(400, 'Conectá una dirección de billetera válida.');
  }
  return getAddress(owner);
}

function lookup(owner: Address, deployment: Deployment) {
  return rpc.readContract({ address: deployment.factory, abi: factoryAbi, functionName: 'accounts', args: [owner] });
}

async function createAccount(owner: Address, deployment: Deployment) {
  const existing = await lookup(owner, deployment);
  if (existing !== zeroAddress) return existing;
  const [deployer] = await writer.getAddresses();
  const hash = await writer.writeContract({ account: deployer, address: deployment.factory, abi: factoryAbi, functionName: 'create', args: [owner] });
  const receipt = await rpc.waitForTransactionReceipt({ hash, timeout: 12_000 });
  if (receipt.status !== 'success') throw new AppError(503, 'No se pudo crear la cuenta inteligente.');
  return lookup(owner, deployment);
}

export async function readAccount(value: unknown) {
  const owner = signer(value);
  const deployment = await config();
  let creating = creations.get(owner);
  if (!creating) {
    creating = createAccount(owner, deployment).finally(() => creations.delete(owner));
    creations.set(owner, creating);
  }
  const account = await creating;
  const balance = await rpc.readContract({ address: deployment.token, abi: balanceAbi, functionName: 'balanceOf', args: [account] });
  return { owner, account, balance: Number(balance), chainId: foundry.id };
}

export async function prepareTransfer(owner: unknown, recipient: Address, amount: number) {
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new AppError(400, 'Importe inválido.');
  const account = await readAccount(owner);
  assertBalance(amount, account.balance);
  const deployed = await config();
  const nonce = await rpc.readContract({
    address: deployed.entryPoint, abi: entryAbi, functionName: 'getNonce',
    args: [account.account, BigInt(deployed.validator) << 32n],
  });
  const execution = encodeFunctionData({ abi: transferAbi, functionName: 'send', args: [recipient, BigInt(amount)] });
  const target = concatHex([deployed.executor, numberToHex(0, { size: 32 }), execution]);
  const callData = encodeFunctionData({ abi: executeAbi, functionName: 'execute', args: [numberToHex(0, { size: 32 }), target] });
  const fees = await rpc.estimateFeesPerGas();
  const operation: Operation = {
    sender: account.account, nonce: numberToHex(nonce), callData,
    signature: ('0x' + '11'.repeat(64) + '1b') as Hex,
    paymaster: deployed.paymaster, paymasterData: '0x',
    maxFeePerGas: numberToHex(fees.maxFeePerGas), maxPriorityFeePerGas: numberToHex(fees.maxPriorityFeePerGas),
    callGasLimit: '0x0', verificationGasLimit: '0x0', preVerificationGas: '0x0',
    paymasterVerificationGasLimit: '0x186a0', paymasterPostOpGasLimit: '0xc350',
  };
  const estimate = await bundle('eth_estimateUserOperationGas', [operation, deployed.entryPoint]);
  for (const field of ['callGasLimit', 'verificationGasLimit', 'preVerificationGas', 'paymasterVerificationGasLimit', 'paymasterPostOpGasLimit'] as const) {
    const value = BigInt(estimate[field] ?? operation[field]);
    operation[field] = numberToHex(value + value / 5n);
  }
  const hash = opHash(deployed, operation);
  return { ...account, operation, hash };
}

function opHash(deployment: Deployment, operation: Operation) {
  return getUserOperationHash({
    chainId: foundry.id, entryPointAddress: deployment.entryPoint, entryPointVersion: '0.7',
    userOperation: {
      ...operation, nonce: BigInt(operation.nonce), callGasLimit: BigInt(operation.callGasLimit),
      verificationGasLimit: BigInt(operation.verificationGasLimit), preVerificationGas: BigInt(operation.preVerificationGas),
      maxFeePerGas: BigInt(operation.maxFeePerGas), maxPriorityFeePerGas: BigInt(operation.maxPriorityFeePerGas),
      paymasterVerificationGasLimit: BigInt(operation.paymasterVerificationGasLimit),
      paymasterPostOpGasLimit: BigInt(operation.paymasterPostOpGasLimit),
    },
  });
}

export async function submitTransfer(owner: string, hash: Hex, operation: Operation, signature: Hex) {
  if (typeof signature !== 'string' || !/^0x[0-9a-fA-F]{130}$/.test(signature)) throw new AppError(400, 'Firma inválida.');
  const deployed = await config();
  const recovered = await recoverMessageAddress({ message: { raw: hash }, signature }).catch(() => null);
  if (opHash(deployed, operation) !== hash || recovered !== signer(owner)) {
    throw new AppError(400, 'La firma no corresponde a esta operación.');
  }
  try {
    const result = await bundle('eth_sendUserOperation', [{ ...operation, signature }, deployed.entryPoint]);
    if (String(result).toLowerCase() !== hash.toLowerCase()) throw new AppError(502, 'Alto devolvió un hash inesperado.');
  } catch (error) {
    const known = await bundle('eth_getUserOperationByHash', [hash]).catch(() => null);
    if (!known) throw error;
  }
}

export async function transferReceipt(hash: Hex) {
  const receipt = await bundle('eth_getUserOperationReceipt', [hash]);
  if (!receipt) return null;
  return {
    state: receipt.success === true ? 'confirmed' : 'failed',
    transactionHash: receipt.receipt.transactionHash,
    sponsoredGas: BigInt(receipt.actualGasCost).toString(),
  };
}
