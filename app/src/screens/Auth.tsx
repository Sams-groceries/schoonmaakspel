import { useState } from 'preact/hooks';
import type { Api } from '../types';
import { errMsg } from '../ctx';
import { DEFAULT_LOCK_AT } from '../config';

function Brand({ sub }: { sub: string }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', gap: 4, height: 8, width: 72 }}>
        <div style={{ flex: 1, background: '#2F5DA8', borderRadius: '4px 0 0 4px' }} />
        <div style={{ flex: 1, background: '#B4501C', borderRadius: '0 4px 4px 0' }} />
      </div>
      <h1 class="num" style={{ fontSize: 34, letterSpacing: '-0.01em' }}>Schoonmaakspel</h1>
      <p class="muted" style={{ fontSize: 16, lineHeight: 1.4 }}>{sub}</p>
    </div>
  );
}

export function Auth({ api }: { api: Api }) {
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const go = async (f: () => Promise<void>) => {
    setErr(''); setBusy(true);
    try { await f(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <form class="center" onSubmit={(e) => { e.preventDefault(); go(() => api.signIn(email, pw)); }}>
      <Brand sub="Wie houdt het huis deze maand het schoonst?" />
      <label class="field"><span>E-mail</span><input class="input" type="email" autoComplete="email" value={email} onInput={(e) => setEmail(e.currentTarget.value)} required /></label>
      <label class="field"><span>Wachtwoord</span><input class="input" type="password" autoComplete="current-password" value={pw} onInput={(e) => setPw(e.currentTarget.value)} required minLength={6} /></label>
      {err && <span class="err-text">{err}</span>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <button class="btn" type="submit" disabled={busy}>Inloggen</button>
        <button class="btn ghost" type="button" disabled={busy || !email || pw.length < 6} onClick={() => go(() => api.signUp(email, pw))}>Account maken</button>
      </div>
    </form>
  );
}

export function Setup({ api, onDone }: { api: Api; onDone: () => void }) {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const go = async (f: () => Promise<void>) => {
    if (!name.trim()) return setErr('Vul eerst je naam in');
    setErr(''); setBusy(true);
    try { await f(); onDone(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <div class="center">
      <Brand sub="Nog één stap. Hoe heet je, en begin je een nieuw huishouden of doe je mee?" />
      <label class="field"><span>Je naam</span><input class="input" value={name} onInput={(e) => setName(e.currentTarget.value)} maxLength={30} autoComplete="given-name" /></label>
      <div class="card pad" style={{ margin: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <span style={{ fontWeight: 700 }}>Nieuw huishouden</span>
        <span class="muted small">Je krijgt een code om de ander uit te nodigen. De standaardtaken staan er al in.</span>
        <button class="btn" disabled={busy} onClick={() => go(() => api.createHousehold(name, DEFAULT_LOCK_AT))}>Begin</button>
      </div>
      <div class="card pad" style={{ margin: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <span style={{ fontWeight: 700 }}>Ik heb een code</span>
        <input class="input" value={code} onInput={(e) => setCode(e.currentTarget.value.toUpperCase())} placeholder="ABC123" maxLength={6} autoCapitalize="characters" style={{ letterSpacing: '0.1em', fontWeight: 700 }} aria-label="Code" />
        <button class="btn ghost" disabled={busy || code.length < 6} onClick={() => go(() => api.joinHousehold(code, name))}>Meedoen</button>
      </div>
      {err && <span class="err-text">{err}</span>}
    </div>
  );
}

export function NotConfigured() {
  return (
    <div class="center">
      <Brand sub="Deze app is nog niet gekoppeld aan een database." />
      <a class="btn" href="?demo" style={{ textDecoration: 'none' }}>Bekijk de demo</a>
    </div>
  );
}
