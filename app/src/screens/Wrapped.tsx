import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Member } from '../types';
import { type Ctx, errMsg, winsUntil } from '../ctx';
import { IconClose } from '../icons';
import { type RacePoint, type Slide, buildWrapped } from '../wrapped';

const INK = { bg: '#1F1C19', fg: '#F4EFE7', soft: '#C9C0B5' };
const PAPER = { bg: '#F4EFE7', fg: '#1F1C19', soft: '#6B645C' };
const YELLOW = { bg: '#F2D16B', fg: '#1F1C19', soft: '#4F4524' };
const OK = { bg: '#3F7D4E', fg: '#FFFDF9', soft: '#E3EFE4' };
const of = (m: Member | null) => (m ? { bg: m.color, fg: '#FFFDF9', soft: '#F3E9E0' } : YELLOW);

const theme = (s: Slide) => {
  switch (s.kind) {
    case 'cover': return INK;
    case 'biggest': return of(s.who);
    case 'day': return YELLOW;
    case 'favourites': return PAPER;
    case 'rhythm': return INK;
    case 'custom': return PAPER;
    case 'together': return OK;
    case 'race': return PAPER;
    case 'final': return INK;
    case 'result': return of(s.winner);
  }
};

/** Volledig scherm: tik rechts voor verder, links voor terug, of veeg. */
export function Wrapped({ ctx, month, onClose }: { ctx: Ctx; month: string; onClose: () => void }) {
  const [slides, setSlides] = useState<Slide[] | null>(null);
  const [i, setI] = useState(0);
  const [err, setErr] = useState('');
  const start = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const { snap, api } = ctx;
    api.monthLog(month)
      .then((log) => setSlides(buildWrapped({ month, members: snap.members, log, board: snap.board, seasonStart: snap.household.season_start, wins: winsUntil(snap, month) })))
      .catch((e) => setErr(errMsg(e)));
  }, [month]);

  // De terugknop van de telefoon sluit de Wrapped in plaats van de app.
  useEffect(() => {
    history.pushState({ wrapped: true }, '');
    document.body.style.overflow = 'hidden';
    root.current?.focus();
    window.addEventListener('popstate', onClose);
    return () => { window.removeEventListener('popstate', onClose); document.body.style.overflow = ''; };
  }, []);
  const close = () => (history.state?.wrapped ? history.back() : onClose());

  const n = slides?.length ?? 0;
  const next = () => (i + 1 < n ? setI(i + 1) : close());
  const prev = () => setI(Math.max(0, i - 1));
  const tap = (f: () => void) => () => { if (swiped.current) { swiped.current = false; return; } f(); };
  const key = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight') next();
    else if (e.key === 'ArrowLeft') prev();
    else if (e.key === 'Escape') close();
  };

  const s = slides?.[i];
  const c = s ? theme(s) : INK;
  return (
    <div ref={root} class="wrapped" role="dialog" aria-modal="true" aria-label="Wrapped" tabIndex={-1} onKeyDown={key}
      style={{ background: c.bg, color: c.fg, '--soft': c.soft, '--fg': c.fg } as any}
      onPointerDown={(e) => { start.current = { x: e.clientX, y: e.clientY }; swiped.current = false; }}
      onPointerUp={(e) => {
        const p = start.current; start.current = null;
        if (!p) return;
        const dx = e.clientX - p.x;
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(e.clientY - p.y)) { dx < 0 ? next() : prev(); swiped.current = true; setTimeout(() => { swiped.current = false; }, 50); }
      }}>
      <div class="w-top">
        <div class="w-bars" aria-hidden="true">{Array.from({ length: n }, (_, k) => <span key={k} class={k <= i ? 'on' : ''} />)}</div>
        <button class="w-close" aria-label="Sluiten" onClick={close}><IconClose /></button>
      </div>
      {n > 0 && <button class="w-zone l" aria-label="Vorige" onClick={tap(prev)} />}
      {n > 0 && <button class="w-zone r" aria-label={i + 1 < n ? 'Volgende' : 'Sluiten'} onClick={tap(next)} />}
      {err && <div class="w-body"><p class="w-line">{err}</p></div>}
      {slides && !n && <div class="w-body"><p class="w-line">Deze maand is er niets afgevinkt.</p></div>}
      {s && <div class="w-body" key={i} aria-live="polite"><SlideBody s={s} members={ctx.snap.members} /></div>}
      {s && i === 0 && <span class="w-hint">Tik om verder te gaan</span>}
    </div>
  );
}

// Grote tekst op één regel: krimpt tot hij past, ook als het lettertype nog niet geladen is.
function Big({ children, size = 120 }: { children: preact.ComponentChildren; size?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    const fit = () => {
      el.style.fontSize = `${size}px`;
      if (el.scrollWidth > el.clientWidth) el.style.fontSize = `${Math.floor((size * el.clientWidth) / el.scrollWidth)}px`;
    };
    fit();
    document.fonts?.ready.then(() => { if (el.isConnected) fit(); });
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [children, size]);
  return <span ref={ref} class="num w-big" style={{ fontSize: size }}>{children}</span>;
}
const jobs = (n: number) => (n === 1 ? 'klus' : 'klussen');

function SlideBody({ s, members }: { s: Slide; members: Member[] }) {
  switch (s.kind) {
    case 'cover': return (
      <>
        <span class="w-label">Wrapped {s.year}</span>
        <Big size={128}>{s.month}</Big>
        <div class="w-pair">
          <span><b class="num">{s.jobs}</b>{jobs(s.jobs)}</span>
          <span><b class="num">{s.points}</b>punten</span>
        </div>
        <p class="w-line">{s.line}</p>
      </>
    );
    case 'biggest': return (
      <>
        <span class="w-label">De grootste klus</span>
        <Big size={180}>{`+${s.points}`}</Big>
        <h2 class="w-title">{s.task}</h2>
        <p class="w-line">{s.line}</p>
      </>
    );
    case 'day': return (
      <>
        <span class="w-label">De drukste dag</span>
        <h2 class="w-title" style={{ fontSize: 44 }}>{s.day.charAt(0).toUpperCase() + s.day.slice(1)}</h2>
        <div class="w-pair">
          <span><b class="num">{s.jobs}</b>{jobs(s.jobs)}</span>
          <span><b class="num">{s.points}</b>punten</span>
        </div>
        <p class="w-line">{s.split.map((x) => `${x.who.display_name} ${x.points}`).join(', ')}. {s.line}</p>
      </>
    );
    case 'favourites': return (
      <>
        <span class="w-label">Het vaakst gedaan</span>
        {s.items.map((x) => (
          <div key={x.who.user_id} class="w-block" style={{ background: x.who.color }}>
            <span class="w-name">{x.who.display_name}</span>
            <span class="num" style={{ fontSize: 84 }}>{x.count}×</span>
            <span style={{ fontSize: 20, fontWeight: 700 }}>{x.name}</span>
          </div>
        ))}
      </>
    );
    case 'rhythm': return (
      <>
        <span class="w-label">Vaste momenten</span>
        {s.items.map((x) => (
          <div key={x.who.user_id} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span class="w-name"><i style={{ background: x.who.color }} />{x.who.display_name}</span>
            <Big size={72}>{x.big}</Big>
            <p class="w-line">{x.line}</p>
          </div>
        ))}
      </>
    );
    case 'custom': return (
      <>
        <span class="w-label">Buiten de lijst om</span>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          {s.items.map((x, k) => (
            <div key={k} class="w-item">
              <span style={{ flex: 1, minWidth: 0 }}><b style={{ display: 'block', fontSize: s.items.length > 2 ? 22 : 28, lineHeight: 1.15, overflowWrap: 'anywhere' }}>{x.name}</b><span class="w-soft">{x.who}</span></span>
              <span class="num" style={{ fontSize: 48 }}>+{x.points}</span>
            </div>
          ))}
        </div>
        {s.more > 0 && <p class="w-line">En nog {s.more} {s.more === 1 ? 'andere' : 'andere klussen'}.</p>}
      </>
    );
    case 'together': return (
      <>
        <span class="w-label">Samen gedaan</span>
        <Big size={180}>{`${s.count}×`}</Big>
        <h2 class="w-title">{s.points} {s.points === 1 ? 'punt' : 'punten'} elk</h2>
        <p class="w-line">{s.line}</p>
      </>
    );
    case 'race': return (
      <>
        <span class="w-label">De strijd</span>
        <h2 class="w-title">{s.line}</h2>
        <Race points={s.points} days={s.days} members={members} />
        {s.extra && <p class="w-line">{s.extra}</p>}
      </>
    );
    case 'final': return (
      <>
        <span class="w-label">De laatste week</span>
        <div class="w-story">{s.sentences.map((x, k) => <p key={k} style={{ animationDelay: `${0.15 + k * 0.55}s` }}>{x}</p>)}</div>
      </>
    );
    case 'result': return (
      <>
        <span class="w-label">{s.winner ? 'De winnaar' : 'De uitslag'}</span>
        <Big size={150}>{s.winner ? s.winner.display_name : 'Gelijk'}</Big>
        <div class="w-pair">
          {s.score.map((x) => <span key={x.who.user_id}><b class="num">{x.points}</b>{x.who.display_name}, {x.jobs} {jobs(x.jobs)}</span>)}
        </div>
        <p class="w-line">{s.line}</p>
        <p class="w-soft" style={{ fontSize: 15 }}>{s.season}</p>
      </>
    );
  }
}

// Twee lijnen: de opgetelde punten door de maand heen. Veeg of tik over de grafiek voor de stand per dag.
function Race({ points, days, members }: { points: RacePoint[]; days: number; members: Member[] }) {
  const [at, setAt] = useState<number | null>(null);
  const W = 340, H = 210, L = 2, R = 74, T = 12, B = 24;
  const max = Math.max(1, ...points.map((p) => Math.max(p.a, p.b)));
  const x = (d: number) => L + (d / days) * (W - L - R);
  const y = (v: number) => H - B - (v / max) * (H - T - B);
  const path = (k: 'a' | 'b') => points.map((p, i) => `${i ? 'L' : 'M'}${x(p.day).toFixed(1)} ${y(p[k]).toFixed(1)}`).join('');
  const end = points[points.length - 1];
  const cur = at === null ? end : points[at];
  // Eindlabels uit elkaar houden als de lijnen dicht bij elkaar eindigen
  let ya = y(end.a), yb = y(end.b);
  if (Math.abs(ya - yb) < 30) { const mid = Math.min(H - B - 15, Math.max(T + 21, (ya + yb) / 2)); const up = ya <= yb ? -1 : 1; ya = mid + up * 15; yb = mid - up * 15; }
  const [a, b] = members;
  const move = (e: PointerEvent) => {
    const r = (e.currentTarget as Element).getBoundingClientRect();
    setAt(Math.max(1, Math.min(days, Math.round((((e.clientX - r.left) / r.width) * W - L) / (W - L - R) * days))));
  };
  const stop = (e: Event) => e.stopPropagation();
  return (
    <div class="w-chart" onPointerDown={(e) => { stop(e); move(e); }} onPointerUp={stop} onPointerMove={move} onPointerLeave={() => setAt(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Verloop van de punten: ${a.display_name} eindigt op ${end.a}, ${b.display_name} op ${end.b}`}>
        <line x1={L} x2={W - R} y1={H - B} y2={H - B} stroke="#CFC5B8" stroke-width="1" />
        {[1, Math.round(days / 2), days].map((d) => <text key={d} x={x(d)} y={H - 6} text-anchor={d === 1 ? 'start' : d === days ? 'end' : 'middle'} class="w-tick">{d}</text>)}
        <path d={path('a')} fill="none" stroke={a.color} stroke-width="3" stroke-linejoin="round" stroke-linecap="round" pathLength={1} class="w-draw" />
        <path d={path('b')} fill="none" stroke={b.color} stroke-width="3" stroke-linejoin="round" stroke-linecap="round" pathLength={1} class="w-draw" />
        {at !== null && <line x1={x(at)} x2={x(at)} y1={T} y2={H - B} stroke="#9A9087" stroke-width="1" />}
        {([[a, cur.a], [b, cur.b]] as [Member, number][]).map(([m, v]) => <circle key={m.user_id} cx={x(cur.day)} cy={y(v)} r="5" fill={m.color} stroke="#F4EFE7" stroke-width="2" />)}
        {([[a, ya, end.a], [b, yb, end.b]] as [Member, number, number][]).map(([m, yy, v]) => (
          <g key={m.user_id}>
            <text x={W - R + 10} y={yy - 1} class="w-end">{m.display_name}</text>
            <text x={W - R + 10} y={yy + 13} class="w-endv">{v}</text>
          </g>
        ))}
      </svg>
      <span class="w-soft" style={{ fontSize: 14, minHeight: 20 }}>{at === null ? 'Veeg over de grafiek voor de stand per dag' : `Dag ${cur.day}: ${a.display_name} ${cur.a}, ${b.display_name} ${cur.b}`}</span>
    </div>
  );
}
