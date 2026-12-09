import { useState } from 'preact/hooks';
import type { BoardTask } from '../types';
import { type Ctx, canUndo, errMsg, nameOf, otherOf, undoCompletion } from '../ctx';
import { ago, nlNum, until } from '../format';
import { IconCheck } from '../icons';
import { UndoButton } from './UndoButton';

export function Sheet({ onClose, children, label }: { onClose: () => void; children: preact.ComponentChildren; label: string }) {
  return (
    <>
      <div class="scrim" onClick={onClose} />
      <div class="sheet" role="dialog" aria-modal="true" aria-label={label}>
        <div class="grabber" />
        {children}
      </div>
    </>
  );
}

export function TaskSheet({ ctx, task, onClose }: { ctx: Ctx; task: BoardTask; onClose: () => void }) {
  const { snap, api } = ctx;
  const [qty, setQty] = useState(1);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [together, setTogether] = useState(false);
  const h = snap.household;
  const other = otherOf(snap, ctx.me);
  const perUnit = task.kind === 'per_unit';
  const full = task.points * (perUnit ? qty : 1);
  const total = together ? Math.ceil(full / 2) : full;
  const req = task.requires_task_id ? snap.board.find((t) => t.id === task.requires_task_id) : undefined;
  // Jouw laatste afvinking van deze taak, als die nog terug kan.
  const last = snap.feed.find((c) => c.task_id === task.id);
  const lastUndo = last && canUndo(last, ctx.me) ? last : undefined;

  let meta = task.last_done_at ? `Laatst door ${nameOf(snap, task.last_user)}, ${ago(task.last_done_at)}` : 'Nog nooit gedaan';
  if (task.kind === 'interval' && task.peak_days) meta += ` · piek na ${task.peak_days} ${task.peak_days === 1 ? 'dag' : 'dagen'}`;

  let badge: preact.ComponentChildren = null;
  let sub = '';
  if (task.kind === 'interval' && task.peak_days) {
    const max = Math.round(task.base_points * h.cap);
    sub = `${task.base_points} basispunten · piek ${max}`;
    if (task.status === 'peak') badge = <span class="badge peak">×{nlNum(task.factor)} · op de piek</span>;
    else if (task.factor > 1.04 && task.last_done_at) {
      const daysToPeak = Math.max(1, Math.ceil(task.peak_days - (Date.now() - +new Date(task.last_done_at)) / 86400000));
      badge = <span class="badge">×{nlNum(task.factor)} · piek over {daysToPeak} {daysToPeak === 1 ? 'dag' : 'dagen'}</span>;
    }
  }

  let blocked = '';
  if (task.status === 'locked') blocked = `Op slot · ${until(task.unlock_at)}`;
  if (task.status === 'waiting') blocked = req ? `Eerst: ${req.name.toLowerCase()}` : 'Nog niet beschikbaar';
  if (task.status === 'maxed') blocked = 'Vandaag al gedaan';

  async function done() {
    setBusy(true);
    try {
      const c = await api.complete(task.id, qty, together);
      navigator.vibrate?.(25);
      onClose();
      ctx.toast({
        points: c.points,
        text: (perUnit && qty > 1 ? `${task.name} · ${qty} ${task.unit_label ?? 'keer'}${task.unit_label === 'mand' ? 'en' : ''}` : task.name) + (together ? ' · samen' : ''),
        action: { label: 'Ongedaan maken', run: () => undoCompletion(ctx, { id: c.id, task_name: task.name }) },
      });
      await ctx.reload();
    } catch (e) {
      setErr(errMsg(e));
      await ctx.reload();
    } finally { setBusy(false); }
  }

  return (
    <Sheet onClose={onClose} label={task.name}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {task.room && <span class="label">{task.room}</span>}
        <h1 style={{ fontSize: 26, fontWeight: 700, lineHeight: 1.15 }}>{task.name}</h1>
        <span class="muted" style={{ fontSize: 14 }}>{meta}</span>
      </div>

      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 14, background: 'var(--card)', border: '1px solid var(--line)', borderRadius: 16, padding: '14px 16px' }}>
        <span class="num" style={{ fontSize: 76, lineHeight: 0.9, color: blocked ? 'var(--faint)' : undefined }}>+{blocked && task.status === 'locked' ? 0 : total}</span>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingBottom: 4 }}>
          {badge && <span style={{ alignSelf: 'flex-start' }}>{badge}</span>}
          {sub && <span class="muted small">{sub}</span>}
          {perUnit && <span class="muted small">{task.points} per {task.unit_label ?? 'keer'}</span>}
          {together && !blocked && <span class="muted small">elk · {full} samen gedeeld</span>}
        </div>
      </div>

      {perUnit && !blocked && (
        <div class="stepper" role="group" aria-label={`Aantal ${task.unit_label ?? 'keer'}`}>
          <button type="button" aria-label="Minder" onClick={() => setQty((q) => Math.max(1, q - 1))}>−</button>
          <span class="num" aria-live="polite">{qty}</span>
          <button type="button" aria-label="Meer" onClick={() => setQty((q) => Math.min(99, q + 1))}>+</button>
          <span class="muted">{task.unit_label === 'mand' ? (qty === 1 ? 'mand' : 'manden') : task.unit_label}</span>
        </div>
      )}

      {task.done_definition.length > 0 && (
        <fieldset style={{ border: 0, margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
          <legend class="label" style={{ marginBottom: 8, padding: 0 }}>Klaar als…</legend>
          {task.done_definition.map((d) => <label class="check" key={d}><input type="checkbox" />{d}</label>)}
        </fieldset>
      )}

      {other && !blocked && (
        <div class="seg" role="group" aria-label="Wie deed het">
          <button type="button" class={!together ? 'on' : ''} aria-pressed={!together} onClick={() => setTogether(false)}>Alleen</button>
          <button type="button" class={together ? 'on' : ''} aria-pressed={together} onClick={() => setTogether(true)}>Samen met {other.display_name}</button>
        </div>
      )}

      {err && <span class="err-text">{err}</span>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
        <button class="btn" disabled={!!blocked || busy} onClick={done}>
          {!blocked && <IconCheck />}
          {blocked || (busy ? 'Even…' : `Gedaan · +${total}${together ? ' elk' : ''}`)}
        </button>
        {lastUndo && (
          <UndoButton block
            label={`Laatste keer ongedaan maken · −${lastUndo.points}${lastUndo.partner_id ? ' elk' : ''}`}
            confirm="Tik nog eens om ongedaan te maken"
            onUndo={async () => { await undoCompletion(ctx, { id: lastUndo.id, task_name: task.name }); onClose(); }} />
        )}
        <button class="btn text" onClick={onClose}>Sluiten</button>
      </div>
    </Sheet>
  );
}
