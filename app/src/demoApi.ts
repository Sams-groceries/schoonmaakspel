// Demo: alles in het geheugen, zelfde regels als de echte database.
import { computeState, type DemoCompletion } from './scoring';
import type { Api, BoardTask, Change, ChangeKind, Completion, Household, LogRow, Member, Snapshot, Standing, Task } from './types';

type DTask = Task & { active: boolean; requires_within_hours: number | null; max_per_day: number | null };

const SAM = 'demo-sam';
const ISA = 'demo-isabel';
const uid = () => crypto.randomUUID();
const ago = (days: number) => new Date(Date.now() - days * 86400000).toISOString();

function seedTasks(): DTask[] {
  const rows: [string, string, number, number, string[]][] = [
    ['Badkamer schoonmaken', 'Badkamer', 20, 21, ['Wastafel en kraan', 'Spiegel', 'Douchewanden en -glas', 'Doucheputje', 'Vloer gedweild', 'Schone handdoeken']],
    ['Toilet schoonmaken', 'Toilet', 6, 10, ['Pot binnen en buiten', 'Bril', 'Fonteintje', 'Vloer rond de pot']],
    ['Douche ontkalken', 'Badkamer', 8, 60, ['Kalk weg van wanden, kraan en douchekop', 'Afvoer loopt goed door']],
    ['Keuken grondig', 'Keuken', 15, 14, ['Aanrecht leeg en afgenomen', 'Kookplaat ontvet', 'Spoelbak en kraan', 'Kastfronten vlekvrij']],
    ['Koelkast uitmesten', 'Keuken', 10, 60, ['Alles over de datum weg', 'Planken en laden afgenomen']],
    ['Magnetron schoonmaken', 'Keuken', 3, 28, ['Binnenkant en draaiplateau schoon']],
    ['Oven schoonmaken', 'Keuken', 12, 180, ['Binnenkant ontvet', 'Roosters en bakplaat schoon']],
    ['Afzuigkap ontvetten', 'Keuken', 5, 180, ['Filter ontvet of vervangen', 'Kap afgenomen']],
    ['Prullenbak schoonmaken', 'Keuken', 4, 60, ['Bak uitgespoeld en droog', 'Nieuwe zak erin']],
    ['Stof afnemen', 'Hele huis', 6, 28, ['Kasten', 'Tv-meubel', 'Tafels', 'Lampen']],
    ['Vensterbanken afnemen', 'Hele huis', 2, 28, []],
    ['Ramen lappen (binnen)', 'Hele huis', 12, 120, ['Alle ramen aan de binnenkant, streeploos']],
    ['Plinten, deuren & knoppen', 'Hele huis', 6, 120, ['Plinten', 'Deuren en deurklinken', 'Lichtknoppen']],
    ['Bank ontharen', 'Woonkamer', 4, 28, ['Kattenhaar van bank en kussens']],
    ['Bed verschonen', 'Slaapkamer', 6, 28, ['Schoon beddengoed erop', 'Oude in de was']],
    ['Opruimrondje', 'Hele huis', 3, 6, ['Alles terug op zijn plek', 'Tafels en aanrecht leeg']],
    ['Wasmachine onderhoud', 'Was', 5, 120, ['Filter en rubber schoon', 'Leeg kookwasje gedraaid']],
    ['Kattenbak scheppen', 'Katten', 1, 2, []],
    ['Kattenbak verschonen', 'Katten', 8, 28, ['Bak leeg', 'Uitgewassen en droog', 'Nieuwe korrels']],
    ['Voerautomaat & waterbak', 'Katten', 4, 28, ['Uit elkaar en afgewassen', 'Weer gevuld']],
    ['Afval wegbrengen', 'Huishouden', 2, 6, ['Rest, plastic, papier en glas weg']],
    ['Robot onderhouden', 'Huishouden', 3, 14, ['Vuilwater geleegd', 'Schoon water bijgevuld', 'Borstels vrij van haar']],
  ];
  const base = { never_lock: false, unit_label: null, max_units: null, requires_task_id: null, active: true, requires_within_hours: null, max_per_day: null };
  const tasks: DTask[] = rows.map(([name, room, pts, peak, dod], i) => ({
    ...base, never_lock: name === 'Afval wegbrengen', id: uid(), name, room, kind: 'interval', base_points: pts, peak_days: peak, done_definition: dod, sort: (i + 1) * 10,
  }));
  const draai: DTask = { ...base, id: uid(), name: 'Was draaien', room: 'Was', kind: 'event', base_points: 1, peak_days: null, done_definition: [], sort: 300 };
  tasks.push(draai,
    { ...base, id: uid(), name: 'Was ophangen', room: 'Was', kind: 'event', base_points: 4, peak_days: null, done_definition: ['Hele was opgehangen of in de droger'], requires_task_id: draai.id, requires_within_hours: 12, sort: 310 },
    { ...base, id: uid(), name: 'Opvouwen & opruimen', room: 'Was', kind: 'per_unit', base_points: 4, peak_days: null, unit_label: 'mand', done_definition: ['Alles opgevouwen', 'In de kast'], sort: 320 });
  return tasks;
}

export class DemoApi implements Api {
  readonly demo = true;
  private me = SAM;
  private listeners = new Set<() => void>();
  private household: Household = {
    id: 'demo', name: 'Thuis', join_code: 'DEMO42', timezone: 'Europe/Amsterdam',
    lock_fraction: 0.25, cap: 2, season_start: '2026-11-01',
  };
  private members: Member[] = [
    { user_id: SAM, household_id: 'demo', display_name: 'Sam', color: '#2F5DA8' },
    { user_id: ISA, household_id: 'demo', display_name: 'Isabel', color: '#B4501C' },
  ];
  private tasks = seedTasks();
  private completions: DemoCompletion[] = [];
  private changes: Change[] = [];

  constructor() {
    const by = (n: string) => this.tasks.find((t) => t.name === n)!.id;
    const hist: [string, string, number, number][] = [
      ['Badkamer schoonmaken', ISA, 14, 20], ['Keuken grondig', SAM, 6, 15], ['Kattenbak verschonen', ISA, 16, 8],
      ['Ramen lappen (binnen)', SAM, 41, 12], ['Toilet schoonmaken', ISA, 5, 6], ['Stof afnemen', SAM, 4, 6],
      ['Bed verschonen', ISA, 2, 6], ['Vensterbanken afnemen', SAM, 1, 2], ['Kattenbak scheppen', ISA, 0.3, 1],
      ['Opruimrondje', SAM, 1, 3], ['Afval wegbrengen', ISA, 2.5, 2], ['Bank ontharen', SAM, 9, 5],
      ['Magnetron schoonmaken', ISA, 12, 3], ['Robot onderhouden', SAM, 8, 3], ['Voerautomaat & waterbak', ISA, 10, 4],
      ['Oven schoonmaken', ISA, 20, 19], ['Opvouwen & opruimen', SAM, 1.2, 8], ['Was draaien', ISA, 0.09, 1],
    ];
    for (const [n, u, d, p] of hist) {
      this.completions.push({ id: uid(), task_id: by(n), user_id: u, partner_id: null, done_at: ago(d), quantity: n.startsWith('Opvouwen') ? 2 : 1, points: p, factor: 1, consumes: null });
    }
    this.seedLastMonth();
  }

  // Een hele vorige maand, met een spannende laatste week, zodat je de Wrapped kunt bekijken.
  private seedLastMonth() {
    const n = new Date(), y = n.getFullYear(), m = n.getMonth();
    const last = new Date(y, m, 0).getDate();
    const start = +new Date(y, m - 1, 1), end = +new Date(y, m, 1);
    this.completions = this.completions.filter((c) => +new Date(c.done_at) < start || +new Date(c.done_at) >= end);
    const add = (day: number, h: number, u: string, name: string, points: number, o: { factor?: number; q?: number; duo?: boolean; custom?: boolean } = {}) => {
      this.completions.push({
        id: uid(), task_id: o.custom ? null : this.tasks.find((t) => t.name === name)!.id, custom_name: o.custom ? name : undefined,
        user_id: u, partner_id: o.duo ? (u === SAM ? ISA : SAM) : null, done_at: new Date(y, m - 1, day, Math.floor(h), Math.round((h % 1) * 60)).toISOString(),
        quantity: o.q ?? 1, points, factor: o.factor ?? 1, consumes: null,
      });
    };
    add(1, 10.5, ISA, 'Toilet schoonmaken', 6); add(1, 19, SAM, 'Afval wegbrengen', 2); add(2, 20.2, SAM, 'Kattenbak scheppen', 1);
    add(3, 18.5, ISA, 'Was draaien', 1); add(3, 20.7, ISA, 'Was ophangen', 4); add(4, 21, SAM, 'Kattenbak scheppen', 1);
    add(5, 19.3, SAM, 'Opvouwen & opruimen', 8, { q: 2 }); add(6, 11, SAM, 'Kattenbak scheppen', 1); add(7, 10, SAM, 'Keuken grondig', 15);
    add(7, 11.5, ISA, 'Stof afnemen', 6); add(7, 14, ISA, 'Bed verschonen', 6); add(7, 15, SAM, 'Opruimrondje', 3); add(8, 20, SAM, 'Kattenbak scheppen', 1);
    add(9, 18, ISA, 'Was draaien', 1); add(9, 21, ISA, 'Was ophangen', 4); add(11, 19, SAM, 'Afval wegbrengen', 3); add(12, 20, SAM, 'Kattenbak scheppen', 2);
    add(13, 12, ISA, 'Toilet schoonmaken', 7); add(14, 13, ISA, 'Koelkast uitmesten', 10); add(14, 15, SAM, 'Bank ontharen', 4, { duo: true });
    add(16, 7.6, ISA, 'Kattenkots opgeruimd', 5, { custom: true }); add(17, 20, SAM, 'Kattenbak scheppen', 2); add(18, 18.4, ISA, 'Was draaien', 1);
    add(18, 21, ISA, 'Was ophangen', 4); add(20, 19, SAM, 'Robot onderhouden', 4); add(21, 16, ISA, 'Opvouwen & opruimen', 8, { q: 2 });
    add(last - 5, 20, SAM, 'Kattenbak scheppen', 2);
    // Eindsprint van Sam, en het antwoord van Isabel
    add(last - 2, 10, SAM, 'Keuken grondig', 24, { factor: 1.6 }); add(last - 2, 11.5, SAM, 'Toilet schoonmaken', 9, { factor: 1.5 }); add(last - 2, 14, SAM, 'Opruimrondje', 5);
    add(last - 1, 13.3, ISA, 'Badkamer schoonmaken', 32, { factor: 1.6 }); add(last - 1, 20, SAM, 'Afval wegbrengen', 4);
  }

  private emit() { this.listeners.forEach((l) => l()); }
  private hh() { return this.household; }
  private taskState(t: DTask) { return computeState(t, this.completions, this.hh()); }

  userId() { return this.me; }
  async checkLogin() { return 'in' as const; }
  async reachable() { return true; }
  onAuthChange() { /* demo: altijd ingelogd */ }
  async signIn() {}
  async signUp() {}
  async signOut() {}
  async hasHousehold() { return true; }
  async createHousehold() {}
  async joinHousehold() {}
  switchUser() { this.me = this.me === SAM ? ISA : SAM; this.emit(); }

  async load(): Promise<Snapshot> {
    const board: BoardTask[] = this.tasks.filter((t) => t.active).map((t) => {
      const { consumes: _c, ...s } = this.taskState(t);
      return { ...t, ...s };
    }).sort((a, b) => a.sort - b.sort);
    const name = (id: string | null) => this.tasks.find((t) => t.id === id);
    const feed: Completion[] = [...this.completions].sort((a, b) => +new Date(b.done_at) - +new Date(a.done_at)).slice(0, 300)
      .map((c) => ({ id: c.id, task_id: c.task_id, user_id: c.user_id, partner_id: c.partner_id, done_at: c.done_at, quantity: c.quantity, points: c.points, task_name: c.custom_name ?? name(c.task_id)?.name ?? '?', unit_label: name(c.task_id)?.unit_label ?? null }));
    const map = new Map<string, Standing>();
    for (const c of this.completions) {
      const d = new Date(c.done_at);
      const month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
      for (const who of [c.user_id, c.partner_id]) {
        if (!who) continue;
        const k = month + who;
        const s = map.get(k) ?? { month, user_id: who, points: 0, tasks: 0 };
        s.points += c.points; s.tasks += 1; map.set(k, s);
      }
    }
    return {
      household: { ...this.household }, members: this.members, board, feed,
      standings: [...map.values()].sort((a, b) => b.month.localeCompare(a.month)),
      changes: [...this.changes].reverse(),
    };
  }

  async complete(taskId: string, quantity: number, together: boolean): Promise<Completion> {
    const t = this.tasks.find((x) => x.id === taskId)!;
    const s = this.taskState(t);
    if (s.status === 'locked') throw new Error('Deze taak staat nog op slot');
    if (s.status === 'waiting') throw new Error('Hiervoor moet eerst een was gedraaid zijn');
    const qty = t.kind === 'per_unit' ? Math.max(1, Math.min(quantity, 99)) : 1;
    const partner = together ? this.members.find((m) => m.user_id !== this.me)?.user_id ?? null : null;
    const pts = partner ? Math.ceil((s.points * qty) / 2) : s.points * qty;
    const c: DemoCompletion = { id: uid(), task_id: t.id, user_id: this.me, partner_id: partner, done_at: new Date().toISOString(), quantity: qty, points: pts, factor: s.factor, consumes: s.consumes };
    this.completions.push(c);
    this.emit();
    return { ...c, task_name: t.name, unit_label: t.unit_label };
  }

  async completeCustom(name: string, points: number, together: boolean): Promise<Completion> {
    const nm = name.trim().replace(/\s+/g, ' ');
    if (!nm) throw new Error('Vul in wat je hebt gedaan');
    if (!(points >= 1)) throw new Error('Kies minstens 1 punt');
    const partner = together ? this.members.find((m) => m.user_id !== this.me)?.user_id ?? null : null;
    const c: DemoCompletion = { id: uid(), task_id: null, custom_name: nm, user_id: this.me, partner_id: partner, done_at: new Date().toISOString(), quantity: 1, points: partner ? Math.ceil(points / 2) : points, factor: 1, consumes: null };
    this.completions.push(c);
    this.emit();
    return { ...c, task_name: nm, unit_label: null };
  }

  async monthLog(month: string): Promise<LogRow[]> {
    const p = (n: number) => String(n).padStart(2, '0');
    return this.completions.map((c) => {
      const d = new Date(c.done_at), t = this.tasks.find((x) => x.id === c.task_id);
      return {
        id: c.id, task_id: c.task_id, name: c.custom_name ?? t?.name ?? 'Klus', room: t?.room ?? '', custom: !c.task_id, user_id: c.user_id, partner_id: c.partner_id,
        at: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:00`,
        quantity: c.quantity, unit_label: t?.unit_label ?? null, points: c.points, factor: c.factor,
      };
    }).filter((r) => r.at.slice(0, 7) === month.slice(0, 7)).sort((a, b) => a.at.localeCompare(b.at));
  }

  async undo(id: string) {
    const i = this.completions.findIndex((c) => c.id === id);
    if (i < 0) throw new Error('Deze afvinking bestaat niet meer');
    const c = this.completions[i];
    if (c.user_id !== this.me && c.partner_id !== this.me) throw new Error('Je kunt alleen je eigen afvinkingen ongedaan maken');
    const d = new Date(c.done_at), n = new Date();
    if (d.getFullYear() !== n.getFullYear() || d.getMonth() !== n.getMonth()) throw new Error('Die maand is al afgesloten');
    if (this.completions.some((x) => x.consumes === id)) throw new Error('Deze was is al opgehangen. Maak eerst het ophangen ongedaan');
    this.completions.splice(i, 1);
    this.emit();
  }

  async change(kind: ChangeKind, taskId: string | null, payload: Record<string, unknown>) {
    const d = payload as Record<string, any>;
    const task = this.tasks.find((t) => t.id === taskId);
    const old = (kind === 'update_rules' ? this.household : task ?? {}) as Record<string, unknown>;
    const previous = kind === 'remove_task' ? { base_points: task?.base_points } : Object.fromEntries(Object.keys(d).filter((k) => k in old).map((k) => [k, old[k]]));
    this.changes.push({ id: uid(), proposed_by: this.me, kind, task_id: taskId, label: task?.name ?? d.name ?? null, payload, previous, created_at: new Date().toISOString() });
    if (kind === 'update_task') Object.assign(task!, d);
    if (kind === 'add_task') this.tasks.push({
      id: uid(), name: d.name, room: d.room ?? '', kind: d.kind ?? 'interval', base_points: d.base_points, peak_days: d.peak_days ?? null, never_lock: !!d.never_lock,
      done_definition: d.done_definition ?? [], unit_label: d.unit_label ?? null, max_units: null, requires_task_id: null,
      sort: 1000, active: true, requires_within_hours: null, max_per_day: null,
    });
    if (kind === 'remove_task') task!.active = false;
    if (kind === 'update_rules') Object.assign(this.household, d);
    this.emit();
  }

  async rotateWidgetKey() {}
  widgetBase() { return null; }

  subscribe(cb: () => void) { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; }

  push = {
    state: async () => 'unsupported' as const,
    enable: async () => { throw new Error('In de demo staan meldingen uit'); },
  };
  account = {
    passkeySupported: () => false,
    passkeySignIn: async () => {},
    passkeyAdd: async () => {},
    passkeys: async () => [],
    passkeyRemove: async () => {},
    email: async () => '',
    setPassword: async () => {},
  };
}
