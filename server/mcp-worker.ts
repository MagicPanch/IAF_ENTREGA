import { createInterface } from 'node:readline';
import { AppError, contactFor } from './domain.ts';

const tools = [
  { name: 'resolve_contact', description: 'Localiza un destinatario de prueba', inputSchema: { type: 'object', properties: { contactId: { type: 'string' } }, required: ['contactId'] } },
  { name: 'read_balance', description: 'Consulta el saldo de prueba de una cuenta', inputSchema: { type: 'object', properties: { owner: { type: 'string' } }, required: ['owner'] } },
  { name: 'prepare_transfer', description: 'Construye una operación de prueba sin firmarla', inputSchema: { type: 'object', properties: { owner: { type: 'string' }, contactId: { type: 'string' }, amount: { type: 'integer' } }, required: ['owner', 'contactId', 'amount'] } },
];

async function call(name: string, args: any) {
  if (name === 'resolve_contact') return contactFor(args.contactId);
  if (name === 'read_balance' || name === 'prepare_transfer') {
    const chain = await import('../chain/adapter.ts');
    return name === 'read_balance'
      ? chain.readAccount(args.owner)
      : chain.prepareTransfer(args.owner, contactFor(args.contactId).address, args.amount);
  }
  throw new AppError(400, 'Herramienta MCP desconocida.');
}

createInterface({ input: process.stdin }).on('line', async line => {
  let message: any;
  try { message = JSON.parse(line); } catch { return; }
  if (message.id === undefined) return;
  const send = (body: object) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: message.id, ...body }) + '\n');
  if (message.method === 'initialize') return send({ result: { protocolVersion: '2025-11-25', capabilities: { tools: {} }, serverInfo: { name: 'iaf-local', version: '0.2.0' } } });
  if (message.method === 'tools/list') return send({ result: { tools } });
  if (message.method !== 'tools/call') return send({ error: { code: -32601, message: 'Método desconocido.' } });
  try {
    const result = await call(message.params.name, message.params.arguments);
    send({ result: { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result } });
  } catch (error) {
    const status = error instanceof AppError ? error.status : 503;
    const text = error instanceof AppError ? error.message : 'La red local no está disponible. Revisá los pasos de arranque del MVP2.';
    send({ result: { isError: true, structuredContent: { status }, content: [{ type: 'text', text }] } });
  }
});
