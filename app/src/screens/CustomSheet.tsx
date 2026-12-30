import { useState } from 'preact/hooks';
import { type Ctx, errMsg, otherOf, undoCompletion } from '../ctx';
import { IconCheck } from '../icons';
import { Sheet } from './TaskSheet';

// Losse klus: iets dat niet in de lijst staat, met punten die jullie zelf afspreken.
export function CustomSheet({ ctx, onClose }: { ctx: Ctx; onClose: () => void }) {
  const [name, setName] = useState('');
  const [raw, setRaw] = useState('');
  const [together, setTogether] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const other = otherOf(ctx.snap, ctx.me);
  const pts = parseInt(raw, 10) || 0;
  const total = together ? Math.ceil(pts / 2) : pts;

  async function done(e: Event) {
    e.preventDefault();
    if (!name.trim()) return setErr('Vul in wat je hebt gedaan');
    if (pts < 1) return setErr('Vul in hoeveel punten het waard is');
    setBusy(true); setErr('');
    try {
      const c = await ctx.api.completeCustom(name, pts, together);
      navigator.vibrate?.(25);
      onClose();
      ctx.toast({ points: c.points, text: c.task_name + (together ? ' · samen' : ''), action: { label: 'Ongedaan maken', run: () => undoCompletion(ctx, c) } });
      await ctx.reload();
    } catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  }

  return (
    <Sheet onClose={onClose} label="Losse klus">
      <form onSubmit={done} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <h1 style={{ fontSize: 26, fontWeight: 700 }}>Losse klus</h1>
          <span class="muted" style={{ fontSize: 15, lineHeight: 1.4 }}>Voor iets dat niet in de lijst staat. Spreek samen af wat het waard is.</span>
        </div>
        <label class="field"><span>Wat heb je gedaan?</span>
          <input class="input" value={name} onInput={(e) => { setName(e.currentTarget.value); setErr(''); }} maxLength={80} placeholder="Kattenkots opgeruimd" autoComplete="off" />
        </label>
        <label class="field"><span>Punten</span>
          <input class="input num" style={{ fontSize: 40, minHeight: 68, width: 140 }} inputMode="numeric" value={raw} maxLength={6} placeholder="5" autoComplete="off"
            onInput={(e) => { const v = e.currentTarget.value.replace(/\D/g, ''); e.currentTarget.value = v; setRaw(v); setErr(''); }} />
        </label>
        {other && (
          <div class="seg" role="group" aria-label="Wie deed het">
            <button type="button" class={!together ? 'on' : ''} aria-pressed={!together} onClick={() => setTogether(false)}>Alleen</button>
            <button type="button" class={together ? 'on' : ''} aria-pressed={together} onClick={() => setTogether(true)}>Samen met {other.display_name}</button>
          </div>
        )}
        {err && <span class="err-text" role="alert">{err}</span>}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <button class="btn" disabled={busy} type="submit"><IconCheck />{busy ? 'Even…' : pts > 0 ? `Gedaan · +${total}${together ? ' elk' : ''}` : 'Gedaan'}</button>
          <button class="btn text" type="button" onClick={onClose}>Sluiten</button>
        </div>
      </form>
    </Sheet>
  );
}
