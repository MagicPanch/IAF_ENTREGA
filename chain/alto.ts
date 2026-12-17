import { AppError } from '../server/domain.ts';

type Quantity = `0x${string}`;

export class StaleGasPriceError extends AppError {
  constructor() {
    super(409, 'El precio del gas cambió. Prepará la operación de nuevo para volver a firmarla.');
  }
}

export async function bundle(method: string, params: unknown[], fetcher: typeof fetch = fetch) {
  try {
    const response = await fetcher('http://127.0.0.1:4337/v2/rpc', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(6500),
    });
    const payload = await response.json();
    if (response.ok && !payload.error) return payload.result;
    if (payload.error) {
      const message = String(payload.error.message);
      if (method === 'eth_sendUserOperation' && /max(?:Priority)?FeePerGas must be at least|pimlico_getUserOperationGasPrice/i.test(message)) {
        throw new StaleGasPriceError();
      }
      throw new AppError(409, 'Alto rechazó la operación: ' + message.slice(0, 240));
    }
  } catch (error) {
    if (error instanceof AppError) throw error;
  }
  throw new AppError(503, 'Alto no responde en el puerto 4337.');
}

function isQuantity(value: unknown): value is Quantity {
  return typeof value === 'string' && /^0x(?:0|[1-9a-f][0-9a-f]*)$/i.test(value);
}

export async function gasFees(fetcher?: typeof fetch) {
  const quote = await bundle('pimlico_getUserOperationGasPrice', [], fetcher);
  const maxFeePerGas = quote?.fast?.maxFeePerGas;
  const maxPriorityFeePerGas = quote?.fast?.maxPriorityFeePerGas;
  if (!isQuantity(maxFeePerGas) || !isQuantity(maxPriorityFeePerGas) ||
      BigInt(maxFeePerGas) === 0n || BigInt(maxPriorityFeePerGas) > BigInt(maxFeePerGas)) {
    throw new AppError(502, 'Alto no devolvió un precio de gas válido.');
  }
  return { maxFeePerGas, maxPriorityFeePerGas };
}
