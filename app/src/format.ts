const DAY = 86400000;

export const nlNum = (n: number, d = 1) => n.toFixed(d).replace('.', ',').replace(/,0$/, '');

export function ago(iso: string | null, now = Date.now()): string {
  if (!iso) return 'nog nooit gedaan';
  const ms = now - +new Date(iso);
  const min = Math.round(ms / 60000);
  if (min < 2) return 'net';
  if (min < 60) return `${min} min geleden`;
  const h = Math.round(ms / 3600000);
  if (h < 24 && new Date(iso).toDateString() === new Date(now).toDateString()) return `${h} uur geleden`;
  const d = Math.floor(ms / DAY);
  if (d <= 1) return 'gisteren';
  return `${d} dagen geleden`;
}

export function until(iso: string | null, now = Date.now()): string {
  if (!iso) return '';
  const ms = +new Date(iso) - now;
  if (ms <= 0) return 'zo';
  if (ms < DAY) return `nog ${Math.max(1, Math.round(ms / 3600000))} u`;
  return `nog ${Math.ceil(ms / DAY)} d`;
}

export function clock(iso: string, now = Date.now()): string {
  const d = new Date(iso);
  const t = d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
  const days = Math.floor((new Date(now).setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / DAY);
  if (days === 0) return `vandaag ${t}`;
  if (days === 1) return `gisteren ${t}`;
  if (days < 7) return `${d.toLocaleDateString('nl-NL', { weekday: 'short' })} ${t}`;
  return d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' });
}

export const monthKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;

export const monthName = (key: string) => {
  const s = new Date(key + 'T12:00:00').toLocaleDateString('nl-NL', { month: 'long' });
  return s.charAt(0).toUpperCase() + s.slice(1);
};

export const daysLeftInMonth = (now = new Date()) =>
  new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate();

export const shortDate = (iso: string) => new Date(iso).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' });
