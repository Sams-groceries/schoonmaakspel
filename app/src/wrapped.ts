// Wrapped: van een maand afvinkingen naar een verhaal. Alleen feiten die in de data staan;
// de zinnen kiezen we op vaste regels, met per maand een andere formulering.
import type { LogRow, Member } from './types';
import { monthName } from './format';

export interface WrappedInput {
  month: string; // YYYY-MM-01
  members: Member[];
  log: LogRow[];
  board: { name: string; base_points: number }[];
  seasonStart: string; // YYYY-MM-DD
  wins: Record<string, number>; // gewonnen maanden t/m deze maand
}

export interface RacePoint { day: number; a: number; b: number }

export type Slide =
  | { kind: 'cover'; month: string; year: string; jobs: number; points: number; line: string }
  | { kind: 'biggest'; who: Member | null; task: string; points: number; line: string }
  | { kind: 'day'; day: string; jobs: number; points: number; split: { who: Member; points: number }[]; line: string }
  | { kind: 'favourites'; items: { who: Member; name: string; count: number }[] }
  | { kind: 'rhythm'; items: { who: Member; big: string; line: string }[] }
  | { kind: 'custom'; items: { who: string; name: string; points: number }[]; more: number }
  | { kind: 'together'; count: number; points: number; line: string }
  | { kind: 'race'; points: RacePoint[]; days: number; line: string; extra: string }
  | { kind: 'final'; sentences: string[] }
  | { kind: 'result'; winner: Member | null; score: { who: Member; points: number; jobs: number }[]; margin: number; line: string; season: string };

const DAY = 86400000;
const PHRASE: Record<string, string> = {
  'badkamer schoonmaken': 'de badkamer', 'toilet schoonmaken': 'de wc', 'douche ontkalken': 'het ontkalken van de douche',
  'keuken grondig': 'de hele keuken', 'koelkast uitmesten': 'de koelkast', 'magnetron schoonmaken': 'de magnetron',
  'oven schoonmaken': 'de oven', 'afzuigkap ontvetten': 'de afzuigkap', 'prullenbak schoonmaken': 'de prullenbak',
  'stof afnemen': 'het stof', 'vensterbanken afnemen': 'de vensterbanken', 'ramen lappen (binnen)': 'de ramen',
  'plinten, deuren & knoppen': 'de plinten en deuren', 'bank ontharen': 'het ontharen van de bank', 'bed verschonen': 'het bed',
  'opruimrondje': 'een opruimrondje', 'wasmachine onderhoud': 'de wasmachine', 'kattenbak scheppen': 'de kattenbak',
  'kattenbak verschonen': 'een schone kattenbak', 'voerautomaat & waterbak': 'de voerautomaat', 'afval wegbrengen': 'het afval',
  'robot onderhouden': 'de robot', 'was draaien': 'een was', 'was ophangen': 'het ophangen van de was', 'opvouwen & opruimen': 'de vouwwas',
};
/** "Badkamer schoonmaken" → "de badkamer"; een eigen naam komt tussen aanhalingstekens. */
export const phrase = (r: { name: string }) => PHRASE[r.name.trim().toLowerCase()] ?? `“${r.name}”`;

const t = (iso: string) => +new Date(iso);
const klus = (n: number) => `${n} ${n === 1 ? 'klus' : 'klussen'}`;
const pnt = (n: number) => `${n} ${n === 1 ? 'punt' : 'punten'}`;
const cap = (s: string) => s.replace(/^(“?)(.)/, (_, q, c) => q + c.toUpperCase());
const weekday = (iso: string) => new Date(iso).toLocaleDateString('nl-NL', { weekday: 'long' });
const longDay = (iso: string) => new Date(iso).toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' });
const dayMonth = (iso: string) => new Date(iso).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' });
const dayOf = (iso: string) => iso.slice(0, 10);

function picker(seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return <T,>(opts: T[], salt: number): T => opts[(Math.imul(h ^ salt, 2654435761) >>> 16) % opts.length];
}

const involves = (r: LogRow, id: string) => r.user_id === id || r.partner_id === id;

export function buildWrapped(input: WrappedInput): Slide[] {
  const { month, board } = input;
  const log = [...input.log].sort((x, y) => t(x.at) - t(y.at));
  const [a, b] = input.members;
  if (!log.length || !a) return [];
  const pick = picker(month);
  const who = (id: string | null) => input.members.find((m) => m.user_id === id) ?? null;
  const names = (r: LogRow) => r.partner_id ? `${who(r.user_id)?.display_name} en ${who(r.partner_id)?.display_name}` : who(r.user_id)?.display_name ?? 'Iemand';
  const gain = (r: LogRow) => r.points * (r.partner_id ? 2 : 1);
  const name = monthName(month);
  const daysInMonth = new Date(+month.slice(0, 4), +month.slice(5, 7), 0).getDate();
  const total = log.reduce((s, r) => s + gain(r), 0);
  const slides: Slide[] = [];

  slides.push({
    kind: 'cover', month: name, year: month.slice(0, 4), jobs: log.length, points: total,
    line: log.length < 5 ? 'Een rustige maand. Dit gebeurde er wel.' : pick(['Dit was jullie maand, van de eerste klus tot de eindstrijd.', 'Eén huis, twee spelers. Zo ging het.', 'Van de eerste klus tot de laatste avond.'], 1),
  });

  // Grootste klus
  const big = log.reduce((m, r) => (r.points > m.points ? r : m));
  const tied = [...new Set(log.filter((r) => r !== big && r.points === big.points && r.name !== big.name).map(phrase))];
  const tie = !tied.length ? '' : tied.length === 1 ? ` Gedeelde eerste plek: ${tied[0]} leverde evenveel op.`
    : ` Gedeelde eerste plek met ${tied.slice(0, Math.min(tied.length, 3) - 1).join(', ')} en ${tied[Math.min(tied.length, 3) - 1]}.`;
  slides.push({
    kind: 'biggest', who: big.partner_id ? null : who(big.user_id), task: big.name, points: big.points,
    line: `${cap(names(big))}, ${longDay(big.at)}.${big.partner_id ? ' Samen gedaan, dus elk de helft.' : big.factor >= 1.5 ? ' Lang blijven liggen, dus extra veel waard.' : ''}${tie}`,
  });

  // Drukste dag
  const byDay = new Map<string, LogRow[]>();
  for (const r of log) byDay.set(dayOf(r.at), [...(byDay.get(dayOf(r.at)) ?? []), r]);
  const sum = (rows: LogRow[]) => rows.reduce((s, r) => s + gain(r), 0);
  const of = (rows: LogRow[], id: string) => rows.filter((r) => involves(r, id)).reduce((s, r) => s + r.points, 0);
  const top = [...byDay.values()].reduce((m, d) => (d.length > m.length || (d.length === m.length && sum(d) > sum(m)) ? d : m));
  if (byDay.size > 2 && top.length >= 3) {
    const split = input.members.map((m) => ({ who: m, points: of(top, m.user_id) }));
    const solo = split.filter((s) => s.points > 0);
    slides.push({
      kind: 'day', day: longDay(top[0].at), jobs: top.length, points: sum(top), split,
      line: solo.length === 1 ? `Allemaal ${solo[0].who.display_name}.` : split[0].points === split[1]?.points ? 'Allebei precies evenveel punten.' : `${[...split].sort((x, y) => y.points - x.points)[0].who.display_name} haalde de meeste punten.`,
    });
  }

  // Favoriete taak
  const fav = input.members.flatMap((m) => {
    const c = new Map<string, { n: number; p: number }>();
    for (const r of log) if (involves(r, m.user_id) && !r.custom) { const x = c.get(r.name) ?? { n: 0, p: 0 }; c.set(r.name, { n: x.n + 1, p: x.p + r.points }); }
    const best = [...c.entries()].sort((x, y) => y[1].n - x[1].n || y[1].p - x[1].p)[0];
    return best && best[1].n >= 2 ? [{ who: m, name: best[0], count: best[1].n }] : [];
  });
  if (fav.length) slides.push({ kind: 'favourites', items: fav });

  // Vaste momenten: alleen als er echt een patroon is
  const rhythm = input.members.flatMap((m) => {
    const rows = log.filter((r) => involves(r, m.user_id));
    if (rows.length < 6) return [];
    const most = (key: (r: LogRow) => string) => {
      const c = new Map<string, number>();
      for (const r of rows) c.set(key(r), (c.get(key(r)) ?? 0) + 1);
      return [...c.entries()].sort((x, y) => y[1] - x[1])[0];
    };
    const [wd, nd] = most((r) => weekday(r.at));
    const [part, np] = most((r) => { const h = new Date(r.at).getHours(); return h < 6 ? '’s nachts' : h < 12 ? '’s ochtends' : h < 18 ? '’s middags' : '’s avonds'; });
    if (nd >= 3 && nd / rows.length >= 0.35) return [{ who: m, big: cap(wd), line: `${nd} van de ${klus(rows.length)} op ${wd}` }];
    if (np / rows.length >= 0.5) return [{ who: m, big: part, line: `${np} van de ${rows.length} klussen` }];
    return [];
  });
  if (rhythm.length) slides.push({ kind: 'rhythm', items: rhythm });

  // Losse klussen
  const custom = log.filter((r) => r.custom).sort((x, y) => y.points - x.points);
  if (custom.length) slides.push({ kind: 'custom', items: custom.slice(0, 4).map((r) => ({ who: names(r), name: r.name, points: r.points })), more: Math.max(0, custom.length - 4) });

  // Samen
  const duo = log.filter((r) => r.partner_id);
  if (duo.length) {
    const best = duo.reduce((m, r) => (r.points > m.points ? r : m));
    slides.push({ kind: 'together', count: duo.length, points: duo.reduce((s, r) => s + r.points, 0), line: duo.length === 1 ? `${cap(phrase(best))}, op ${longDay(best.at)}.` : `Met als grootste ${phrase(best)}, op ${longDay(best.at)}.` });
  }

  if (!b) return slides;

  // ─── De strijd ────────────────────────────────────────────────────────────
  // Stand na elke afvinking
  let sa = 0, sb = 0;
  const steps = log.map((r) => {
    if (involves(r, a.user_id)) sa += r.points;
    if (involves(r, b.user_id)) sb += r.points;
    return { r, a: sa, b: sb };
  });
  const leaderAt = (s: { a: number; b: number }) => (s.a === s.b ? null : s.a > s.b ? a : b);
  const other = (m: Member) => (m.user_id === a.user_id ? b : a);
  const scoreOf = (s: { a: number; b: number }, m: Member) => (m.user_id === a.user_id ? s.a : s.b);
  const end = steps[steps.length - 1];
  const winner = leaderAt(end);
  const margin = Math.abs(end.a - end.b);

  let last: Member | null = null, switches = 0;
  for (const s of steps) { const l = leaderAt(s); if (l && last && l !== last) switches++; if (l) last = l; }
  // Laatste keer dat de winnaar op kop kwam
  let took: (typeof steps)[number] | null = null;
  if (winner) steps.forEach((s, i) => { if (leaderAt(s) === winner && (i === 0 || leaderAt(steps[i - 1]) !== winner)) took = s; });
  const tookLead = took as (typeof steps)[number] | null;

  if (byDay.size > 2) {
    const race: RacePoint[] = [{ day: 0, a: 0, b: 0 }];
    for (let d = 1; d <= daysInMonth; d++) {
      const s = [...steps].reverse().find((x) => +x.r.at.slice(8, 10) <= d);
      race.push({ day: d, a: s?.a ?? 0, b: s?.b ?? 0 });
    }
    const line = switches === 0
      ? (winner ? `${winner.display_name} ${tookLead && tookLead !== steps[0] ? `kwam op ${dayMonth(tookLead.r.at)} op kop` : 'nam meteen de leiding'} en gaf die niet meer weg.` : 'Tot op het laatst zat er bijna niets tussen.')
      : switches === 1 ? 'De leiding wisselde één keer.' : `De leiding wisselde ${switches} keer.`;
    const deficit = winner ? steps.reduce((m, s) => { const d = scoreOf(s, other(winner)) - scoreOf(s, winner); return d > m.d ? { d, s } : m; }, { d: 0, s: end }) : null;
    const far = steps.reduce((m, s) => (Math.abs(s.a - s.b) > Math.abs(m.a - m.b) ? s : m));
    const farLead = leaderAt(far);
    const extra = winner && deficit && deficit.d >= 8
      ? `${winner.display_name} stond op ${dayMonth(deficit.s.r.at)} nog ${pnt(deficit.d)} achter.`
      : farLead ? `Grootste voorsprong: ${farLead.display_name}, ${pnt(Math.abs(far.a - far.b))} op ${dayMonth(far.r.at)}.` : '';
    slides.push({ kind: 'race', points: race, days: daysInMonth, line, extra });
  }

  // ─── De laatste week ──────────────────────────────────────────────────────
  const from = +new Date(+month.slice(0, 4), +month.slice(5, 7) - 1, daysInMonth - 6);
  const before = [...steps].reverse().find((s) => t(s.r.at) < from) ?? null;
  const week = steps.filter((s) => t(s.r.at) >= from);
  const S: string[] = [];
  if (before) {
    const l = leaderAt(before), m0 = Math.abs(before.a - before.b);
    S.push(l ? `Een week voor het einde stond ${l.display_name} ${pnt(m0)} voor.` : 'Een week voor het einde stond het precies gelijk.');
  }
  if (!week.length) {
    S.push('Daarna bleef het stil: in de laatste week vinkte niemand meer iets af.');
  } else {
    // Eindsprint: de meeste punten van één persoon binnen één dag
    type Burst = { who: Member; rows: LogRow[]; points: number };
    let burst: Burst | null = null;
    for (const m of [a, b]) {
      const rows = week.map((s) => s.r).filter((r) => r.user_id === m.user_id && !r.partner_id);
      rows.forEach((r0, i) => {
        const run = rows.slice(i).filter((r) => t(r.at) - t(r0.at) <= 0.7 * DAY);
        const p = run.reduce((s, r) => s + r.points, 0);
        if (run.length >= 2 && p >= 8 && (!burst || p > burst.points)) burst = { who: m, rows: run, points: p };
      });
    }
    let sprint = burst as Burst | null;
    let answer: LogRow | null = null;
    if (sprint) {
      const x = sprint, y = other(x.who);
      const after = week.map((s) => s.r).filter((r) => r.user_id === y.user_id && !r.partner_id && t(r.at) > t(x.rows[0].at));
      const best = after.length ? after.reduce((m, r) => (r.points > m.points ? r : m)) : null;
      S.push(pick([
        `${x.who.display_name} zette ${weekday(x.rows[0].at)} de eindsprint in: ${klus(x.rows.length)}, ${pnt(x.points)}.`,
        `Op ${weekday(x.rows[0].at)} ging ${x.who.display_name} ineens los: ${klus(x.rows.length)}, goed voor ${pnt(x.points)}.`,
      ], 2));
      if (!best) {
        S.push(`${y.display_name} zette daar niets meer tegenover.`);
      } else if (best.points >= 15) {
        answer = best;
        const soon = t(best.at) - t(x.rows[x.rows.length - 1].at) <= DAY;
        S.push(soon
          ? `Maar ${y.display_name} ging daar tegenin en deed meteen een grote taak: ${phrase(best)} (+${best.points})!`
          : `Maar ${y.display_name} sloeg ${weekday(best.at)} terug met een grote taak: ${phrase(best)} (+${best.points}).`);
      } else {
        const p = after.reduce((s, r) => s + r.points, 0);
        S.push(after.length === 1
          ? `${y.display_name} antwoordde met ${phrase(best)} (+${best.points}).`
          : `${y.display_name} antwoordde met ${klus(after.length)}, samen ${pnt(p)}.`);
      }
    } else {
      const pa = of(week.map((s) => s.r), a.user_id), pb = of(week.map((s) => s.r), b.user_id);
      S.push(!pa || !pb
        ? `De punten in de laatste week kwamen alleen nog van ${(pa ? a : b).display_name}: ${pa || pb}.`
        : `In de laatste week haalde ${a.display_name} nog ${pnt(pa)} en ${b.display_name} ${pnt(pb)}.`);
    }
    // Wat deed dat met de stand?
    if (!winner) {
      S.push('En toen stond het gelijk. Precies gelijk.');
    } else if (tookLead && before && t(tookLead.r.at) >= from) {
      S.push(answer && tookLead.r.id === answer.id
        ? `Daarmee kwam ${winner.display_name} op kop, en daar bleef het bij.`
        : `Met ${phrase(tookLead.r)} kwam ${winner.display_name} ${weekday(tookLead.r.at)} op kop, en daar bleef het bij.`);
    } else if (before) {
      const m0 = Math.abs(before.a - before.b);
      S.push(margin < m0 ? `De voorsprong van ${winner.display_name} slonk van ${m0} naar ${margin}, maar hield stand.`
        : margin > m0 ? `${winner.display_name} liep uit van ${m0} naar ${pnt(margin)}.`
        : `Het verschil bleef ${pnt(margin)}.`);
    }
  }
  slides.push({ kind: 'final', sentences: S });

  // ─── Uitslag ──────────────────────────────────────────────────────────────
  const flip = winner ? [...board].filter((x) => x.base_points > margin).sort((x, y) => x.base_points - y.base_points)[0] : null;
  const proef = month < input.seasonStart;
  slides.push({
    kind: 'result', winner, margin,
    score: [a, b].map((m) => ({ who: m, points: scoreOf(end, m), jobs: log.filter((r) => involves(r, m.user_id)).length })),
    line: !winner ? 'Gelijkspel. Dat verzin je niet.'
      : flip ? `${pnt(margin)} verschil. Eén keer “${flip.name}” (${flip.base_points}) had het omgedraaid.`
      : `${pnt(margin)} verschil. Daar was niet meer tegenop te poetsen.`,
    season: proef ? `Dit was een proefmaand. Vanaf ${monthName(input.seasonStart).toLowerCase()} telt het echt.`
      : `Gewonnen maanden: ${input.members.map((m) => `${m.display_name} ${input.wins[m.user_id] ?? 0}`).join(' · ')}`,
  });
  return slides;
}
