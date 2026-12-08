import { type Ctx, errMsg, memberOf, nameOf } from '../ctx';
import { clock, monthKey, monthName } from '../format';
import { ScoreHeader } from './Board';

export function Stand({ ctx }: { ctx: Ctx }) {
  const { snap, me, api } = ctx;
  const cur = monthKey();
  const seasonStart = snap.household.locked_at ? monthKey(new Date(snap.household.locked_at)) : null;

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
  const winnerOf = (m: Record<string, number>) => {
    const [a, b] = snap.members;
    const sa = m[a?.user_id] ?? 0, sb = b ? m[b.user_id] ?? 0 : 0;
    return sa === sb ? null : sa > sb ? a : b;
  };
  const wins: Record<string, number> = {};
  for (const [k, m] of past) {
    if (seasonStart && k < seasonStart) continue;
    const w = winnerOf(m);
    if (w) wins[w.user_id] = (wins[w.user_id] ?? 0) + 1;
  }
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
          <span style={{ fontSize: 15, fontWeight: 600 }}>{biggest ? `${biggest.partner_id ? 'Samen' : nameOf(snap, biggest.user_id)} · ${biggest.task_name.split(' ')[0]} +${biggest.points}` : '—'}</span>
        </div>
      </section>

      <section class="section">
        <span class="label">Laatst gedaan</span>
        <div class="card">
          {snap.feed.length === 0 && <div class="pad muted">Nog niets afgevinkt.</div>}
          {snap.feed.slice(0, 25).map((c) => {
            const canUndo = c.user_id === me && Date.now() - +new Date(c.done_at) < 600000;
            return (
              <div key={c.id} class="row" style={{ padding: '11px 14px', gap: 12 }}>
                <span style={{ display: 'flex', flexDirection: 'column', gap: 3, flexShrink: 0 }} aria-hidden="true">
                  <span style={{ width: 8, height: 8, borderRadius: 4, background: memberOf(snap, c.user_id)?.color ?? 'var(--faint)' }} />
                  {c.partner_id && <span style={{ width: 8, height: 8, borderRadius: 4, background: memberOf(snap, c.partner_id)?.color ?? 'var(--faint)' }} />}
                </span>
                <div class="main">
                  <span style={{ fontSize: 15, fontWeight: 600 }}>{c.task_name}{c.quantity > 1 ? ` · ${c.quantity} ${c.unit_label === 'mand' ? 'manden' : c.unit_label ?? ''}` : ''}</span>
                  <span class="meta">{nameOf(snap, c.user_id)}{c.partner_id ? ` & ${nameOf(snap, c.partner_id)}` : ''} · {clock(c.done_at)}</span>
                </div>
                {canUndo && (
                  <button class="btn text" style={{ width: 'auto', minHeight: 36, fontSize: 13, padding: '0 6px' }}
                    onClick={async () => { try { await api.undo(c.id); ctx.toast({ text: 'Ongedaan gemaakt' }); } catch (e) { ctx.toast({ text: errMsg(e), error: true }); } await ctx.reload(); }}>
                    Ongedaan
                  </button>
                )}
                <span class="num" style={{ fontSize: 22, textAlign: 'right' }}>+{c.points}{c.partner_id && <span style={{ display: 'block', fontSize: 12, fontWeight: 600, fontStretch: '100%', color: 'var(--muted)' }}>elk</span>}</span>
              </div>
            );
          })}
        </div>
      </section>

      <section class="section" style={{ paddingBottom: 8 }}>
        <span class="label" style={{ marginBottom: 6 }}>Vorige maanden</span>
        {past.length === 0 && <div class="muted" style={{ padding: '8px 20px', fontSize: 15 }}>Nog geen afgeronde maanden.</div>}
        {past.map(([k, m]) => {
          const w = winnerOf(m);
          const proef = seasonStart && k < seasonStart;
          return (
            <div key={k} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 20px', fontSize: 15 }}>
              <span>{monthName(k)}{proef && <span class="muted"> (proef)</span>}</span>
              <span>
                {w ? <span style={{ fontWeight: 700, color: w.color }}>{w.display_name}</span> : <span style={{ fontWeight: 700 }}>Gelijk</span>}
                {' · '}{m[a?.user_id] ?? 0}–{b ? m[b.user_id] ?? 0 : 0}
              </span>
            </div>
          );
        })}
      </section>
    </div>
  );
}
