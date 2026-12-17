import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';

type Mode = 'simulation' | 'chain';
type Contact = { id: string; name: string; address: string };
type Draft = {
  id: string; contact: string; amount: number; balance: number; address: string;
  hash?: string; transactionHash?: string; state?: string; latency?: number;
  sponsoredGas?: string; confirmationMs?: number;
};
type Account = { owner: string; account: string; balance: number; history: Draft[] };
type Status = { balance: number; contacts: Contact[]; history: Draft[]; aiEnabled: boolean };
type Provider = { request: (call: { method: string; params?: unknown[] }) => Promise<any> };
const provider = () => (window as Window & { ethereum?: Provider }).ethereum;
const formatNumber = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const format = (amount: number, mode: Mode) => (mode === 'simulation' ? '$ ' : '') + formatNumber.format(amount / 100) + (mode === 'chain' ? ' IAF' : '');
const short = (address: string) => address.slice(0, 8) + '…' + address.slice(-6);

async function api<T = any>(path: string, data?: object): Promise<T> {
  const headers = { 'Content-Type': 'application/json' };
  const result = await fetch('/api/' + path, data ? { method: 'POST', headers, body: JSON.stringify(data) } : undefined);
  const json = await result.json();
  if (!result.ok) throw new Error(json.error);
  return json;
}

function App() {
  const [status, setStatus] = useState<Status>();
  const [account, setAccount] = useState<Account>();
  const [mode, setMode] = useState<Mode>('simulation');
  const [owner, setOwner] = useState('');
  const [contact, setContact] = useState('');
  const [amount, setAmount] = useState('');
  const [message, setMessage] = useState('');
  const [draft, setDraft] = useState<Draft>();
  const [current, setCurrent] = useState<Draft>();
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function refresh(address = owner) {
    if (address) setAccount(await api('chain?owner=' + encodeURIComponent(address)));
    else setStatus(await api('state'));
  }

  useEffect(() => { void refresh('').catch(error => setError(error.message)); }, []);
  useEffect(() => {
    if (current?.state !== 'pending') return;
    const timeout = setTimeout(() => {
      void api<Draft>('chain/status?id=' + encodeURIComponent(current.id))
        .then(async result => {
          setCurrent(result);
          if (result.state !== 'pending') {
            setNotice(result.state === 'confirmed' ? 'Transferencia confirmada en Anvil.' : 'La operación se revirtió en la red.');
            await refresh();
          }
        })
        .catch(error => setError(error.message + ' Podés volver a consultar el recibo.'));
    }, 2000);
    return () => clearTimeout(timeout);
  }, [current, owner]);

  const balance = mode === 'simulation' ? status?.balance : account?.balance;
  const history = mode === 'simulation' ? status?.history : account?.history;
  const contactName = (id: string) => status?.contacts.find(contact => contact.id === id)?.name ?? id;

  async function run(action: () => Promise<void>) {
    setBusy(true); setError(''); setNotice('');
    try { await action(); } catch (error) { setError(error instanceof Error ? error.message : 'Ocurrió un error.'); }
    finally { setBusy(false); }
  }

  async function connect() {
    const wallet = provider();
    if (!wallet) throw new Error('Instalá una billetera de navegador compatible con Ethereum.');
    const [address] = await wallet.request({ method: 'eth_requestAccounts' });
    if (!address) throw new Error('No se seleccionó una cuenta.');
    if (await wallet.request({ method: 'eth_chainId' }) !== '0x7a69') {
      try { await wallet.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x7a69' }] }); }
      catch (error) {
        if ((error as { code?: number }).code !== 4902) throw error;
        await wallet.request({ method: 'wallet_addEthereumChain', params: [{
          chainId: '0x7a69', chainName: 'IAF · Anvil', rpcUrls: ['http://127.0.0.1:8545'],
          nativeCurrency: { name: 'Test Ether', symbol: 'ETH', decimals: 18 },
        }] });
      }
    }
    await refresh(address);
    setOwner(address);
  }

  async function preview(source: { message: string } | { contactId: string; amount: string }) {
    const result = await api('drafts', { ...source, mode, owner });
    if (result.question) { setNotice(result.question); return; }
    setDraft(result);
  }

  async function confirm() {
    if (!draft) return;
    if (mode === 'simulation') {
      const result = await api('simulation/confirm', { id: draft.id });
      setStatus(current => current && { ...current, ...result });
      setDraft(undefined);
      setNotice('Transferencia simulada registrada.');
      return;
    }
    const wallet = provider();
    if (!wallet || await wallet.request({ method: 'eth_chainId' }) !== '0x7a69') {
      throw new Error('Seleccioná la red local Anvil en tu billetera.');
    }
    const signature = await wallet.request({ method: 'personal_sign', params: [draft.hash, owner] });
    const result = await api<Draft>('chain/confirm', { id: draft.id, signature });
    setCurrent(result);
    setDraft(undefined);
    if (result.state === 'confirmed') {
      setNotice('Transferencia confirmada en Anvil.');
      await refresh();
    }
  }

  return <main className="layout">
    <header className="top">
      <div className="brand"><span className="brand-mark" aria-hidden="true">I</span>Billetera IAF</div>
      <nav aria-label="Entorno" className="tabs">
        <button aria-pressed={mode === 'simulation'} disabled={busy || !!draft || current?.state === 'pending'} onClick={() => { setMode('simulation'); setError(''); setNotice(''); }}>Simulación</button>
        <button aria-pressed={mode === 'chain'} disabled={busy || !!draft} onClick={() => { setMode('chain'); setError(''); setNotice(''); }}>Red local</button>
      </nav>
    </header>

    <section className="overview">
      <div>
        <p className="eyebrow">{mode === 'simulation' ? 'Cuenta de prueba' : 'Anvil · red 31337'}</p>
        <h1>Tu billetera</h1>
        <p className="context">{mode === 'simulation' ? 'Probá una transferencia con saldo ficticio.' : 'Firmá una transferencia con tokens de prueba y gas patrocinado.'}</p>
      </div>
      <aside className="balance" aria-label="Saldo disponible">
        <span>Saldo disponible</span>
        <strong>{balance === undefined ? '—' : format(balance, mode)}</strong>
        {mode === 'chain' && (account
          ? <span title={account.account}>Cuenta inteligente · {short(account.account)}</span>
          : <button disabled={busy} onClick={() => run(connect)}>Conectar billetera</button>)}
      </aside>
    </section>

    <div className="status" aria-live="polite">
      {error && <p role="alert">{error}</p>}
      {notice && <p>{notice}</p>}
    </div>

    <div className="dashboard">
      <section className="panel">
        <p className="eyebrow">TRANSFERENCIAS</p>
        <h2>{draft ? 'Revisá la operación' : 'Nueva transferencia'}</h2>
        {draft ? <>
          <dl className="review">
            <div><dt>Destinatario</dt><dd>{contactName(draft.contact)}</dd></div>
            {mode === 'chain' && <div><dt>Dirección</dt><dd className="mono">{draft.address}</dd></div>}
            <div><dt>Importe</dt><dd>{format(draft.amount, mode)}</dd></div>
            <div><dt>Saldo luego de confirmar</dt><dd>{format(draft.balance - draft.amount, mode)}</dd></div>
            <div><dt>Entorno</dt><dd>{mode === 'chain' ? 'Anvil · gas patrocinado' : 'Simulación'}</dd></div>
            {draft.latency !== undefined && <div><dt>Respuesta del asistente</dt><dd>{draft.latency} ms</dd></div>}
          </dl>
          <div className="actions">
            <button disabled={busy} className="primary" onClick={() => run(confirm)}>{mode === 'chain' ? 'Firmar y enviar' : 'Confirmar'}</button>
            <button disabled={busy} onClick={() => run(async () => { await api('drafts/cancel', { id: draft.id }); setDraft(undefined); })}>Cancelar</button>
          </div>
        </> : <>
          <form onSubmit={event => { event.preventDefault(); void run(() => preview({ message })); }}>
            <label htmlFor="message">Pedile una transferencia a la IA</label>
            <textarea id="message" value={message} maxLength={500} rows={2} onChange={event => setMessage(event.target.value)} placeholder={mode === 'chain' ? 'Transferí 10 IAF a Sofía' : 'Transferí 1.500 pesos a Sofía'} />
            <button className="primary" disabled={!status?.aiEnabled || busy || !message.trim() || (mode === 'chain' && (!owner || current?.state === 'pending'))}>Preparar con IA</button>
            {status && !status.aiEnabled && <p className="hint">Configurá GEMINI_API_KEY u OPENAI_API_KEY para habilitar el asistente.</p>}
          </form>
          <form className="manual" onSubmit={event => { event.preventDefault(); void run(() => preview({ contactId: contact, amount })); }}>
            <div><label htmlFor="contact">Destinatario</label><select id="contact" value={contact} required onChange={event => setContact(event.target.value)}>
              <option value="">Seleccioná un contacto</option>
              {status?.contacts.map(contact => <option key={contact.id} value={contact.id}>{contact.name}</option>)}
            </select></div>
            <div><label htmlFor="amount">Importe ({mode === 'chain' ? 'IAF' : 'ARS'})</label><input id="amount" value={amount} onChange={event => setAmount(event.target.value)} inputMode="decimal" placeholder="0,00" required /></div>
            <button disabled={busy || (mode === 'chain' && (!owner || current?.state === 'pending'))}>Revisar transferencia</button>
          </form>
        </>}
      </section>
      <section className="panel">
        <p className="eyebrow">ACTIVIDAD</p>
        <h2>Movimientos</h2>
        {mode === 'chain' && current && <aside className="receipt">
          <strong>{current.state === 'pending' ? 'Esperando confirmación' : current.state === 'confirmed' ? 'Confirmada en Anvil' : 'Operación revertida'}</strong>
          <dl><dt>UserOperation</dt><dd className="mono">{current.hash}</dd>
          {current.transactionHash && <><dt>Transacción</dt><dd className="mono">{current.transactionHash}</dd></>}
          {current.sponsoredGas && <><dt>Gas pagado por el paymaster</dt><dd className="mono">{current.sponsoredGas} wei</dd></>}
          {current.confirmationMs !== undefined && <><dt>Confirmación observada</dt><dd>{current.confirmationMs} ms</dd></>}</dl>
          {current.state === 'pending' && <button onClick={() => run(async () => setCurrent(await api('chain/status?id=' + encodeURIComponent(current.id))))}>Consultar recibo</button>}
        </aside>}
        {history?.length ? <ul className="history">{history.map(item => <li key={item.id}>
          <span className="avatar" aria-hidden="true">{contactName(item.contact).slice(0, 1)}</span>
          <div><strong>{contactName(item.contact)}</strong><small>{mode === 'simulation' ? 'Simulada' : item.state === 'confirmed' ? 'Confirmada' : item.state === 'pending' ? 'Pendiente' : 'Revertida'}</small></div>
          <span className="outflow">−{format(item.amount, mode)}</span>
        </li>)}</ul> : <p className="empty">Las transferencias aparecerán acá después de confirmarlas.</p>}
      </section>
    </div>
  </main>;
}

createRoot(document.getElementById('root')!).render(<App />);
