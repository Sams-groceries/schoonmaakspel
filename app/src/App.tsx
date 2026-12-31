import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { Api, BoardTask, Snapshot } from './types';
import { type Ctx, type ToastMsg, errMsg, markWrappedSeen, nameOf } from './ctx';
import { Board } from './screens/Board';
import { TaskSheet } from './screens/TaskSheet';
import { CustomSheet } from './screens/CustomSheet';
import { Wrapped } from './screens/Wrapped';
import { Stand } from './screens/Stand';
import { Rules } from './screens/Rules';
import { Auth, Offline, Setup } from './screens/Auth';
import { OFFLINE } from './supabaseApi';
import { IconBoard, IconSliders, IconTrophy } from './icons';

type Phase = 'loading' | 'offline' | 'auth' | 'setup' | 'ready' | 'error';
type Tab = 'bord' | 'stand' | 'regels';

// Een melding "Wrapped staat klaar" opent de app met ?wrapped=2026-12.
function wrappedFromUrl(href = location.href): string | null {
  const m = new URL(href).searchParams.get('wrapped');
  return m && /^\d{4}-\d{2}$/.test(m) ? `${m}-01` : null;
}

export function App({ api }: { api: Api }) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [tab, setTab] = useState<Tab>('bord');
  const [open, setOpen] = useState<string | null>(null);
  const [custom, setCustom] = useState(false);
  const [wrapped, setWrapped] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastMsg | null>(null);
  const [fatal, setFatal] = useState('');
  const toastTimer = useRef<number>();

  const reload = useCallback(async () => {
    try { setSnap(await api.load()); } catch (e) { setFatal(errMsg(e)); }
  }, [api]);

  const run = useRef(0);
  const start = useCallback(async (quiet = false) => {
    const n = ++run.current; // alleen de laatste start telt
    const go = (p: Phase) => { if (n === run.current) setPhase(p); return p; };
    if (!quiet) go('loading');
    try {
      const login = await api.checkLogin();
      if (login !== 'in') return go(login === 'out' ? 'auth' : 'offline');
      if (!(await api.hasHousehold())) return go('setup');
      const s = await api.load();
      if (n === run.current) setSnap(s);
      return go('ready');
    } catch (e) {
      if (errMsg(e) === OFFLINE) return go('offline');
      setFatal(errMsg(e)); return go('error');
    }
  }, [api]);

  useEffect(() => { api.onAuthChange(() => start()); start(); }, []);

  // Zonder verbinding: vanzelf verder zodra de server weer antwoordt. Supabase onthoudt een mislukte
  // poging een minuut lang; met een verse pagina is dat meteen voorbij. Hooguit eens per halve minuut.
  const trying = useRef(false);
  const resume = useCallback(async () => {
    if (trying.current) return true;
    trying.current = true;
    try {
      if (!(await api.reachable())) return false;
      if (await start(true) !== 'offline') return true;
      let last = 0;
      try { last = Number(sessionStorage.getItem('herladen') ?? 0); } catch { return false; }
      if (Date.now() - last < 30000) return false;
      sessionStorage.setItem('herladen', String(Date.now()));
      location.reload();
      return true;
    } finally { trying.current = false; }
  }, [api]);
  useEffect(() => {
    if (phase !== 'offline') return;
    const again = () => { if (document.visibilityState === 'visible') resume(); };
    const t = window.setInterval(again, 4000);
    window.addEventListener('online', again);
    document.addEventListener('visibilitychange', again);
    return () => { clearInterval(t); window.removeEventListener('online', again); document.removeEventListener('visibilitychange', again); };
  }, [phase]);

  useEffect(() => {
    const fromUrl = wrappedFromUrl();
    if (fromUrl) {
      setWrapped(fromUrl);
      const u = new URL(location.href); u.searchParams.delete('wrapped');
      history.replaceState(null, '', u.href);
    }
    const msg = (e: MessageEvent) => { const m = e.data?.open && wrappedFromUrl(e.data.open); if (m) setWrapped(m); };
    navigator.serviceWorker?.addEventListener('message', msg);
    return () => navigator.serviceWorker?.removeEventListener('message', msg);
  }, []);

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
  if (phase === 'offline') return <Offline onRetry={resume} />;
  if (phase === 'auth') return <Auth api={api} />;
  if (phase === 'setup') return <Setup api={api} onDone={() => start()} />;
  if (phase === 'error' || !snap) return (
    <div class="center"><h1 style={{ fontSize: 24 }}>Er ging iets mis</h1><p class="muted">{fatal}</p><button class="btn" onClick={() => start()}>Opnieuw proberen</button></div>
  );

  const me = api.userId()!;
  const ctx: Ctx = { api, snap, me, reload, toast: showToast, openWrapped: setWrapped };
  const openTask: BoardTask | undefined = open ? snap.board.find((t) => t.id === open) : undefined;

  return (
    <div class="app">
      {api.demo && (
        <div style={{ background: 'var(--ink)', color: 'var(--paper)', fontSize: 13, padding: 'calc(6px + var(--safe-t)) 16px 6px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>Demo · je bent {nameOf(snap, me)}</span>
          <button onClick={() => { api.switchUser?.(); }} style={{ background: 'none', border: 0, color: 'var(--hl)', fontWeight: 700, fontSize: 13, minHeight: 32 }}>Wissel</button>
        </div>
      )}
      <main class="screen">
        {tab === 'bord' && <Board ctx={ctx} onOpen={(t) => { setToast(null); setOpen(t.id); }} onCustom={() => { setToast(null); setCustom(true); }} />}
        {tab === 'stand' && <Stand ctx={ctx} />}
        {tab === 'regels' && <Rules ctx={ctx} />}
      </main>

      {openTask && <TaskSheet ctx={ctx} task={openTask} onClose={() => setOpen(null)} />}
      {custom && <CustomSheet ctx={ctx} onClose={() => setCustom(false)} />}
      {wrapped && <Wrapped key={wrapped} ctx={ctx} month={wrapped} onClose={() => { markWrappedSeen(wrapped); setWrapped(null); }} />}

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
          <IconSliders />Regels
        </button>
      </nav>
    </div>
  );
}
