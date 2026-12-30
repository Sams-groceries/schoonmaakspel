import type { Api, BoardTask, Completion, Member, Snapshot } from './types';
import { monthKey } from './format';

export interface Ctx {
  api: Api;
  snap: Snapshot;
  me: string;
  reload: () => Promise<void>;
  toast: (t: ToastMsg) => void;
  openWrapped: (month: string) => void; // YYYY-MM-01
}

export interface ToastMsg {
  points?: number;
  text: string;
  error?: boolean;
  action?: { label: string; run: () => void };
}

export const memberOf = (snap: Snapshot, id: string | null): Member | undefined => snap.members.find((m) => m.user_id === id);
export const nameOf = (snap: Snapshot, id: string | null) => memberOf(snap, id)?.display_name ?? 'Iemand';
export const otherOf = (snap: Snapshot, me: string) => snap.members.find((m) => m.user_id !== me);

export function monthScores(snap: Snapshot, key = monthKey()) {
  const s: Record<string, number> = {};
  for (const m of snap.members) s[m.user_id] = 0;
  for (const r of snap.standings) if (r.month.slice(0, 10) === key) s[r.user_id] = (s[r.user_id] ?? 0) + r.points;
  return s;
}

// Wie won die maand? null bij gelijkspel of een lege maand.
export function monthWinner(snap: Snapshot, key: string): Member | null {
  const [a, b] = snap.members, s = monthScores(snap, key);
  const sa = a ? s[a.user_id] : 0, sb = b ? s[b.user_id] : 0;
  return sa === sb ? null : sa > sb ? a : b;
}

// Gewonnen maanden per persoon, t/m `until`; proefmaanden tellen niet mee.
export function winsUntil(snap: Snapshot, until: string) {
  const wins: Record<string, number> = {};
  for (const k of new Set(snap.standings.map((r) => r.month.slice(0, 10)))) {
    if (k < snap.household.season_start || k > until || k >= monthKey()) continue;
    const w = monthWinner(snap, k);
    if (w) wins[w.user_id] = (wins[w.user_id] ?? 0) + 1;
  }
  return wins;
}

const SEEN = 'schoonmaakspel-wrapped-gezien';
// De Wrapped van vorige maand staat op het bord tot je hem hebt bekeken (of tot de 10e).
export function freshWrapped(snap: Snapshot): string | null {
  const now = new Date(), key = monthKey(new Date(now.getFullYear(), now.getMonth() - 1, 1));
  if (now.getDate() > 10 || !snap.standings.some((r) => r.month.slice(0, 10) === key)) return null;
  try { if ((localStorage.getItem(SEEN) ?? '') >= key) return null; } catch { /* geen opslag */ }
  return key;
}
export const markWrappedSeen = (key: string) => {
  try { if ((localStorage.getItem(SEEN) ?? '') < key) localStorage.setItem(SEEN, key); } catch { /* geen opslag */ }
};

export const isOpen = (t: BoardTask) => t.status === 'available' || t.status === 'overdue' || t.status === 'peak';

export const errMsg = (e: unknown) => (e as Error)?.message ?? String(e);

// Ongedaan maken: eigen afvinkingen (ook samen) van de lopende maand.
export const canUndo = (c: Pick<Completion, 'user_id' | 'partner_id' | 'done_at'>, me: string) =>
  (c.user_id === me || c.partner_id === me) && monthKey(new Date(c.done_at)) === monthKey();

export async function undoCompletion(ctx: Ctx, c: Pick<Completion, 'id'> & { task_name?: string }) {
  try {
    await ctx.api.undo(c.id);
    ctx.toast({ text: c.task_name ? `${c.task_name} ongedaan gemaakt` : 'Ongedaan gemaakt' });
  } catch (e) {
    ctx.toast({ text: errMsg(e), error: true });
  }
  await ctx.reload();
}
