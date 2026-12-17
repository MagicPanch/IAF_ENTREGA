import assert from 'node:assert/strict';
import { test } from 'node:test';
import { errorMessage, signTransfer, type Provider } from '../web/wallet.ts';

const owner = '0x0000000000000000000000000000000000000100';
const hash = '0x' + '12'.repeat(32);
const signature = '0x' + '34'.repeat(65);

test('browser wallet shows JSON-RPC errors returned as plain objects', () => {
  assert.match(errorMessage({ code: -32002, message: 'Request already pending' }), /solicitud pendiente/);
  assert.match(errorMessage({ code: 4100 }), /no autorizó esta cuenta/);
  assert.equal(errorMessage({ code: -32602, message: 'Invalid parameters' }), 'MetaMask (-32602): Invalid parameters');
  assert.equal(errorMessage(new Error('Alto no pudo responder.')), 'Alto no pudo responder.');
});

test('signing selects Anvil after adding it and asks the connected owner to sign', async () => {
  const calls: string[] = [];
  let chainId = '0x1';
  let added = false;
  const wallet: Provider = {
    async request({ method, params }) {
      calls.push(method);
      switch (method) {
        case 'eth_chainId': return chainId;
        case 'wallet_switchEthereumChain':
          if (!added) throw { code: 4902 };
          chainId = '0x7a69';
          return null;
        case 'wallet_addEthereumChain':
          added = true;
          return null;
        case 'eth_accounts': return [owner];
        case 'personal_sign':
          assert.deepEqual(params, [hash, owner]);
          return signature;
        default: assert.fail(method);
      }
    },
  };

  assert.equal(await signTransfer(wallet, owner, hash), signature);
  assert.deepEqual(calls, [
    'eth_chainId', 'wallet_switchEthereumChain', 'wallet_addEthereumChain', 'eth_chainId',
    'wallet_switchEthereumChain', 'eth_chainId', 'eth_accounts', 'personal_sign',
  ]);
});

test('signing stops before MetaMask prompts when the draft or owner is unavailable', async () => {
  const provider: Provider = {
    async request({ method }) {
      if (method === 'eth_chainId') return '0x7a69';
      if (method === 'eth_accounts') return [];
      assert.fail('Unexpected wallet request: ' + method);
    },
  };
  await assert.rejects(signTransfer(provider, owner, undefined), /hash válido/);
  await assert.rejects(signTransfer(provider, owner, hash), /cuenta que preparó/);
});
