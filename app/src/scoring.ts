// Dezelfde puntenberekening als in de database (compute_task_state), voor de demo.
import type { BoardTask, Household, Task } from './types';

export interface DemoCompletion {
  id: string;
  task_id: string | null;
  custom_name?: string;
  user_id: string;
  partner_id: string | null;
  done_at: string;
  quantity: number;
  points: number;
  factor: number;
  consumes: string | null;
}

const DAY = 86400000;

export function computeState(t: Task & { max_per_day?: number | null; requires_within_hours?: number | null },
  all: DemoCompletion[], h: Household, now = Date.now()): Omit<BoardTask, keyof Task> & { consumes: string | null } {
  const mine = all.filter((c) => c.task_id === t.id).sort((a, b) => +new Date(b.done_at) - +new Date(a.done_at));
  const last = mine[0];
  const s = {
    points: t.base_points, factor: 1, status: 'available' as BoardTask['status'],
    last_done_at: last?.done_at ?? null, last_user: last?.user_id ?? null,
    unlock_at: null as string | null, consumes: null as string | null,
  };
  if (t.kind === 'interval' && last && t.peak_days) {
    const f = (now - +new Date(last.done_at)) / DAY / t.peak_days;
    if (f < h.lock_fraction && !t.never_lock) {
      s.status = 'locked'; s.points = 0; s.factor = 0;
      s.unlock_at = new Date(+new Date(last.done_at) + h.lock_fraction * t.peak_days * DAY).toISOString();
    } else {
      const m = Math.max(t.never_lock ? 1 : 0, Math.min(h.cap, h.cap * f));
      s.factor = Math.round(m * 100) / 100;
      s.points = Math.round(t.base_points * m);
      s.status = f >= 1 ? 'peak' : h.cap * f > 1 ? 'overdue' : 'available';
    }
  }
  if (t.requires_task_id && s.status !== 'locked') {
    const within = (t.requires_within_hours ?? 12) * 3600000;
    const used = new Set(all.map((c) => c.consumes).filter(Boolean));
    const pre = all
      .filter((c) => c.task_id === t.requires_task_id && now - +new Date(c.done_at) <= within && !used.has(c.id))
      .sort((a, b) => +new Date(a.done_at) - +new Date(b.done_at))[0];
    if (pre) s.consumes = pre.id; else s.status = 'waiting';
  }
  return s;
}
