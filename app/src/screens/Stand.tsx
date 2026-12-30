import { useState } from 'preact/hooks';
import { type Ctx, canUndo, memberOf, monthWinner, nameOf, undoCompletion, winsUntil } from '../ctx';
import { clock, monthKey, monthName } from '../format';
import { IconArrow } from '../icons';
import { ScoreHeader } from './Board';
import { UndoButton } from './UndoButton';

export function Stand({ ctx }: { ctx: Ctx }) {
  const { snap, me } = ctx;
  const cur = monthKey();
  const [shown, setShown] = useState(25);

  // Per maand de punten per persoon
  const months = new Map<string, Record<string, number>>();
  const counts: Record<string, number> = {};
  for (const r of snap.standings) {
    const k = r.month.slice(0, 10);
    const m = months.get(k) ?? {};
    m[r.user_id] = (m[r.user_id] ?? 0) + r.points;
    months.set(k, m);
    if (k === cur) counts[r.user_id] = (counts[r.user_id] ?? 0) + r.tasks;
  }
  const past = [...months.entries()].filter(([k]) => k < cur).sort((a, b) => b[0].localeCompare(a[0]));
  const wins = winsUntil(snap, cur);
  const thisMonth = snap.feed.filter((c) => monthKey(new Date(c.done_at)) === cur);
  const biggest = thisMonth.reduce<typeof thisMonth[number] | null>((b, c) => (!b || c.points > b.points ? c : b), null);
  const [a, b] = snap.members;

  return (
    <div>
      <header style={{ padding: '22px 20px 6px' }}><h1 style={{ fontSize: 26, fontWeight: 700 }}>Stand</h1></header>

      <section style={{ margin: '10px 12px 0', background: 'var(--ink)', color: 'var(--paper)', borderRadius: 18, padding: '18px 18px 16px', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <ScoreHeader ctx={ctx} dark />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8, fontSize: 13, color: '#C9C0B5' }}>
          <span>{counts[a?.user_id] ?? 0} taken gedaan</span>
          {b && <span style={{ textAlign: 'right' }}>{counts[b.user_id] ?? 0} taken gedaan</span>}
        </div>
      </section>

      <section style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8, margin: '10px 12px 0' }}>
        <div class="card pad" style={{ margin: 0, display: 'flex', flexDirection: 'column', gap: 2, padding: '12px 14px' }}>
          <span class="muted small">Maanden gewonnen</span>
          <span style={{ fontSize: 15, fontWeight: 600 }}>
            {snap.members.map((m, i) => <span key={m.user_id} style={{ color: m.color }}>{i > 0 && <span style={{ color: 'var(--muted)' }}> · </span>}{m.display_name} {wins[m.user_id] ?? 0}</span>)}
          </span>
        </div>
        <div class="card pad" style={{ margin: 0, display: 'flex', flexDirection: 'column', gap: 2, padding: '12px 14px' }}>
          <span class="muted small">Grootste klus</span>
          <span style={{ fontSize: 15, fontWeight: 600 }}>{biggest ? `${biggest.partner_id ? 'Samen' : nameOf(snap, biggest.user_id)} · ${biggest.task_id ? biggest.task_name.split(' ')[0] : biggest.task_name} +${biggest.points}` : '—'}</span>
        </div>
      </section>

      <section class="section">
        <span class="label">Laatst gedaan</span>
        <div class="card">
          {snap.feed.length === 0 && <div class="pad muted">Nog niets afgevinkt.</div>}
          {snap.feed.slice(0, shown).map((c) => {
            const undoable = canUndo(c, me);
            return (
              <div key={c.id} class="row" style={{ padding: '11px 14px', gap: 12 }}>
                <span style={{ display: 'flex', flexDirection: 'column', gap: 3, flexShrink: 0 }} aria-hidden="true">
                  <span style={{ width: 8, height: 8, borderRadius: 4, background: memberOf(snap, c.user_id)?.color ?? 'var(--faint)' }} />
                  {c.partner_id && <span style={{ width: 8, height: 8, borderRadius: 4, background: memberOf(snap, c.partner_id)?.color ?? 'var(--faint)' }} />}
                </span>
                <div class="main">
                  <span style={{ fontSize: 15, fontWeight: 600 }}>{c.task_name}{c.quantity > 1 ? ` · ${c.quantity} ${c.unit_label === 'mand' ? 'manden' : c.unit_label ?? ''}` : ''}</span>
                  <span class="meta">{nameOf(snap, c.user_id)}{c.partner_id ? ` & ${nameOf(snap, c.partner_id)}` : ''} · {clock(c.done_at)}{!c.task_id && ' · losse klus'}</span>
                </div>
                {undoable && <UndoButton onUndo={() => undoCompletion(ctx, c)} />}
                <span class="num" style={{ fontSize: 22, textAlign: 'right' }}>+{c.points}{c.partner_id && <span style={{ display: 'block', fontSize: 12, fontWeight: 600, fontStretch: '100%', color: 'var(--muted)' }}>elk</span>}</span>
              </div>
            );
          })}
          {snap.feed.length > shown && <button class="btn text" onClick={() => setShown(shown + 50)}>Toon meer</button>}
        </div>
      </section>

      <section class="section" style={{ paddingBottom: 8 }}>
        <span class="label" style={{ marginBottom: 6 }}>Vorige maanden</span>
        {past.length === 0 && <div class="muted" style={{ padding: '8px 20px', fontSize: 15 }}>Nog geen afgeronde maanden.</div>}
        {past.length > 0 && (
          <div class="card">
            {past.map(([k, m]) => {
              const w = monthWinner(snap, k);
              return (
                <button key={k} class="row" onClick={() => ctx.openWrapped(k)} aria-label={`${monthName(k)} Wrapped bekijken`}>
                  <div class="main">
                    <span class="title">{monthName(k)}{k < snap.household.season_start && <span class="muted" style={{ fontWeight: 400 }}> (proef)</span>}</span>
                    <span class="meta">Bekijk de Wrapped</span>
                  </div>
                  <span style={{ fontSize: 15 }}>
                    <b style={{ color: w?.color }}>{w ? w.display_name : 'Gelijk'}</b>{' · '}{m[a?.user_id] ?? 0}–{b ? m[b.user_id] ?? 0 : 0}
                  </span>
                  <IconArrow size={18} />
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
