import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bundle, gasFees, StaleGasPriceError } from '../chain/alto.ts';

test('the operation uses the fast quote from Alto', async () => {
  const fast = { maxFeePerGas: '0x54000000', maxPriorityFeePerGas: '0x12000000' };
  const quote = await gasFees(async (url, init) => {
    assert.equal(url, 'http://127.0.0.1:4337/v2/rpc');
    assert.deepEqual(JSON.parse(String(init?.body)), {
      jsonrpc: '2.0', id: 1, method: 'pimlico_getUserOperationGasPrice', params: [],
    });
    return Response.json({
      result: { standard: { maxFeePerGas: '0x52000000', maxPriorityFeePerGas: '0x11000000' }, fast },
    });
  });
  assert.deepEqual(quote, fast);
  await assert.rejects(gasFees(async () => Response.json({
    result: { fast: { maxFeePerGas: '0x1', maxPriorityFeePerGas: '0x2' } },
  })), /precio de gas válido/);
});

test('Alto distinguishes a stale signed gas quote from other rejections', async () => {
  const priceError = async () => Response.json({
    error: { message: 'maxFeePerGas must be at least 1394581912 (current maxFeePerGas: 1361845684) - use pimlico_getUserOperationGasPrice to get the current gas price' },
  });
  await assert.rejects(bundle('eth_sendUserOperation', [], priceError), StaleGasPriceError);
  await assert.rejects(bundle('eth_estimateUserOperationGas', [], priceError), /Alto rechazó la operación/);
  await assert.rejects(bundle('eth_sendUserOperation', [], async () => Response.json({
    error: { message: 'AA24 signature error' },
  })), /AA24 signature error/);
});
