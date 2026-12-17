import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { createPublicClient, http, parseAbi } from 'viem';
import { privateKeyToAccount, generatePrivateKey } from 'viem/accounts';
import { foundry } from 'viem/chains';
import { prepareTransfer, readAccount, submitTransfer, transferReceipt } from './adapter.ts';
import { contacts } from '../server/domain.ts';

test('ERC-4337 sponsored operation through local Alto', { timeout: 65_000 }, async () => {
  const user = privateKeyToAccount(generatePrivateKey());
  const stranger = privateKeyToAccount(generatePrivateKey());
  const deployment = JSON.parse(await readFile(new URL('../.wallet/chain.json', import.meta.url), 'utf8'));
  const rpc = createPublicClient({ chain: foundry, transport: http('http://127.0.0.1:8545') });
  const token = parseAbi(['function balanceOf(address) view returns (uint256)']);
  const recipient = contacts[0].address;
  const readToken = () => rpc.readContract({ address: deployment.token, abi: token, functionName: 'balanceOf', args: [recipient] });
  const readDeposit = () => rpc.readContract({
    address: deployment.entryPoint, abi: parseAbi(['function balanceOf(address) view returns (uint256)']),
    functionName: 'balanceOf', args: [deployment.paymaster],
  });
  const initial = await readToken();
  const initialDeposit = await readDeposit();
  const draft = await prepareTransfer(user.address, recipient, 1000);
  assert.equal(draft.balance, 10000);
  assert.equal(draft.operation.paymaster, deployment.paymaster);
  const wrongSignature = await stranger.signMessage({ message: { raw: draft.hash } });
  await assert.rejects(submitTransfer(user.address, draft.hash, draft.operation, wrongSignature), /firma/);
  const signature = await user.signMessage({ message: { raw: draft.hash } });
  await submitTransfer(user.address, draft.hash, draft.operation, signature);
  let result;
  for (let attempt = 0; attempt < 25; attempt++) {
    result = await transferReceipt(draft.hash);
    if (result) break;
    await new Promise(resolve => setTimeout(resolve, 1500));
  }
  assert.equal(result?.state, 'confirmed');
  assert.ok(BigInt(result!.sponsoredGas) > 0n);
  assert.ok(await readDeposit() < initialDeposit);
  assert.equal(await readToken(), initial + 1000n);
  assert.equal((await readAccount(user.address)).balance, 9000);
  assert.equal(await rpc.getBalance({ address: user.address }), 0n);
});
