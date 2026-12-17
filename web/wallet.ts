export type Provider = { request: (call: { method: string; params?: unknown[] }) => Promise<unknown> };

const anvil = { chainId: '0x7a69' };

function rpcCode(error: unknown) {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined;
  return typeof error.code === 'number' ? error.code : undefined;
}

export function errorMessage(error: unknown): string {
  if (rpcCode(error) === 4001) return 'Se canceló la solicitud en MetaMask.';
  if (rpcCode(error) === -32002) return 'MetaMask ya tiene una solicitud pendiente. Abrí la extensión para revisarla.';
  if (rpcCode(error) === 4100) return 'MetaMask no autorizó esta cuenta. Volvé a conectar la cuenta de prueba en IAF.';
  if (typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string') {
    const code = rpcCode(error);
    return code === undefined ? error.message : `MetaMask (${code}): ${error.message}`;
  }
  return 'Ocurrió un error.';
}

export async function selectAnvil(wallet: Provider) {
  if (await wallet.request({ method: 'eth_chainId' }) === anvil.chainId) return;
  const switchRequest = { method: 'wallet_switchEthereumChain', params: [anvil] };
  try {
    await wallet.request(switchRequest);
  } catch (error) {
    if (rpcCode(error) !== 4902) throw error;
    await wallet.request({ method: 'wallet_addEthereumChain', params: [{
      ...anvil, chainName: 'IAF · Anvil', rpcUrls: ['http://127.0.0.1:8545'],
      nativeCurrency: { name: 'Test Ether', symbol: 'ETH', decimals: 18 },
    }] });
    if (await wallet.request({ method: 'eth_chainId' }) !== anvil.chainId) await wallet.request(switchRequest);
  }
  if (await wallet.request({ method: 'eth_chainId' }) !== anvil.chainId) {
    throw new Error('Seleccioná la red local Anvil en MetaMask.');
  }
}

export async function signTransfer(wallet: Provider, owner: string, hash: string | undefined): Promise<string> {
  if (!hash || !/^0x[\da-f]{64}$/i.test(hash)) throw new Error('El borrador no tiene un hash válido. Prepará la transferencia de nuevo.');
  await selectAnvil(wallet);
  const accounts = await wallet.request({ method: 'eth_accounts' });
  if (!Array.isArray(accounts) || !accounts.some(address => typeof address === 'string' && address.toLowerCase() === owner.toLowerCase())) {
    throw new Error('La cuenta que preparó la transferencia no está conectada en MetaMask. Volvé a seleccionar esa cuenta.');
  }
  const signature = await wallet.request({ method: 'personal_sign', params: [hash, owner] });
  if (typeof signature !== 'string' || !/^0x[\da-f]{130}$/i.test(signature)) {
    throw new Error('MetaMask no devolvió una firma válida.');
  }
  return signature;
}
