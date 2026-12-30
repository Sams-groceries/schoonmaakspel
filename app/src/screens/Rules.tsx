import { useEffect, useState } from 'preact/hooks';
import type { BoardTask, Change, Kind } from '../types';
import { type Ctx, errMsg, memberOf, nameOf, otherOf } from '../ctx';
import { clock, nlNum } from '../format';
import { IconBell } from '../icons';
import { Sheet } from './TaskSheet';
import { WidgetCard } from './WidgetCard';

const kindLabel = (t: BoardTask) => t.kind === 'interval' ? `${t.never_lock ? 'nooit op slot · ' : ''}piek ${t.peak_days} d` : t.kind === 'per_unit' ? `per ${t.unit_label ?? 'keer'}` : t.requires_task_id ? 'na draaien' : 'los';

// "20 → 25 punten": wat er veranderde, met de oude waarde als we die weten.
function changeLines(c: Change): string[] {
  const d = c.payload as Record<string, any>, old = c.previous as Record<string, any>;
  const ft = (k: string, f: (v: any) => string = String) => `${old[k] !== undefined && old[k] !== null ? `${f(old[k])} → ` : ''}${f(d[k])}`;
  if (c.kind === 'add_task') return [`Nieuw · ${d.base_points} punten${d.peak_days ? `, piek na ${d.peak_days} dagen` : ''}`];
  if (c.kind === 'remove_task') return ['Verwijderd'];
  const l: string[] = [];
  if ('name' in d) l.push(`Naam: ${ft('name')}`);
  if ('base_points' in d) l.push(`${ft('base_points')} punten`);
  if ('peak_days' in d) l.push(`Piek na ${ft('peak_days')} dagen`);
  if ('never_lock' in d) l.push(d.never_lock ? 'Gaat nooit meer op slot' : 'Gaat weer op slot');
  if ('room' in d) l.push(`Ruimte: ${ft('room', (v) => v || 'geen')}`);
  if ('unit_label' in d) l.push(`Per ${ft('unit_label')}`);
  if ('done_definition' in d) l.push('“Klaar als” aangepast');
  if ('lock_fraction' in d) l.push(`Op slot: eerste ${ft('lock_fraction', (v) => `${Math.round(v * 100)}%`)}`);
  if ('cap' in d) l.push(`Op de piek: ${ft('cap', (v) => `×${nlNum(Number(v))}`)}`);
  return l.length ? l : ['Aangepast'];
}

function Logbook({ ctx }: { ctx: Ctx }) {
  const { snap } = ctx;
  const [n, setN] = useState(8);
  return (
    <section class="section">
      <span class="label">Logboek</span>
      <div class="card">
        {snap.changes.length === 0 && <div class="pad muted" style={{ fontSize: 15 }}>Nog niets aangepast. Elke wijziging komt hier te staan, met wie het deed.</div>}
        {snap.changes.slice(0, n).map((c) => (
          <div key={c.id} class="row" style={{ padding: '11px 16px', gap: 12, alignItems: 'flex-start' }}>
            <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 4, marginTop: 6, flexShrink: 0, background: memberOf(snap, c.proposed_by)?.color ?? 'var(--faint)' }} />
            <div class="main">
              <span style={{ fontSize: 15, fontWeight: 600 }}>{c.kind === 'update_rules' ? 'Spelregels' : c.label ?? 'Taak'}</span>
              {changeLines(c).map((l) => <span key={l} style={{ fontSize: 15 }}>{l}</span>)}
              <span class="meta">{nameOf(snap, c.proposed_by)} · {clock(c.created_at)}</span>
            </div>
          </div>
        ))}
        {snap.changes.length > n && <button class="btn text" onClick={() => setN(n + 20)}>Toon oudere wijzigingen</button>}
      </div>
    </section>
  );
}

function TaskEditor({ ctx, task, onClose }: { ctx: Ctx; task: BoardTask | null; onClose: () => void }) {
  const other = otherOf(ctx.snap, ctx.me)?.display_name;
  const [name, setName] = useState(task?.name ?? '');
  const [room, setRoom] = useState(task?.room ?? '');
  const [kind, setKind] = useState<Kind>(task?.kind ?? 'interval');
  const [pts, setPts] = useState(task?.base_points ?? 5);
  const [peak, setPeak] = useState(String(task?.peak_days ?? 14));
  const [unit, setUnit] = useState(task?.unit_label ?? 'keer');
  const [never, setNever] = useState(task?.never_lock ?? false);
  const [dod, setDod] = useState((task?.done_definition ?? []).join('\n'));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [sure, setSure] = useState(false);

  async function save() {
    setErr('');
    const peakN = parseInt(peak, 10);
    if (!name.trim()) return setErr('Geef de taak een naam');
    if (kind === 'interval' && !(peakN >= 1 && peakN <= 730)) return setErr('Piek na 1 tot 730 dagen');
    const lines = dod.split('\n').map((s) => s.trim()).filter(Boolean);
    const next: Record<string, unknown> = { name: name.trim(), room: room.trim(), base_points: pts, done_definition: lines };
    if (kind === 'interval') { next.peak_days = peakN; next.never_lock = never; }
    if (kind === 'per_unit') next.unit_label = unit.trim() || 'keer';
    let payload: Record<string, unknown> = next;
    if (task) {
      payload = {};
      const cur: Record<string, unknown> = { name: task.name, room: task.room, base_points: task.base_points, done_definition: task.done_definition, peak_days: task.peak_days, never_lock: task.never_lock, unit_label: task.unit_label };
      for (const [k, v] of Object.entries(next)) if (JSON.stringify(cur[k]) !== JSON.stringify(v)) payload[k] = v;
      if (!Object.keys(payload).length) return onClose();
    } else payload.kind = kind;
    setBusy(true);
    try {
      await ctx.api.change(task ? 'update_task' : 'add_task', task?.id ?? null, payload);
      ctx.toast({ text: 'Opgeslagen' });
      await ctx.reload(); onClose();
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  }

  async function remove() {
    if (!task) return;
    if (!sure) { setSure(true); return; }
    setBusy(true);
    try {
      await ctx.api.change('remove_task', task.id, {});
      ctx.toast({ text: `${task.name} verwijderd` });
      await ctx.reload(); onClose();
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  }

  return (
    <Sheet onClose={onClose} label={task ? 'Taak aanpassen' : 'Taak toevoegen'}>
      <h1 style={{ fontSize: 24, fontWeight: 700 }}>{task ? 'Taak aanpassen' : 'Taak toevoegen'}</h1>
      <label class="field"><span>Naam</span><input class="input" value={name} onInput={(e) => setName(e.currentTarget.value)} maxLength={60} /></label>
      <label class="field"><span>Ruimte</span><input class="input" value={room} onInput={(e) => setRoom(e.currentTarget.value)} maxLength={30} /></label>
      {!task && (
        <div class="field"><span>Soort</span>
          <div class="seg">
            {([['interval', 'Terugkerend'], ['event', 'Los'], ['per_unit', 'Per stuk']] as [Kind, string][]).map(([k, l]) =>
              <button type="button" key={k} class={kind === k ? 'on' : ''} onClick={() => setKind(k)}>{l}</button>)}
          </div>
        </div>
      )}
      <div class="field"><span>{kind === 'interval' ? 'Basispunten (halverwege de piek)' : kind === 'per_unit' ? 'Punten per stuk' : 'Punten'}</span>
        <div class="stepper">
          <button type="button" aria-label="Minder" onClick={() => setPts((p) => Math.max(0, p - 1))}>−</button>
          <span class="num">{pts}</span>
          <button type="button" aria-label="Meer" onClick={() => setPts((p) => Math.min(500, p + 1))}>+</button>
          {kind === 'interval' && <span class="muted">piek {Math.round(pts * ctx.snap.household.cap)}</span>}
        </div>
      </div>
      {kind === 'interval' && (
        <label class="field"><span>Piek na … dagen</span><input class="input" inputMode="numeric" value={peak} onInput={(e) => setPeak(e.currentTarget.value.replace(/\D/g, ''))} /></label>
      )}
      {kind === 'interval' && (
        <label class="check" style={{ alignItems: 'flex-start' }}>
          <input type="checkbox" checked={never} onChange={(e) => setNever(e.currentTarget.checked)} />
          <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span style={{ fontWeight: 600 }}>Nooit op slot</span>
            <span class="muted small">Kan altijd, ook als hij net gedaan is. Levert minstens {pts} {pts === 1 ? 'punt' : 'punten'} op.</span>
          </span>
        </label>
      )}
      {kind === 'per_unit' && (
        <label class="field"><span>Eenheid</span><input class="input" value={unit} onInput={(e) => setUnit(e.currentTarget.value)} placeholder="mand" /></label>
      )}
      <label class="field"><span>Klaar als… (één per regel)</span><textarea class="input" value={dod} onInput={(e) => setDod(e.currentTarget.value)} /></label>
      {err && <span class="err-text">{err}</span>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <button class="btn" disabled={busy} onClick={save}>Opslaan</button>
        {other && <span class="muted small" style={{ textAlign: 'center' }}>Geldt meteen. {other} krijgt een melding.</span>}
        {task && <button class="btn danger" disabled={busy} onClick={remove}>{sure ? 'Tik nog eens om te verwijderen' : 'Taak verwijderen'}</button>}
        <button class="btn text" onClick={onClose}>Annuleren</button>
      </div>
    </Sheet>
  );
}

function RulesEditor({ ctx, onClose }: { ctx: Ctx; onClose: () => void }) {
  const h = ctx.snap.household;
  const other = otherOf(ctx.snap, ctx.me)?.display_name;
  const [lf, setLf] = useState(Number(h.lock_fraction));
  const [cap, setCap] = useState(Number(h.cap));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function save() {
    const payload: Record<string, unknown> = {};
    if (lf !== Number(h.lock_fraction)) payload.lock_fraction = lf;
    if (cap !== Number(h.cap)) payload.cap = cap;
    if (!Object.keys(payload).length) return onClose();
    setBusy(true);
    try {
      await ctx.api.change('update_rules', null, payload);
      ctx.toast({ text: 'Opgeslagen' });
      await ctx.reload(); onClose();
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  }
  return (
    <Sheet onClose={onClose} label="Spelregels">
      <h1 style={{ fontSize: 24, fontWeight: 700 }}>Spelregels</h1>
      <div class="field"><span>Op slot tijdens het eerste deel tot de piek</span>
        <div class="seg">{[0, 0.1, 0.25, 0.33, 0.5].map((v) => <button type="button" key={v} class={lf === v ? 'on' : ''} onClick={() => setLf(v)}>{Math.round(v * 100)}%</button>)}</div>
      </div>
      <div class="field"><span>Punten op de piek</span>
        <div class="seg">{[1.5, 2, 2.5, 3].map((v) => <button type="button" key={v} class={cap === v ? 'on' : ''} onClick={() => setCap(v)}>×{nlNum(v)}</button>)}</div>
      </div>
      {err && <span class="err-text">{err}</span>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <button class="btn" disabled={busy} onClick={save}>Opslaan</button>
        {other && <span class="muted small" style={{ textAlign: 'center' }}>Geldt meteen. {other} krijgt een melding.</span>}
        <button class="btn text" onClick={onClose}>Annuleren</button>
      </div>
    </Sheet>
  );
}

function PushCard({ ctx }: { ctx: Ctx }) {
  const [state, setState] = useState<string>('…');
  const [busy, setBusy] = useState(false);
  const refresh = () => ctx.api.push.state().then(setState).catch(() => setState('unsupported'));
  useEffect(() => { refresh(); }, []);
  const text: Record<string, string> = {
    'on': 'Aan. Je krijgt een melding als de ander iets afvinkt of aanpast.',
    'off': 'Krijg een melding als de ander iets afvinkt of aanpast.',
    'denied': 'Meldingen zijn geblokkeerd. Zet ze aan in de instellingen van je telefoon.',
    'needs-install': 'Op iPhone werken meldingen alleen als de app op je beginscherm staat: Safari → Deel → Zet op beginscherm. Open hem daarna vanaf je beginscherm.',
    'unsupported': ctx.api.demo ? 'In de demo staan meldingen uit.' : 'Deze browser kan geen meldingen ontvangen.',
    '…': '',
  };
  return (
    <section class="section">
      <span class="label">Meldingen</span>
      <div class="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <span style={{ fontSize: 15, lineHeight: 1.4 }}>{text[state]}</span>
        {state === 'off' && (
          <button class="btn" disabled={busy} onClick={async () => {
            setBusy(true);
            try { await ctx.api.push.enable(); ctx.toast({ text: 'Meldingen staan aan' }); } catch (e) { ctx.toast({ text: errMsg(e), error: true }); }
            await refresh(); setBusy(false);
          }}><IconBell />Meldingen aanzetten</button>
        )}
      </div>
    </section>
  );
}

export function Rules({ ctx }: { ctx: Ctx }) {
  const { snap, me, api } = ctx;
  const h = snap.household;
  const [edit, setEdit] = useState<BoardTask | 'new' | null>(null);
  const [rules, setRules] = useState(false);
  const tasks = [...snap.board].sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
  const other = otherOf(snap, me);

  return (
    <div>
      <header style={{ padding: '22px 20px 6px', display: 'flex', flexDirection: 'column', gap: 6 }}>
        <h1 style={{ fontSize: 26, fontWeight: 700 }}>Regels</h1>
        <span class="muted" style={{ fontSize: 15, lineHeight: 1.4 }}>Jullie kunnen allebei altijd alles aanpassen. Het geldt meteen, de ander krijgt een melding en het komt in het logboek.</span>
      </header>

      <section class="section">
        <span class="label">Spelregels</span>
        <button class="card" style={{ width: 'calc(100% - 24px)', padding: 0, textAlign: 'left', display: 'block' }} onClick={() => setRules(true)}>
          <div class="row" style={{ justifyContent: 'space-between' }}><span style={{ fontSize: 15 }}>Op slot</span><span style={{ fontSize: 15, fontWeight: 700 }}>eerste {Math.round(h.lock_fraction * 100)}% tot de piek</span></div>
          <div class="row" style={{ justifyContent: 'space-between' }}><span style={{ fontSize: 15 }}>Op de piek</span><span style={{ fontSize: 15, fontWeight: 700 }}>×{nlNum(Number(h.cap))} de punten</span></div>
        </button>
      </section>

      <section class="section">
        <span class="label">Taken · {tasks.length}</span>
        <div class="card">
          {tasks.map((t) => (
            <button key={t.id} class="row" style={{ padding: '11px 16px', gap: 12 }} onClick={() => setEdit(t)}>
              <span style={{ flex: 1, fontSize: 15 }}>{t.name}</span>
              <span class="muted small">{kindLabel(t)}</span>
              <span class="num" style={{ minWidth: 40, textAlign: 'right', fontSize: 20 }}>{t.base_points}</span>
            </button>
          ))}
        </div>
        <div style={{ margin: '12px 12px 0' }}><button class="btn dashed" onClick={() => setEdit('new')}>Taak toevoegen</button></div>
      </section>

      <Logbook ctx={ctx} />
      <PushCard ctx={ctx} />
      <WidgetCard ctx={ctx} />

      <section class="section" style={{ paddingBottom: 12 }}>
        <span class="label">Huishouden</span>
        <div class="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <span style={{ fontSize: 15 }}>
            {snap.members.map((m, i) => <span key={m.user_id}>{i > 0 && ' vs '}<b style={{ color: m.color }}>{m.display_name}</b>{m.user_id === me && ' (jij)'}</span>)}
          </span>
          {snap.members.length < 2 && <span style={{ fontSize: 15 }}>Code voor de ander: <b class="num" style={{ fontSize: 22, letterSpacing: '0.08em' }}>{h.join_code}</b></span>}
          {api.demo && api.switchUser && <button class="btn ghost" onClick={() => { api.switchUser!(); }}>Demo: speel als {other?.display_name}</button>}
          {!api.demo && <button class="btn text" onClick={() => api.signOut()}>Uitloggen</button>}
        </div>
      </section>

      {edit && <TaskEditor ctx={ctx} task={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
      {rules && <RulesEditor ctx={ctx} onClose={() => setRules(false)} />}
    </div>
  );
}
