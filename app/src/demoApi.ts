// Demo: alles in het geheugen, zelfde regels als de echte database.
import { computeState, type DemoCompletion } from './scoring';
import type { Api, BoardTask, Completion, Household, Member, Proposal, ProposalKind, Snapshot, Standing, Task } from './types';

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
  const base = { unit_label: null, max_units: null, requires_task_id: null, active: true, requires_within_hours: null, max_per_day: null };
  const tasks: DTask[] = rows.map(([name, room, pts, peak, dod], i) => ({
    ...base, id: uid(), name, room, kind: 'interval', base_points: pts, peak_days: peak, done_definition: dod, sort: (i + 1) * 10,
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
    lock_fraction: 0.25, cap: 2, locked_at: '2027-01-01T00:00:00+01:00', lock_votes: [],
  };
  private members: Member[] = [
    { user_id: SAM, household_id: 'demo', display_name: 'Sam', color: '#2F5DA8' },
    { user_id: ISA, household_id: 'demo', display_name: 'Isabel', color: '#B4501C' },
  ];
  private tasks = seedTasks();
  private completions: DemoCompletion[] = [];
  private proposals: Proposal[] = [];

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
  }

  private emit() { this.listeners.forEach((l) => l()); }
  private hh() { return this.household; }
  private taskState(t: DTask) { return computeState(t, this.completions, this.hh()); }

  userId() { return this.me; }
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
    const name = (id: string) => this.tasks.find((t) => t.id === id);
    const feed: Completion[] = [...this.completions].sort((a, b) => +new Date(b.done_at) - +new Date(a.done_at)).slice(0, 40)
      .map((c) => ({ id: c.id, task_id: c.task_id, user_id: c.user_id, partner_id: c.partner_id, done_at: c.done_at, quantity: c.quantity, points: c.points, task_name: name(c.task_id)?.name ?? '?', unit_label: name(c.task_id)?.unit_label ?? null }));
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
      proposals: [...this.proposals].sort((a, b) => b.created_at.localeCompare(a.created_at)),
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

  private locked() { return !!this.household.locked_at && +new Date(this.household.locked_at) <= Date.now(); }

  private apply(p: Proposal) {
    const d = p.payload as Record<string, any>;
    if (p.kind === 'update_task') Object.assign(this.tasks.find((t) => t.id === p.task_id)!, d);
    if (p.kind === 'add_task') this.tasks.push({
      id: uid(), name: d.name, room: d.room ?? '', kind: d.kind ?? 'interval', base_points: d.base_points, peak_days: d.peak_days ?? null,
      done_definition: d.done_definition ?? [], unit_label: d.unit_label ?? null, max_units: null, requires_task_id: null,
      sort: 1000, active: true, requires_within_hours: null, max_per_day: null,
    });
    if (p.kind === 'remove_task') this.tasks.find((t) => t.id === p.task_id)!.active = false;
    if (p.kind === 'update_rules') Object.assign(this.household, d);
  }

  async propose(kind: ProposalKind, taskId: string | null, payload: Record<string, unknown>, reason?: string) {
    const p: Proposal = {
      id: uid(), proposed_by: this.me, kind, task_id: taskId, task_name: this.tasks.find((t) => t.id === taskId)?.name ?? null,
      payload, reason: reason?.trim() || null, status: 'open', decided_by: null, decided_at: null, created_at: new Date().toISOString(),
    };
    if (!this.locked()) { this.apply(p); p.status = 'applied'; p.decided_by = this.me; p.decided_at = p.created_at; }
    this.proposals.push(p);
    this.emit();
    return p;
  }

  async decide(id: string, accept: boolean) {
    const p = this.proposals.find((x) => x.id === id)!;
    if (p.proposed_by === this.me) throw new Error('De ander moet akkoord geven');
    if (accept) this.apply(p);
    p.status = accept ? 'accepted' : 'rejected'; p.decided_by = this.me; p.decided_at = new Date().toISOString();
    this.emit();
  }

  async withdraw(id: string) {
    const p = this.proposals.find((x) => x.id === id && x.proposed_by === this.me && x.status === 'open');
    if (!p) throw new Error('Voorstel niet gevonden');
    p.status = 'withdrawn'; this.emit();
  }

  async voteLock() {
    const v = new Set(this.household.lock_votes); v.add(this.me);
    this.household.lock_votes = [...v];
    if (v.size >= 2) this.household.locked_at = new Date().toISOString();
    this.emit();
  }

  async rotateWidgetKey() {}
  widgetBase() { return null; }

  subscribe(cb: () => void) { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; }

  push = {
    state: async () => 'unsupported' as const,
    enable: async () => { throw new Error('In de demo staan meldingen uit'); },
  };
}
