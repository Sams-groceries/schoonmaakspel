import { useEffect, useState } from 'preact/hooks';
import type { BoardTask, Kind, Proposal } from '../types';
import { type Ctx, errMsg, isLocked, nameOf, otherOf } from '../ctx';
import { nlNum, shortDate } from '../format';
import { IconArrow, IconBell, IconLock } from '../icons';
import { Sheet } from './TaskSheet';
import { WidgetCard } from './WidgetCard';

const kindLabel = (t: BoardTask) => t.kind === 'interval' ? `piek ${t.peak_days} d` : t.kind === 'per_unit' ? `per ${t.unit_label ?? 'keer'}` : t.requires_task_id ? 'na draaien' : 'los';

function Change({ ctx, p }: { ctx: Ctx; p: Proposal }) {
  const t = ctx.snap.board.find((x) => x.id === p.task_id);
  const d = p.payload as Record<string, any>;
  const parts: preact.ComponentChildren[] = [];
  const pair = (label: string, from: unknown, to: unknown) => (
    <div key={label} style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
      {from !== undefined && from !== null && <span class="num" style={{ fontSize: 30, color: 'var(--muted-2)', textDecoration: 'line-through' }}>{String(from)}</span>}
      {from !== undefined && from !== null && <IconArrow />}
      <span class="num" style={{ fontSize: 30 }}>{String(to)}</span>
      <span class="muted" style={{ fontSize: 14 }}>{label}</span>
    </div>
  );
  if (p.kind === 'update_task') {
    if ('base_points' in d) parts.push(pair('basispunten', p.status === 'open' ? t?.base_points : undefined, d.base_points));
    if ('peak_days' in d) parts.push(pair('dagen tot piek', p.status === 'open' ? t?.peak_days : undefined, d.peak_days));
    const rest = Object.keys(d).filter((k) => !['base_points', 'peak_days'].includes(k));
    if (rest.length) parts.push(<span key="rest" class="muted small">Ook: {rest.map((k) => ({ name: 'naam', room: 'ruimte', done_definition: '"Klaar als"', unit_label: 'eenheid' } as any)[k] ?? k).join(', ')}</span>);
  } else if (p.kind === 'add_task') {
    parts.push(<span key="n" style={{ fontSize: 15 }}>{d.base_points} punten{d.peak_days ? ` · piek na ${d.peak_days} dagen` : ''}</span>);
  } else if (p.kind === 'remove_task') {
    parts.push(<span key="r" style={{ fontSize: 15 }}>Taak verwijderen</span>);
  } else if (p.kind === 'update_rules') {
    if ('lock_fraction' in d) parts.push(<span key="l" style={{ fontSize: 15 }}>Op slot: eerste {Math.round(d.lock_fraction * 100)}% tot de piek</span>);
    if ('cap' in d) parts.push(<span key="c" style={{ fontSize: 15 }}>Op de piek: ×{nlNum(Number(d.cap))} de punten</span>);
  }
  const title = p.kind === 'add_task' ? `Nieuwe taak: ${d.name}` : p.kind === 'update_rules' ? 'Spelregels' : p.task_name ?? t?.name ?? 'Taak';
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <span style={{ fontSize: 18, fontWeight: 700 }}>{title}</span>
      {parts}
      {p.reason && <span style={{ fontSize: 15, color: 'var(--ink-2)', lineHeight: 1.4 }}>"{p.reason}"</span>}
    </div>
  );
}

function ProposalCard({ ctx, p }: { ctx: Ctx; p: Proposal }) {
  const { snap, me, api } = ctx;
  const mine = p.proposed_by === me;
  const [busy, setBusy] = useState(false);
  const act = async (f: () => Promise<void>, msg: string) => {
    setBusy(true);
    try { await f(); ctx.toast({ text: msg }); } catch (e) { ctx.toast({ text: errMsg(e), error: true }); }
    await ctx.reload(); setBusy(false);
  };
  const by = snap.members.find((m) => m.user_id === p.proposed_by);
  return (
    <section style={{ margin: '12px 12px 0', background: 'var(--card)', border: '2px solid var(--ink)', borderRadius: 18, padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <span class="label" style={{ color: by?.color }}>Voorstel van {mine ? 'jou' : by?.display_name}</span>
      <Change ctx={ctx} p={p} />
      {mine ? (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <span class="muted small">Wacht op {otherOf(snap, me)?.display_name ?? 'de ander'}</span>
          <button class="btn ghost" style={{ width: 'auto', minHeight: 40, fontSize: 14 }} disabled={busy} onClick={() => act(() => api.withdraw(p.id), 'Voorstel ingetrokken')}>Intrekken</button>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
          <button class="btn ghost" disabled={busy} onClick={() => act(() => api.decide(p.id, false), 'Afgewezen')}>Afwijzen</button>
          <button class="btn" disabled={busy} onClick={() => act(() => api.decide(p.id, true), 'Akkoord, de wijziging geldt nu')}>Akkoord</button>
        </div>
      )}
      <span class="muted small">Geldt vanaf akkoord. Al verdiende punten blijven staan.</span>
    </section>
  );
}

function TaskEditor({ ctx, task, onClose }: { ctx: Ctx; task: BoardTask | null; onClose: () => void }) {
  const locked = isLocked(ctx.snap);
  const [name, setName] = useState(task?.name ?? '');
  const [room, setRoom] = useState(task?.room ?? '');
  const [kind, setKind] = useState<Kind>(task?.kind ?? 'interval');
  const [pts, setPts] = useState(task?.base_points ?? 5);
  const [peak, setPeak] = useState(String(task?.peak_days ?? 14));
  const [unit, setUnit] = useState(task?.unit_label ?? 'keer');
  const [dod, setDod] = useState((task?.done_definition ?? []).join('\n'));
  const [reason, setReason] = useState('');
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
    if (kind === 'interval') next.peak_days = peakN;
    if (kind === 'per_unit') next.unit_label = unit.trim() || 'keer';
    let payload: Record<string, unknown> = next;
    if (task) {
      payload = {};
      const cur: Record<string, unknown> = { name: task.name, room: task.room, base_points: task.base_points, done_definition: task.done_definition, peak_days: task.peak_days, unit_label: task.unit_label };
      for (const [k, v] of Object.entries(next)) if (JSON.stringify(cur[k]) !== JSON.stringify(v)) payload[k] = v;
      if (!Object.keys(payload).length) return onClose();
    } else payload.kind = kind;
    setBusy(true);
    try {
      const p = await ctx.api.propose(task ? 'update_task' : 'add_task', task?.id ?? null, payload, reason);
      ctx.toast({ text: p.status === 'open' ? `Voorstel verstuurd naar ${otherOf(ctx.snap, ctx.me)?.display_name ?? 'de ander'}` : 'Opgeslagen' });
      await ctx.reload(); onClose();
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  }

  async function remove() {
    if (!task) return;
    if (!sure) { setSure(true); return; }
    setBusy(true);
    try {
      const p = await ctx.api.propose('remove_task', task.id, {}, reason);
      ctx.toast({ text: p.status === 'open' ? 'Voorstel om te verwijderen verstuurd' : 'Verwijderd' });
      await ctx.reload(); onClose();
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  }

  return (
    <Sheet onClose={onClose} label={task ? 'Taak aanpassen' : 'Taak toevoegen'}>
      <h1 style={{ fontSize: 24, fontWeight: 700 }}>{task ? 'Taak aanpassen' : 'Taak toevoegen'}</h1>
      {locked && <span class="pill" style={{ alignSelf: 'flex-start' }}><IconLock size={13} />Vergrendeld: wordt een voorstel</span>}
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
      {kind === 'per_unit' && (
        <label class="field"><span>Eenheid</span><input class="input" value={unit} onInput={(e) => setUnit(e.currentTarget.value)} placeholder="mand" /></label>
      )}
      <label class="field"><span>Klaar als… (één per regel)</span><textarea class="input" value={dod} onInput={(e) => setDod(e.currentTarget.value)} /></label>
      {locked && <label class="field"><span>Waarom? (optioneel)</span><input class="input" value={reason} onInput={(e) => setReason(e.currentTarget.value)} maxLength={140} /></label>}
      {err && <span class="err-text">{err}</span>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <button class="btn" disabled={busy} onClick={save}>{locked ? 'Voorstel versturen' : 'Opslaan'}</button>
        {task && <button class="btn danger" disabled={busy} onClick={remove}>{sure ? (locked ? 'Tik nog eens: verwijderen voorstellen' : 'Tik nog eens om te verwijderen') : 'Taak verwijderen'}</button>}
        <button class="btn text" onClick={onClose}>Annuleren</button>
      </div>
    </Sheet>
  );
}

function RulesEditor({ ctx, onClose }: { ctx: Ctx; onClose: () => void }) {
  const h = ctx.snap.household;
  const locked = isLocked(ctx.snap);
  const [lf, setLf] = useState(Number(h.lock_fraction));
  const [cap, setCap] = useState(Number(h.cap));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function save() {
    const payload: Record<string, unknown> = {};
    if (lf !== Number(h.lock_fraction)) payload.lock_fraction = lf;
    if (cap !== Number(h.cap)) payload.cap = cap;
    if (!Object.keys(payload).length) return onClose();
    setBusy(true);
    try {
      const p = await ctx.api.propose('update_rules', null, payload, reason);
      ctx.toast({ text: p.status === 'open' ? 'Voorstel verstuurd' : 'Opgeslagen' });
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
      {locked && <label class="field"><span>Waarom? (optioneel)</span><input class="input" value={reason} onInput={(e) => setReason(e.currentTarget.value)} maxLength={140} /></label>}
      {err && <span class="err-text">{err}</span>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <button class="btn" disabled={busy} onClick={save}>{locked ? 'Voorstel versturen' : 'Opslaan'}</button>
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
    'on': 'Aan. Je krijgt een melding als de ander iets afvinkt of iets voorstelt.',
    'off': 'Krijg een melding als de ander iets afvinkt of een voorstel doet.',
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
  const locked = isLocked(snap);
  const [edit, setEdit] = useState<BoardTask | 'new' | null>(null);
  const [rules, setRules] = useState(false);
  const open = snap.proposals.filter((p) => p.status === 'open').sort((a, b) => Number(a.proposed_by === me) - Number(b.proposed_by === me));
  const history = snap.proposals.filter((p) => p.status !== 'open').slice(0, 6);
  const tasks = [...snap.board].sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
  const other = otherOf(snap, me);
  const iVoted = h.lock_votes.includes(me);

  const statusText: Record<string, string> = { accepted: 'akkoord', rejected: 'afgewezen', withdrawn: 'ingetrokken', applied: 'direct doorgevoerd' };

  return (
    <div>
      <header style={{ padding: '22px 20px 6px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
        <h1 style={{ fontSize: 26, fontWeight: 700 }}>Regels</h1>
        <span class="pill"><IconLock size={13} />{locked ? `Vergrendeld sinds ${shortDate(h.locked_at!)}` : h.locked_at ? `Open tot ${shortDate(h.locked_at)}` : 'Open'}</span>
      </header>

      {!locked && (
        <section class="card pad" style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <span style={{ fontSize: 15, lineHeight: 1.45 }}>
            <b>Inrichtfase.</b> Wijzigingen gelden meteen. {h.locked_at ? `Op ${shortDate(h.locked_at)} gaat alles op slot` : 'Straks gaat alles op slot'}, of eerder als jullie allebei op Vergrendelen drukken. Daarna kan iets alleen nog veranderen als jullie het allebei goedkeuren.
          </span>
          {iVoted
            ? <span class="muted small">Jij wilt vergrendelen · wacht op {other?.display_name ?? 'de ander'}</span>
            : <button class="btn ghost" onClick={async () => { try { await api.voteLock(); ctx.toast({ text: h.lock_votes.length ? 'Vergrendeld' : `Wacht op ${other?.display_name ?? 'de ander'}` }); } catch (e) { ctx.toast({ text: errMsg(e), error: true }); } await ctx.reload(); }}>
                <IconLock size={16} />Nu vergrendelen{h.lock_votes.length ? ` (${nameOf(snap, h.lock_votes[0])} wil ook)` : ''}
              </button>}
        </section>
      )}

      {open.map((p) => <ProposalCard key={p.id} ctx={ctx} p={p} />)}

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
        <div style={{ margin: '12px 12px 0' }}><button class="btn dashed" onClick={() => setEdit('new')}>{locked ? 'Nieuwe taak voorstellen' : 'Taak toevoegen'}</button></div>
      </section>

      {history.length > 0 && (
        <section class="section">
          <span class="label">Eerdere wijzigingen</span>
          <div class="card">
            {history.map((p) => (
              <div key={p.id} class="row" style={{ padding: '10px 16px' }}>
                <div class="main">
                  <span style={{ fontSize: 15 }}>{p.kind === 'add_task' ? `Nieuw: ${(p.payload as any).name}` : p.kind === 'update_rules' ? 'Spelregels' : p.kind === 'remove_task' ? `Weg: ${p.task_name ?? 'taak'}` : p.task_name ?? 'Taak'}</span>
                  <span class="meta">{nameOf(snap, p.proposed_by)} · {statusText[p.status]} · {shortDate(p.created_at)}</span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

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
