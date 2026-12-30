// Controleert de zinnen van de Wrapped tegen maanden waarvan we de uitkomst weten.
import { build } from '../app/node_modules/esbuild/lib/main.js';
const { outputFiles } = await build({ entryPoints: [new URL('../app/src/wrapped.ts', import.meta.url).pathname], bundle: true, format: 'esm', write: false });
const { buildWrapped } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));

const S = { user_id: 's', display_name: 'Sam', color: '#2F5DA8' }, I = { user_id: 'i', display_name: 'Isabel', color: '#B4501C' };
let id = 0, fails = 0;
const row = (at, u, name, points, o = {}) => ({ id: String(++id), task_id: o.custom ? null : name, name, room: '', custom: !!o.custom, user_id: u, partner_id: o.duo ? (u === 's' ? 'i' : 's') : null, at: `2027-03-${at}:00`, quantity: 1, unit_label: null, points, factor: o.f ?? 1 });
const board = [{ name: 'Kattenbak scheppen', base_points: 1 }, { name: 'Opruimrondje', base_points: 3 }, { name: 'Toilet schoonmaken', base_points: 6 }, { name: 'Badkamer schoonmaken', base_points: 20 }];
const make = (log, o = {}) => buildWrapped({ month: '2027-03-01', members: o.members ?? [S, I], log, board, seasonStart: o.season ?? '2027-01-01', wins: { s: 1, i: 2 } });
const ok = (c, m) => { console.log((c ? '  ✓ ' : '  ✗ ') + m); if (!c) fails++; };
const get = (sl, k) => sl.find((x) => x.kind === k);
const show = (sl) => console.log('    ' + get(sl, 'final')?.sentences.join('\n    '), '\n    →', get(sl, 'result')?.line);

console.log('Sam sprint, Isabel slaat terug met de badkamer');
let sl = make([row('02T10:00', 's', 'Toilet schoonmaken', 6), row('10T10:00', 'i', 'Bed verschonen', 6), row('12T10:00', 'i', 'Stof afnemen', 6),
  row('28T10:00', 's', 'Keuken grondig', 15), row('28T12:00', 's', 'Opruimrondje', 3), row('29T09:00', 'i', 'Badkamer schoonmaken', 20)]);
show(sl);
let f = get(sl, 'final').sentences;
ok(f[0] === 'Een week voor het einde stond Isabel 6 punten voor.', 'beginstand laatste week');
ok(/Sam .*(eindsprint|ineens los).*2 klussen, .*18 punten/.test(f[1]), 'eindsprint van Sam: 2 klussen, 18 punten');
ok(f[2] === 'Maar Isabel ging daar tegenin en deed meteen een grote taak: de badkamer (+20)!', 'antwoord van Isabel');
ok(f[3] === 'Daarmee kwam Isabel op kop, en daar bleef het bij.', 'wisseling van de leiding');
let r = get(sl, 'result');
ok(r.winner === I && r.score[0].points === 24 && r.score[1].points === 32 && r.margin === 8, 'Isabel wint 32–24');
ok(r.line.includes('Badkamer schoonmaken') && r.season === 'Gewonnen maanden: Sam 1 · Isabel 2', 'verschil 8: alleen de badkamer had het omgedraaid');
ok(get(sl, 'race').line === 'De leiding wisselde 3 keer.', get(sl, 'race').line);
ok(get(sl, 'race').points.length === 32 && get(sl, 'race').points[31].b === 32, 'grafiek loopt van dag 0 t/m 31');

console.log('Voorsprong slinkt maar houdt stand');
sl = make([row('02T10:00', 's', 'Keuken grondig', 30), row('05T10:00', 'i', 'Stof afnemen', 6), row('06T10:00', 'i', 'Stof afnemen', 6),
  row('27T10:00', 'i', 'Toilet schoonmaken', 6), row('27T12:00', 'i', 'Bank ontharen', 4), row('30T10:00', 's', 'Afval wegbrengen', 2)]);
show(sl); f = get(sl, 'final').sentences;
ok(f.at(-1) === 'De voorsprong van Sam slonk van 18 naar 10, maar hield stand.', 'voorsprong slonk van 18 naar 10');
ok(f[2] === 'Sam antwoordde met het afval (+2).', 'klein antwoord heet geen grote taak');
ok(get(sl, 'race').line === 'Sam nam meteen de leiding en gaf die niet meer weg.', 'geen wisseling');

console.log('Gelijkspel');
sl = make([row('02T10:00', 's', 'Toilet schoonmaken', 6), row('15T10:00', 'i', 'Bank ontharen', 2), row('30T10:00', 'i', 'Bank ontharen', 4)]);
show(sl);
ok(get(sl, 'result').winner === null && get(sl, 'final').sentences.at(-1).startsWith('En toen stond het gelijk'), 'gelijkspel benoemd');

console.log('Stille laatste week, samen, losse klus, proefmaand');
sl = make([row('02T10:00', 's', 'Toilet schoonmaken', 6, { duo: true }), row('03T07:30', 'i', 'Kattenkots', 5, { custom: true }), row('04T10:00', 's', 'Afval wegbrengen', 2)], { season: '2027-04-01' });
show(sl);
ok(get(sl, 'final').sentences.at(-1).startsWith('Daarna bleef het stil'), 'stille week benoemd');
ok(get(sl, 'cover').points === 19, 'samen telt voor allebei in het totaal (6+6+5+2)');
ok(get(sl, 'together').count === 1 && get(sl, 'custom').items[0].who === 'Isabel', 'samen en losse klus');
ok(get(sl, 'result').season === 'Dit was een proefmaand. Vanaf april telt het echt.', 'proefmaand');

ok(!/Gedeelde/.test(get(sl, 'biggest').line), 'één grootste klus: geen gedeelde plek');
sl = make([row('02T10:00', 's', 'Oven schoonmaken', 12), row('04T10:00', 'i', 'Toilet schoonmaken', 12), row('05T10:00', 'i', 'Opvouwen & opruimen', 12)]);
ok(get(sl, 'biggest').line.endsWith('Gedeelde eerste plek met de wc en de vouwwas.'), get(sl, 'biggest').line);

console.log('Randgevallen');
ok(make([]).length === 0, 'lege maand: niets');
ok(make([row('31T23:59', 's', 'Afval wegbrengen', 2)]).at(-1).winner === S, 'één klus: gewoon een uitslag');
ok(make([row('02T10:00', 's', 'Toilet schoonmaken', 6)], { members: [S] }).length === 2, 'één speler: geen strijd');

// Willekeurige maanden: nooit een lege of kapotte zin, en cijfers die kloppen
let seed = 7; const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
const names = ['Badkamer schoonmaken', 'Toilet schoonmaken', 'Afval wegbrengen', 'Eigen taak', 'Was ophangen', 'Keuken grondig'];
let bad = 0;
for (let k = 0; k < 3000; k++) {
  const log = Array.from({ length: 1 + rnd(45) }, () => row(`${String(1 + rnd(31)).padStart(2, '0')}T${String(rnd(24)).padStart(2, '0')}:${String(rnd(60)).padStart(2, '0')}`, rnd(2) ? 's' : 'i', names[rnd(6)], 1 + rnd(40), { duo: rnd(8) === 0, custom: rnd(9) === 0, f: 1 + rnd(10) / 10 }));
  const x = make(log), txt = JSON.stringify(x), res = get(x, 'result');
  const sum = (u) => log.filter((q) => q.user_id === u || q.partner_id === u).reduce((q, z) => q + z.points, 0);
  const w = sum('s') === sum('i') ? null : sum('s') > sum('i') ? S : I;
  if (/undefined|NaN|null\b(?!,)/.test(txt.replace(/"(who|winner)":null/g, '')) || res.winner !== w || res.score[0].points !== sum('s') || res.score[1].points !== sum('i') || get(x, 'final').sentences.some((q) => q.length < 10)) { if (!bad) console.log(txt); bad++; }
}
ok(bad === 0, '3000 willekeurige maanden zonder kapotte zin of foute uitslag');
console.log(fails ? `\n${fails} mislukt` : '\nAlles groen');
process.exit(fails ? 1 : 0);
