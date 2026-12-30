import { useEffect, useRef, useState } from 'preact/hooks';
import type { BoardTask } from '../types';
import { type Ctx, freshWrapped, isOpen, monthScores, nameOf } from '../ctx';
import { ago, daysLeftInMonth, monthKey, monthName, nlNum, until } from '../format';
import { IconArrow, IconLock, IconPlus } from '../icons';

export function ScoreHeader({ ctx, dark = false }: { ctx: Ctx; dark?: boolean }) {
  const { snap } = ctx;
  const score = monthScores(snap);
  const [a, b] = snap.members;
  const sa = a ? score[a.user_id] ?? 0 : 0;
  const sb = b ? score[b.user_id] ?? 0 : 0;
  const prev = useRef<string>('');
  const [popKey, setPop] = useState(0);
  useEffect(() => {
    const k = `${sa}-${sb}`;
    if (prev.current && prev.current !== k) setPop((p) => p + 1);
    prev.current = k;
  }, [sa, sb]);
  const diff = Math.abs(sa - sb);
  const lead = sa === sb ? 'Gelijke stand' : `${(sa > sb ? a : b)?.display_name} staat ${diff} ${diff === 1 ? 'punt' : 'punten'} voor`;
  const days = daysLeftInMonth();
  const col = (c?: string) => (dark ? undefined : c);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', color: dark ? '#C9C0B5' : undefined }}>
        <span style={{ fontSize: dark ? 13 : 15, fontWeight: dark ? 500 : 700, letterSpacing: '0.02em' }}>{monthName(monthKey())}</span>
        <span class={dark ? '' : 'muted'} style={{ fontSize: 13 }}>{days === 0 ? 'laatste dag' : `nog ${days} ${days === 1 ? 'dag' : 'dagen'}`}</span>
      </div>
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <span style={{ fontSize: 13, fontWeight: 600, color: dark ? '#9DB8E6' : a?.color }}>{a?.display_name ?? '—'}</span>
          <span key={`a${popKey}`} class={`num ${popKey ? 'pop' : ''}`} style={{ fontSize: dark ? 72 : 64, color: col(a?.color) }}>{sa}</span>
        </div>
        {!dark && <span style={{ fontSize: 28, fontWeight: 300, color: 'var(--faint)', paddingBottom: 10 }}>–</span>}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
          <span style={{ fontSize: 13, fontWeight: 600, color: dark ? '#F0A97E' : b?.color ?? 'var(--muted)' }}>{b?.display_name ?? 'Wacht op de ander'}</span>
          <span key={`b${popKey}`} class={`num ${popKey ? 'pop' : ''}`} style={{ fontSize: dark ? 72 : 64, color: col(b?.color ?? '#CFC6BA') }}>{b ? sb : '–'}</span>
        </div>
      </div>
      <div style={{ display: 'flex', gap: 3, height: 8 }}>
        <div style={{ flex: Math.max(sa, 1), background: dark ? '#6F95D6' : a?.color, borderRadius: '4px 0 0 4px', transition: 'flex .5s' }} />
        <div style={{ flex: Math.max(sb, 1), background: dark ? '#E08550' : b?.color ?? '#CFC6BA', borderRadius: '0 4px 4px 0', transition: 'flex .5s' }} />
      </div>
      {!dark && <span class="muted small">{b ? lead : `Laat de ander meedoen met code ${snap.household.join_code}`}</span>}
    </div>
  );
}

function multiBadge(t: BoardTask) {
  if (t.status === 'peak') return <span class="badge peak">Piek ×{nlNum(t.factor)}</span>;
  if (t.factor > 1.04) return <span class="badge">×{nlNum(t.factor)}</span>;
  return null;
}

function rowMeta(ctx: Ctx, t: BoardTask) {
  const room = t.room ? `${t.room} · ` : '';
  if (t.requires_task_id) {
    const starter = ctx.snap.board.find((x) => x.id === t.requires_task_id);
    if (starter?.last_done_at) return `${room}gedraaid door ${nameOf(ctx.snap, starter.last_user)}, ${ago(starter.last_done_at)}`;
  }
  if (t.kind === 'per_unit') return `${room}per ${t.unit_label ?? 'keer'}`;
  return `${room}${ago(t.last_done_at)}`;
}

export function Board({ ctx, onOpen, onCustom }: { ctx: Ctx; onOpen: (t: BoardTask) => void; onCustom: () => void }) {
  const { snap } = ctx;
  // Eén lijst: alles wat nu kan. "Was ophangen" verschijnt pas als er een was gedraaid is.
  const open = snap.board.filter(isOpen).sort((a, b) => b.points - a.points || a.sort - b.sort);
  const locked = snap.board.filter((t) => t.status === 'locked').sort((a, b) => +new Date(a.unlock_at!) - +new Date(b.unlock_at!));

  const wrapped = freshWrapped(snap);

  return (
    <div>
      <header style={{ padding: '22px 20px 18px' }}><ScoreHeader ctx={ctx} /></header>

      {wrapped && (
        <button onClick={() => ctx.openWrapped(wrapped)} style={{ display: 'flex', alignItems: 'center', gap: 12, width: 'calc(100% - 24px)', margin: '0 12px 18px', padding: '16px 18px', border: 0, borderRadius: 16, background: 'var(--ink)', color: 'var(--paper)', textAlign: 'left' }}>
          <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 3 }}>
            <span style={{ fontSize: 18, fontWeight: 700, color: 'var(--hl)' }}>{monthName(wrapped)} Wrapped</span>
            <span style={{ fontSize: 14, color: '#C9C0B5' }}>Kijk terug op jullie maand</span>
          </span>
          <IconArrow />
        </button>
      )}

      <section style={{ marginTop: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, margin: '0 12px 6px 20px' }}>
          <span class="label">Nu het meeste waard</span>
          <button class="btn text" style={{ width: 'auto', padding: '0 8px', gap: 6, color: 'var(--ink)' }} onClick={onCustom}><IconPlus />Losse klus</button>
        </div>
        <div class="card">
          {open.length === 0 && <div class="pad muted">Alles is net gedaan. Lekker bezig.</div>}
          {open.map((t) => (
            <button class="row" key={t.id} onClick={() => onOpen(t)}>
              <div class="main">
                <span class="title">{t.name}</span>
                <span class="meta">{rowMeta(ctx, t)}</span>
              </div>
              {multiBadge(t)}
              <span class="num pts">+{t.points}</span>
            </button>
          ))}
        </div>
      </section>

      {locked.length > 0 && (
        <section class="section">
          <span class="label" style={{ marginBottom: 6 }}>Op slot</span>
          {locked.map((t) => (
            <button key={t.id} onClick={() => onOpen(t)} class="row" style={{ border: 0, padding: '10px 20px', color: 'var(--muted-2)' }}>
              <IconLock color="#9A9087" />
              <span style={{ flex: 1, fontSize: 15 }}>{t.name}</span>
              <span class="small">{until(t.unlock_at)}</span>
            </button>
          ))}
        </section>
      )}
    </div>
  );
}
