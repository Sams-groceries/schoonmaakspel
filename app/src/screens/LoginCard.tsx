import { useEffect, useState } from 'preact/hooks';
import type { Passkey } from '../types';
import { type Ctx, errMsg } from '../ctx';
import { IconFinger } from '../icons';
import { Sheet } from './TaskSheet';

const day = (iso: string) => new Date(iso).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' });

function PasswordSheet({ ctx, onClose }: { ctx: Ctx; onClose: () => void }) {
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { ctx.api.account.email().then(setEmail).catch(() => {}); }, []);

  async function save(e: Event) {
    e.preventDefault();
    setErr('');
    if (pw.length < 8) return setErr('Kies minstens 8 tekens');
    setBusy(true);
    try {
      await ctx.api.account.setPassword(pw);
      ctx.toast({ text: 'Nieuw wachtwoord opgeslagen' });
      onClose();
    } catch (e2) { setErr(errMsg(e2)); } finally { setBusy(false); }
  }

  return (
    <Sheet onClose={onClose} label="Wachtwoord wijzigen">
      <form onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        <h1 style={{ fontSize: 24, fontWeight: 700 }}>Wachtwoord wijzigen</h1>
        <label class="field"><span>Voor</span><input class="input" type="email" name="email" autoComplete="username" value={email} readOnly tabIndex={-1} style={{ color: 'var(--muted)' }} /></label>
        <label class="field"><span>Nieuw wachtwoord</span><input class="input" type={show ? 'text' : 'password'} name="password" autoComplete="new-password" autoCapitalize="none" value={pw} onInput={(e) => setPw(e.currentTarget.value)} /></label>
        <label class="check"><input type="checkbox" checked={show} onChange={(e) => setShow(e.currentTarget.checked)} />Toon wachtwoord</label>
        {err && <span class="err-text">{err}</span>}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <button class="btn" type="submit" disabled={busy}>Opslaan</button>
          <span class="muted small" style={{ textAlign: 'center' }}>Je oude wachtwoord heb je niet nodig. Op je andere toestellen moet je daarna misschien opnieuw inloggen.</span>
          <button class="btn text" type="button" onClick={onClose}>Annuleren</button>
        </div>
      </form>
    </Sheet>
  );
}

export function LoginCard({ ctx }: { ctx: Ctx }) {
  const { api } = ctx;
  const acc = api.account;
  const [keys, setKeys] = useState<Passkey[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState('');
  const [pw, setPw] = useState(false);
  const refresh = () => acc.passkeys().then(setKeys).catch(() => setKeys(null));
  useEffect(() => { if (!api.demo) refresh(); }, []);

  const act = async (f: () => Promise<void>, ok: string) => {
    setBusy(true);
    try { await f(); ctx.toast({ text: ok }); } catch (e) { ctx.toast({ text: errMsg(e), error: true }); }
    setSure(''); await refresh(); setBusy(false);
  };

  const text = api.demo ? 'In de echte app zet je hier inloggen met je vingerafdruk of Face ID aan.'
    : !acc.passkeySupported() ? 'Deze browser kan niet inloggen met een vingerafdruk of Face ID.'
      : keys?.length ? 'Aan. Vraagt de app ooit om in te loggen, dan kan het met je vingerafdruk of Face ID.'
        : 'Vraagt de app ooit om in te loggen, dan heb je hiermee geen wachtwoord nodig.';

  return (
    <section class="section">
      <span class="label">Inloggen</span>
      <div class="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <span style={{ fontSize: 15, lineHeight: 1.4 }}>{text}</span>
        {keys?.map((k) => (
          <div key={k.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <span style={{ fontSize: 15, minWidth: 0 }}><b>{k.name}</b><br /><span class="muted small">sinds {day(k.created_at)}</span></span>
            <button class="btn text" style={{ width: 'auto', flexShrink: 0, padding: '0 4px', color: sure === k.id ? 'var(--danger)' : undefined }} disabled={busy}
              onClick={() => sure === k.id ? act(() => acc.passkeyRemove(k.id), 'Verwijderd') : setSure(k.id)}>{sure === k.id ? 'Zeker weten?' : 'Verwijderen'}</button>
          </div>
        ))}
        {acc.passkeySupported() && (
          <button class={keys?.length ? 'btn ghost' : 'btn'} disabled={busy} onClick={() => act(acc.passkeyAdd, 'Aangezet')}>
            <IconFinger />{keys?.length ? 'Nog een toestel toevoegen' : 'Vingerafdruk of Face ID aanzetten'}
          </button>
        )}
        {!api.demo && <button class="btn ghost" onClick={() => setPw(true)}>Wachtwoord wijzigen</button>}
        {!api.demo && <button class="btn text" onClick={() => api.signOut()}>Uitloggen op dit toestel</button>}
      </div>
      {pw && <PasswordSheet ctx={ctx} onClose={() => setPw(false)} />}
    </section>
  );
}
