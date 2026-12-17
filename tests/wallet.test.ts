import assert from 'node:assert/strict';
import { test } from 'node:test';
import { once } from 'node:events';
import { get } from 'node:http';
import { amountInUnits, contacts } from '../server/domain.ts';
import { createStore } from '../server/store.ts';
import { createApp } from '../server/main.ts';
import { createInterpreter } from '../server/ai.ts';
import { startMcp } from '../server/mcp.ts';

test('amounts use integer minor units and reject unsupported input', () => {
  assert.equal(amountInUnits('1500,12'), 150012);
  assert.equal(amountInUnits('0.01'), 1);
  for (const invalid of ['0', '-1', '1e3', '1.234', '1,234.00', '99999999', 100]) {
    assert.throws(() => amountInUnits(invalid));
  }
});

test('confirmation is idempotent and the balance is verified at confirmation', () => {
  const store = createStore(':memory:');
  try {
    const first = store.draft('sofia', 3_000_000);
    const second = store.draft('mateo', 3_000_000);
    const cancelled = store.draft('valentina', 100);
    store.cancel(cancelled);
    assert.throws(() => store.confirm(cancelled), /disponible/);
    assert.equal(store.confirm(first).balance, 2_000_000);
    assert.equal(store.confirm(first).history.length, 1);
    assert.throws(() => store.confirm(second), /Saldo insuficiente/);
    assert.equal(store.balance(), 2_000_000);
  } finally { store.close(); }
});

test('OpenAI adapter uses the Responses API and returns a structured proposal', async () => {
  const expected = { contactId: 'sofia', amount: '1500.00', currency: 'ARS', question: null };
  const interpret = createInterpreter({
    key: 'unit-test', fetcher: async (url, init) => {
      const body = JSON.parse(String(init?.body));
      assert.equal(url, 'https://api.openai.com/v1/responses');
      assert.equal(body.store, false);
      assert.equal(body.text.format.type, 'json_schema');
      return Response.json({ output: [{ content: [{ type: 'output_text', text: JSON.stringify(expected) }] }] });
    },
  });
  assert.deepEqual(await interpret('Transferí 1.500 pesos a Sofía'), expected);
  await assert.rejects(createInterpreter()('Hola'), /OPENAI_API_KEY/);
});

test('OpenAI 429 distinguishes depleted credits, spending limits and temporary throttling', async () => {
  const cases = [
    ['credit_balance_exhausted', 'insufficient_quota', /saldo .*se agotó/],
    ['project_spend_limit_exceeded', 'insufficient_quota', /límite de gasto o de uso/],
    ['insufficient_quota', 'insufficient_quota', /no tiene cuota disponible/],
    ['rate_limit_exceeded', 'rate_limit_error', /límite temporal/],
  ] as const;
  for (const [code, type, message] of cases) {
    const interpret = createInterpreter({
      key: 'unit-test',
      fetcher: async () => Response.json({ error: { code, type } }, { status: 429 }),
    });
    await assert.rejects(interpret('Transferí a Sofía'), { status: 429, message });
  }
});

test('HTTP review, clarification, simulation confirmation and history', async (t) => {
  const store = createStore(':memory:');
  const app = createApp(store, async message => message === 'Transferí 1500 a Sofía'
    ? { contactId: 'sofia', amount: '1500', currency: 'ARS', question: null }
    : { contactId: null, amount: null, currency: null, question: '¿A quién querés transferir?' }, true);
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(async () => {
    await new Promise<void>(resolve => app.close(() => resolve()));
    store.close();
  });
  const address = app.address();
  assert.ok(address && typeof address !== 'string');
  const base = 'http://127.0.0.1:' + address.port + '/api/';
  async function request(path: string, body?: object) {
    const response = await fetch(base + path, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: response.status, ...(await response.json()) };
  }
  const mismatched = await request('drafts', { mode: 'chain', message: 'Transferí 1500 a Sofía' });
  assert.match(mismatched.question, /usa IAF/);
  const ambiguous = await request('drafts', { mode: 'simulation', message: 'Transferí 1500' });
  assert.equal(ambiguous.question, '¿A quién querés transferir?');
  const review = await request('drafts', { mode: 'simulation', message: 'Transferí 1500 a Sofía' });
  assert.equal(review.amount, 150000);
  assert.equal((await request('state')).balance, 5000000);
  const confirmed = await request('simulation/confirm', { id: review.id });
  assert.equal(confirmed.balance, 4850000);
  assert.equal(confirmed.history[0].contact, 'sofia');
  assert.equal((await request('simulation/confirm', { id: review.id })).history.length, 1);
});

test('MCP stdio resolves configured recipients and rejects missing contacts', async (t) => {
  const mcp = startMcp();
  t.after(() => mcp.close());
  assert.deepEqual(await mcp.call('resolve_contact', { contactId: 'sofia' }), contacts[0]);
  await assert.rejects(mcp.call('resolve_contact', { contactId: 'unknown' }), /destinatario/);
});

test('Codespaces accepts its forwarded origin and rejects unrelated hosts and origins', async (t) => {
  const store = createStore(':memory:');
  const origin = 'https://test-space-3000.app.github.dev';
  const app = createApp(store, async () => ({
    contactId: 'sofia', amount: '9000', currency: 'ARS', question: null,
  }), true, origin);
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(async () => {
    await new Promise<void>(resolve => app.close(() => resolve()));
    store.close();
  });
  const address = app.address();
  assert.ok(address && typeof address !== 'string');
  function status(host: string, requestOrigin: string) {
    return new Promise((resolve, reject) => {
      get(`http://127.0.0.1:${address.port}/api/state`, { headers: { Host: host, Origin: requestOrigin } }, response => {
        response.resume();
        resolve(response.statusCode);
      }).on('error', reject);
    });
  }
  assert.equal(await status('test-space-3000.app.github.dev', origin), 200);
  assert.equal(await status('localhost:3000', origin), 200);
  assert.equal(await status('test-space-3000.app.github.dev', 'https://other-3000.app.github.dev'), 403);
  assert.equal(await status('other-3000.app.github.dev', origin), 403);

  function draft(requestOrigin: string, fetchSite: string) {
    return fetch(`http://127.0.0.1:${address.port}/api/drafts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: requestOrigin, 'Sec-Fetch-Site': fetchSite },
      body: JSON.stringify({ mode: 'simulation', message: 'Transferí 9000 a Sofía' }),
    });
  }
  const proxied = await draft('http://localhost:3000', 'same-origin');
  assert.equal(proxied.status, 200);
  assert.equal((await proxied.json()).amount, 900000);
  assert.equal((await draft('https://external.example', 'cross-site')).status, 403);
  assert.equal((await draft('https://other-3000.app.github.dev', 'same-site')).status, 403);
});
