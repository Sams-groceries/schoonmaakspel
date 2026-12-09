import type { Api, BoardTask, Completion, Member, Snapshot } from './types';
import { monthKey } from './format';

export interface Ctx {
  api: Api;
  snap: Snapshot;
  me: string;
  reload: () => Promise<void>;
  toast: (t: ToastMsg) => void;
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

export const isLocked = (snap: Snapshot) => !!snap.household.locked_at && +new Date(snap.household.locked_at) <= Date.now();

export function monthScores(snap: Snapshot, key = monthKey()) {
  const s: Record<string, number> = {};
  for (const m of snap.members) s[m.user_id] = 0;
  for (const r of snap.standings) if (r.month.slice(0, 10) === key) s[r.user_id] = (s[r.user_id] ?? 0) + r.points;
  return s;
}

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
