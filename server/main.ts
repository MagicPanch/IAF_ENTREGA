import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { createGeminiInterpreter, createInterpreter, type Interpret } from './ai.ts';
import { AppError, amountInUnits, contactFor, contacts } from './domain.ts';
import { startMcp } from './mcp.ts';
import { createStore } from './store.ts';
import { StaleGasPriceError } from '../chain/alto.ts';

type Draft = {
  id: string; contact: string; address: string; amount: number;
  balance: number; owner?: string; hash?: string; operation?: any;
  state?: 'pending' | 'confirmed' | 'failed'; transactionHash?: string;
  sponsoredGas?: string; date?: string; latency?: number; confirmationMs?: number;
};
const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'application/javascript']],
  ['/app.css', ['app.css', 'text/css']],
]);

export function createApp(store: ReturnType<typeof createStore>, interpret: Interpret, aiEnabled: boolean, forwardedOrigin?: string) {
  const forwardedHost = forwardedOrigin ? new URL(forwardedOrigin).host : undefined;
  let mcp: ReturnType<typeof startMcp> | undefined;
  const pending = new Map<string, Draft>();
  const call = (name: string, args: object) => (mcp ??= startMcp()).call(name, args);
  const routes = async (method: string, url: URL, body: any) => {
    const route = method + ' ' + url.pathname;
    if (route === 'GET /api/state') {
      return { contacts, aiEnabled, balance: store.balance(), history: store.history() };
    }
    if (route === 'GET /api/chain') {
      const account = await call('read_balance', { owner: url.searchParams.get('owner') });
      const history = [...pending.values()].filter(draft => draft.owner === account.owner && draft.state).reverse();
      return { ...account, history: history.map(({ operation, ...draft }) => draft) };
    }
    if (route === 'POST /api/drafts') {
      if (body.mode !== 'chain' && body.mode !== 'simulation') throw new AppError(400, 'Elegí un modo válido.');
      let contactId = body.contactId;
      let input = body.amount;
      let latency: number | undefined;
      if (body.message !== undefined) {
        if (typeof body.message !== 'string' || !body.message.trim() || body.message.length > 500) {
          throw new AppError(400, 'Escribí el pedido en hasta 500 caracteres.');
        }
        const started = performance.now();
        const intent = await interpret(body.message.trim());
        latency = Math.round(performance.now() - started);
        if (intent.contactId === null || intent.amount === null || intent.question) {
          return { question: intent.question || '¿A quién querés transferir y por qué importe?' };
        }
        const expectedCurrency = body.mode === 'chain' ? 'IAF' : 'ARS';
        if (intent.currency && intent.currency !== expectedCurrency) {
          return { question: 'Este entorno usa ' + expectedCurrency + '. Indicá el importe en esa moneda.' };
        }
        contactId = intent.contactId;
        input = intent.amount;
      }
      const amount = amountInUnits(input);
      const contact = body.mode === 'chain' ? await call('resolve_contact', { contactId }) : contactFor(contactId);
      const common = { contact: contact.id, address: contact.address, amount, latency };
      if (body.mode === 'simulation') {
        return { ...common, id: store.draft(contact.id, amount), balance: store.balance() };
      }
      const preparation = await call('prepare_transfer', { owner: body.owner, contactId, amount });
      const draft = { ...common, ...preparation, id: randomUUID() };
      pending.set(draft.id, draft);
      const { operation, ...review } = draft;
      return review;
    }
    if (route === 'POST /api/simulation/confirm') return store.confirm(String(body.id));
    if (route === 'POST /api/drafts/cancel') {
      const id = String(body.id);
      store.cancel(id);
      if (!pending.get(id)?.state) pending.delete(id);
      return { ok: true };
    }
    if (route === 'POST /api/chain/confirm' || route === 'GET /api/chain/status') {
      const draft = pending.get(String(body.id ?? url.searchParams.get('id')));
      if (!draft) throw new AppError(404, 'El borrador de la cadena ya no está disponible.');
      const chain = await import('../chain/adapter.ts');
      if (route.startsWith('POST') && !draft.state) {
        // Set pending before the I/O to prevent concurrent submissions. A transport
        // error may be retried with the same signed operation and nonce.
        draft.state = 'pending';
        draft.date = new Date().toISOString();
        try {
          await chain.submitTransfer(draft.owner!, draft.hash!, draft.operation, body.signature);
        } catch (error) {
          try {
            if (!(error instanceof StaleGasPriceError)) throw error;
            const updated = await call('prepare_transfer', {
              owner: draft.owner, contactId: draft.contact, amount: draft.amount,
            });
            Object.assign(draft, updated);
            const { operation, state, date, ...review } = draft;
            return { ...review, requiresNewSignature: true };
          } finally {
            delete draft.state;
            delete draft.date;
          }
        }
      }
      if (draft.state === 'pending') {
        const receipt = await chain.transferReceipt(draft.hash!);
        if (receipt) Object.assign(draft, receipt, { confirmationMs: Date.now() - Date.parse(draft.date!) });
      }
      const { operation, ...status } = draft;
      return status;
    }
    throw new AppError(404, 'Ruta inexistente.');
  };

  const server = createServer(async (req, res) => {
    try {
      const host = req.headers.host ?? '';
      const localHost = /^(localhost|127\.0\.0\.1)(?::\d+)?$/.test(host);
      if (!localHost && host !== forwardedHost) {
        throw new AppError(403, 'Abrí la aplicación desde localhost o el puerto privado del Codespace.');
      }
      const url = new URL(req.url ?? '/', 'http://localhost');
      const asset = req.method === 'GET' && assets.get(url.pathname);
      if (asset) {
        const content = await readFile(new URL('../dist/' + asset[0], import.meta.url));
        res.writeHead(200, { 'Content-Type': asset[1] }).end(content);
        return;
      }
      const origin = req.headers.origin;
      const fetchSite = req.headers['sec-fetch-site'];
      // Behind Codespaces, the browser can verify the original origin even if the proxy rewrites it.
      const sameOriginViaCodespaces = Boolean(forwardedOrigin) && fetchSite === 'same-origin';
      const knownOrigin = origin === forwardedOrigin || (localHost && origin === 'http://' + host);
      if (fetchSite === 'cross-site' || fetchSite === 'same-site' || (origin && !knownOrigin && !sameOriginViaCodespaces)) {
        throw new AppError(403, 'Origen inválido.');
      }
      let body: any = {};
      if (req.method === 'POST') {
        if (req.headers['content-type'] !== 'application/json') throw new AppError(415, 'Se requiere JSON.');
        const chunks = [];
        let length = 0;
        for await (const chunk of req) {
          length += chunk.length;
          if (length > 16_384) throw new AppError(413, 'El pedido es demasiado grande.');
          chunks.push(chunk);
        }
        try { body = JSON.parse(Buffer.concat(chunks).toString()); } catch { throw new AppError(400, 'JSON inválido.'); }
        if (!body || typeof body !== 'object' || Array.isArray(body)) throw new AppError(400, 'Se requiere un objeto JSON.');
      }
      const data = await routes(req.method ?? 'GET', url, body);
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(data));
    } catch (error) {
      const status = error instanceof AppError ? error.status : 503;
      const message = error instanceof AppError ? error.message : 'El servicio no está disponible. Revisá el arranque en el README.';
      if (!(error instanceof AppError)) console.error(error instanceof Error ? error.message : status);
      res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: message }));
    }
  });
  server.on('close', () => mcp?.close());
  return server;
}

if (import.meta.main) {
  await mkdir('.wallet', { recursive: true });
  const store = createStore('.wallet/wallet.sqlite');
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const openAIKey = process.env.OPENAI_API_KEY?.trim();
  const interpret = geminiKey
    ? createGeminiInterpreter({ key: geminiKey, model: process.env.GEMINI_MODEL || undefined })
    : createInterpreter({ key: openAIKey, model: process.env.OPENAI_MODEL });
  const port = Number(process.env.PORT || 3000);
  const { CODESPACES, CODESPACE_NAME, GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN } = process.env;
  const forwardedOrigin = CODESPACES === 'true' && CODESPACE_NAME && GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN
    ? `https://${CODESPACE_NAME}-${port}.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN}`
    : undefined;
  const server = createApp(store, interpret, Boolean(geminiKey || openAIKey), forwardedOrigin);
  server.listen(port, forwardedOrigin ? '0.0.0.0' : '127.0.0.1', () => {
    console.log('Billetera IAF en ' + (forwardedOrigin ?? 'http://127.0.0.1:' + port));
  });
}
