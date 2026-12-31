import { useState } from 'preact/hooks';
import type { Api } from '../types';
import { errMsg } from '../ctx';
import { IconFinger } from '../icons';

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
      {api.account.passkeySupported() && (
        <button class="btn" type="button" disabled={busy} onClick={() => go(() => api.account.passkeySignIn())}><IconFinger />Vingerafdruk of Face ID</button>
      )}
      <label class="field"><span>E-mail</span><input class="input" type="email" name="email" autoComplete="username" value={email} onInput={(e) => setEmail(e.currentTarget.value)} required /></label>
      <label class="field"><span>Wachtwoord</span><input class="input" type="password" name="password" autoComplete="current-password" value={pw} onInput={(e) => setPw(e.currentTarget.value)} required minLength={6} /></label>
      {err && <span class="err-text">{err}</span>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <button class={api.account.passkeySupported() ? 'btn ghost' : 'btn'} type="submit" disabled={busy}>Inloggen met wachtwoord</button>
        <button class="btn text" type="button" disabled={busy || !email || pw.length < 6} onClick={() => go(() => api.signUp(email, pw))}>Account maken</button>
      </div>
      <p class="muted small" style={{ lineHeight: 1.45 }}>Wachtwoord kwijt? Gebruik je vingerafdruk of Face ID. Of stel een nieuw wachtwoord in op een toestel waar je nog bent ingelogd, bij Regels → Inloggen.</p>
    </form>
  );
}

export function Offline({ onRetry }: { onRetry: () => Promise<boolean> }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const retry = async () => {
    setErr(''); setBusy(true);
    if (!(await onRetry())) setErr('Nog geen verbinding');
    setBusy(false);
  };
  return (
    <div class="center">
      <Brand sub="Geen verbinding. Je bent niet uitgelogd: zodra er weer internet is, gaat de app vanzelf verder." />
      {err && <span class="err-text" role="status">{err}</span>}
      <button class="btn" disabled={busy} onClick={retry}>{busy ? 'Even kijken…' : 'Opnieuw proberen'}</button>
    </div>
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
        <button class="btn" disabled={busy} onClick={() => go(() => api.createHousehold(name))}>Begin</button>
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
