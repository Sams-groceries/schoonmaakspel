import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { Api, BoardTask, Snapshot } from './types';
import { type Ctx, type ToastMsg, errMsg, nameOf } from './ctx';
import { Board } from './screens/Board';
import { TaskSheet } from './screens/TaskSheet';
import { Stand } from './screens/Stand';
import { Rules } from './screens/Rules';
import { Auth, Setup } from './screens/Auth';
import { IconBoard, IconSliders, IconTrophy } from './icons';

type Phase = 'loading' | 'auth' | 'setup' | 'ready' | 'error';
type Tab = 'bord' | 'stand' | 'regels';

export function App({ api }: { api: Api }) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [tab, setTab] = useState<Tab>('bord');
  const [open, setOpen] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastMsg | null>(null);
  const [fatal, setFatal] = useState('');
  const toastTimer = useRef<number>();

  const reload = useCallback(async () => {
    try { setSnap(await api.load()); } catch (e) { setFatal(errMsg(e)); }
  }, [api]);

  const start = useCallback(async () => {
    setPhase('loading');
    try {
      if (!api.userId()) return setPhase('auth');
      if (!(await api.hasHousehold())) return setPhase('setup');
      setSnap(await api.load());
      setPhase('ready');
    } catch (e) { setFatal(errMsg(e)); setPhase('error'); }
  }, [api]);

  useEffect(() => { api.onAuthChange(start); start(); }, []);

  useEffect(() => {
    if (phase !== 'ready') return;
    const unsub = api.subscribe(reload);
    const tick = window.setInterval(reload, 60000);
    const vis = () => { if (document.visibilityState === 'visible') reload(); };
    document.addEventListener('visibilitychange', vis);
    return () => { unsub(); clearInterval(tick); document.removeEventListener('visibilitychange', vis); };
  }, [phase]);

  const showToast = (t: ToastMsg) => {
    clearTimeout(toastTimer.current);
    setToast(t);
    toastTimer.current = window.setTimeout(() => setToast(null), t.action ? 8000 : 3000);
  };

  if (phase === 'loading') return <div class="spin" role="status" aria-label="Laden" />;
  if (phase === 'auth') return <Auth api={api} />;
  if (phase === 'setup') return <Setup api={api} onDone={start} />;
  if (phase === 'error' || !snap) return (
    <div class="center"><h1 style={{ fontSize: 24 }}>Er ging iets mis</h1><p class="muted">{fatal}</p><button class="btn" onClick={start}>Opnieuw proberen</button></div>
  );

  const me = api.userId()!;
  const ctx: Ctx = { api, snap, me, reload, toast: showToast };
  const openTask: BoardTask | undefined = open ? snap.board.find((t) => t.id === open) : undefined;
  const pending = snap.proposals.some((p) => p.status === 'open' && p.proposed_by !== me);

  return (
    <div class="app">
      {api.demo && (
        <div style={{ background: 'var(--ink)', color: 'var(--paper)', fontSize: 13, padding: 'calc(6px + var(--safe-t)) 16px 6px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>Demo · je bent {nameOf(snap, me)}</span>
          <button onClick={() => { api.switchUser?.(); }} style={{ background: 'none', border: 0, color: 'var(--hl)', fontWeight: 700, fontSize: 13, minHeight: 32 }}>Wissel</button>
        </div>
      )}
      <main class="screen">
        {tab === 'bord' && <Board ctx={ctx} onOpen={(t) => { setToast(null); setOpen(t.id); }} />}
        {tab === 'stand' && <Stand ctx={ctx} />}
        {tab === 'regels' && <Rules ctx={ctx} />}
      </main>

      {openTask && <TaskSheet ctx={ctx} task={openTask} onClose={() => setOpen(null)} />}

      {toast && (
        <div class={`toast ${toast.error ? 'err' : ''}`} role="status">
          {toast.points !== undefined && <span class="num">+{toast.points}</span>}
          <span class="t">{toast.text}</span>
          {toast.action && <button onClick={() => { const a = toast.action!; setToast(null); a.run(); }}>{toast.action.label}</button>}
        </div>
      )}

      <nav class="tabbar" aria-label="Hoofdmenu">
        <button class={`tab ${tab === 'bord' ? 'on' : ''}`} onClick={() => setTab('bord')} aria-current={tab === 'bord'}><IconBoard />Bord</button>
        <button class={`tab ${tab === 'stand' ? 'on' : ''}`} onClick={() => setTab('stand')} aria-current={tab === 'stand'}><IconTrophy />Stand</button>
        <button class={`tab ${tab === 'regels' ? 'on' : ''}`} onClick={() => setTab('regels')} aria-current={tab === 'regels'}>
          {pending && <span class="dot" aria-label="Voorstel wacht op jou" />}<IconSliders />Regels
        </button>
      </nav>
    </div>
  );
}
