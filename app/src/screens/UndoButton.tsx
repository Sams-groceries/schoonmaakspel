import { useEffect, useRef, useState } from 'preact/hooks';

// Twee keer tikken: de eerste tik vraagt "Zeker?", de tweede maakt ongedaan.
export function UndoButton({ label = 'Ongedaan', confirm = 'Zeker?', onUndo, style, block }: {
  label?: string; confirm?: string; onUndo: () => Promise<void>; style?: Record<string, string | number>; block?: boolean;
}) {
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const t = useRef<number>();
  useEffect(() => () => clearTimeout(t.current), []);

  async function tap() {
    if (busy) return;
    if (!armed) {
      setArmed(true);
      clearTimeout(t.current);
      t.current = window.setTimeout(() => setArmed(false), 3000);
      return;
    }
    clearTimeout(t.current);
    setBusy(true);
    try { await onUndo(); } finally { setBusy(false); setArmed(false); }
  }

  const base = block
    ? { width: '100%' }
    : { width: 'auto', minHeight: 36, fontSize: 13, padding: '0 6px' };
  return (
    <button type="button" class="btn text" aria-live="polite" disabled={busy}
      style={{ ...base, ...(armed ? { color: 'var(--danger)', fontWeight: 700 } : {}), ...style }}
      onClick={tap}>
      {busy ? 'Even…' : armed ? confirm : label}
    </button>
  );
}
