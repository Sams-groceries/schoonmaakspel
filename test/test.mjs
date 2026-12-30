import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';

const db = new PGlite();
const SAM = '00000000-0000-0000-0000-00000000000a';
const ISA = '00000000-0000-0000-0000-00000000000b';
const EVE = '00000000-0000-0000-0000-00000000000c';

// Minimale nabootsing van Supabase: auth-schema, rollen, auth.uid().
await db.exec(`
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin;
  grant usage on schema public to anon, authenticated;
  grant usage on schema auth to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
  insert into auth.users values ('${SAM}'), ('${ISA}'), ('${EVE}');
`);
await db.exec(fs.readFileSync(new URL('../supabase/migrations/0001_schoonmaakspel.sql', import.meta.url), 'utf8'));
await db.exec(fs.readFileSync(new URL('../supabase/migrations/0002_ongedaan_maken.sql', import.meta.url), 'utf8'));

// Een huishouden zoals het nu live staat: gemaakt vóór 0003, met een taak die al gedaan is en een open voorstel.
const OLD = '00000000-0000-0000-0000-0000000000dd';
await db.exec(`insert into auth.users values ('${OLD}'); select set_config('request.jwt.claim.sub', '${OLD}', false);
  select create_household('Oud', '2027-01-01T00:00:00+01');
  select complete_task((select id from tasks where name = 'Afval wegbrengen'));
  select complete_task((select id from tasks where name = 'Toilet schoonmaken'));
  insert into proposals (household_id, proposed_by, kind, task_id, payload) select household_id, '${OLD}', 'update_task', id, '{"base_points": 9}' from tasks where name = 'Oven schoonmaken';`);
await db.exec(fs.readFileSync(new URL('../supabase/migrations/0003_vrij_aanpassen_losse_klus_wrapped.sql', import.meta.url), 'utf8'));
// Geen extra rechten: de migratie geeft zelf de juiste rechten (zoals in een nieuw Supabase-project).
await db.exec(`revoke all on all functions in schema public from public;
  grant execute on function public.my_household(), public.standings(), public.join_household(text, text),
    public.complete_task(uuid, int, boolean), public.undo_completion(uuid),
    public.propose_change(text, uuid, jsonb, text), public.rotate_widget_key()
    to authenticated;`);

let fails = 0;
const ok = (cond, msg) => { console.log((cond ? '  ✓ ' : '  ✗ ') + msg); if (!cond) fails++; };

async function as(user, sql, params = []) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${user}', false); set role authenticated;`);
  try { return (await db.query(sql, params)).rows; }
  finally { await db.exec('reset role;'); }
}
async function asErr(user, sql, params = []) {
  try { await as(user, sql, params); return null; } catch (e) { return e.message; }
}
const su = async (sql, params = []) => (await db.query(sql, params)).rows;
const board = async (u) => Object.fromEntries((await as(u, 'select * from board()')).map(r => [r.name, r]));

console.log('Overgang van een bestaand huishouden');
const oldH = (await as(OLD, 'select * from households'))[0];
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
ok(ymd(oldH.season_start) === '2027-01-01' && oldH.locked_at === null, 'eerste echte maand blijft januari, niets meer vergrendeld');
let ob = await board(OLD);
ok(ob['Afval wegbrengen'].never_lock && ob['Afval wegbrengen'].status === 'available' && ob['Afval wegbrengen'].points === 2, 'afval net gedaan: toch open, 2 punten');
ok(ob['Toilet schoonmaken'].status === 'locked', 'andere taken gaan nog gewoon op slot');
ok(ob['Oven schoonmaken'].base_points === 12 && (await as(OLD, 'select * from proposals'))[0].status === 'withdrawn', 'open voorstel is vervallen, niet stiekem doorgevoerd');
ok((await as(OLD, 'select * from completions')).length === 2, 'afvinkingen staan er nog');

console.log('Huishouden');
const [h] = await as(SAM, `select * from create_household('Sam')`);
ok(h.join_code.length === 6, `join code ${h.join_code}`);
await as(ISA, `select * from join_household($1, 'Isabel')`, [h.join_code.toLowerCase()]);
ok((await su('select count(*)::int n from members where household_id = $1', [h.id]))[0].n === 2, 'Isabel is lid');
const [eve] = await as(EVE, `select * from create_household('Eve')`);
ok(!!(await asErr(EVE, `select * from join_household($1, 'Eve2')`, [h.join_code])), 'derde persoon kan niet joinen');

console.log('Bord');
let b = await board(SAM);
ok(Object.keys(b).length === 25, `25 taken (${Object.keys(b).length})`);
ok(b['Badkamer schoonmaken'].points === 20 && b['Badkamer schoonmaken'].status === 'available', 'badkamer nieuw = 20, beschikbaar');
ok(b['Was ophangen'].status === 'waiting', 'ophangen wacht op draaien');
ok((await as(EVE, 'select * from board()')).length === 25 && (await as(EVE, 'select * from tasks')).every(t => t.household_id === eve.id), 'Eve ziet alleen haar eigen taken');
ok((await as(SAM, 'select * from tasks')).every(t => t.household_id === h.id), 'Sam ziet alleen eigen taken (RLS)');

console.log('Afvinken & dynamische punten');
const bad = b['Badkamer schoonmaken'].id;
const [c1] = await as(SAM, 'select * from complete_task($1)', [bad]);
ok(c1.points === 20, 'Sam badkamer +20');
b = await board(SAM);
ok(b['Badkamer schoonmaken'].status === 'locked' && b['Badkamer schoonmaken'].points === 0, 'badkamer nu op slot');
const unlockDays = (new Date(b['Badkamer schoonmaken'].unlock_at) - new Date(c1.done_at)) / 86400000;
ok(Math.abs(unlockDays - 5.25) < 0.01, `ontgrendelt na 25% van 21 dagen = 5,25 dag (${unlockDays})`);
ok(!!(await asErr(ISA, 'select * from complete_task($1)', [bad])), 'Isabel kan badkamer op slot niet afvinken');
const at = async (days) => { await su(`update completions set done_at = now() - (${days} * interval '1 day') where id = $1`, [c1.id]); return (await board(ISA))['Badkamer schoonmaken']; };
let x = await at(5);  ok(x.status === 'locked', 'dag 5: nog op slot');
x = await at(6);      ok(x.status === 'available' && x.points === 11, `dag 6: ${x.points} punten`);
x = await at(10.5);   ok(x.points === 20, `dag 10,5 (halverwege): basis ${x.points}`);
x = await at(14);     ok(x.status === 'overdue' && x.points === 27 && Number(x.factor) === 1.33, `dag 14: te laat, ${x.points} punten ×${x.factor}`);
x = await at(21);     ok(x.status === 'peak' && x.points === 40, `dag 21: piek ${x.points}`);
x = await at(100);    ok(x.status === 'peak' && x.points === 40, `dag 100: blijft ${x.points}`);
const wc = (await board(ISA))['Toilet schoonmaken'];
ok(wc.peak_days === 10, 'wc: piek na 10 dagen');
await x; await at(6);
b = await board(ISA);

console.log('Was-keten');
const draai = b['Was draaien'].id, hang = b['Was ophangen'].id, vouw = b['Opvouwen & opruimen'].id;
ok(!!(await asErr(ISA, 'select * from complete_task($1)', [hang])), 'ophangen zonder draaien kan niet');
const [d1] = await as(SAM, 'select * from complete_task($1)', [draai]);
ok(d1.points === 1, 'Sam draait +1');
b = await board(ISA);
ok(b['Was ophangen'].status === 'available', 'ophangen nu beschikbaar');
const [o1] = await as(ISA, 'select * from complete_task($1)', [hang]);
ok(o1.points === 4 && o1.consumes_completion_id === d1.id, 'Isabel hangt op +4 (koppelt aan die was)');
ok(!!(await asErr(SAM, 'select * from complete_task($1)', [hang])), 'tweede keer ophangen kan niet');
await as(SAM, 'select * from complete_task($1)', [draai]);
await as(SAM, 'select * from complete_task($1)', [draai]);
ok(!(await asErr(SAM, 'select * from complete_task($1)', [draai])) && !(await asErr(SAM, 'select * from complete_task($1)', [draai])), 'geen max op draaien (5x op een dag kan)');
await as(ISA, 'select * from complete_task($1)', [hang]);
await as(ISA, 'select * from complete_task($1)', [hang]);
const [o2] = await as(SAM, 'select * from complete_task($1)', [hang]);
const [o3] = await as(ISA, 'select * from complete_task($1)', [hang]);
ok(o2.consumes_completion_id !== o3.consumes_completion_id, 'elke was wordt maar één keer opgehangen');
const oldDraai = (await su(`select id from completions where task_id = $1 and id not in (select consumes_completion_id from completions where consumes_completion_id is not null)`, [draai]));
ok(oldDraai.length === 0, 'alle wassen opgehangen');
await su(`insert into completions (household_id, task_id, user_id, points, done_at) values ($1, $2, $3, 1, now() - interval '13 hours')`, [h.id, draai, SAM]);
ok(!!(await asErr(ISA, 'select * from complete_task($1)', [hang])), 'was van 13 uur geleden telt niet meer');

console.log('Per mand');
const [v1] = await as(ISA, 'select * from complete_task($1, 3)', [vouw]);
ok(v1.points === 12 && v1.quantity === 3, 'Isabel vouwt 3 manden = 12');
const [v2] = await as(ISA, 'select * from complete_task($1, 10)', [vouw]);
ok(v2.quantity === 10 && v2.points === 40, 'geen max op manden: 10 manden = 40');

console.log('Ongedaan maken');
ok(!!(await asErr(SAM, 'select undo_completion($1)', [v2.id])), 'Sam kan Isabels afvinking niet ongedaan maken');
ok(!!(await asErr(SAM, 'select undo_completion($1)', [d1.id])), 'opgehangen was kan niet ongedaan');
ok(!!(await asErr(EVE, 'select undo_completion($1)', [v2.id])), 'buitenstaander kan niets ongedaan maken');
const [{ undo_completion: u1 }] = await as(ISA, 'select undo_completion($1)', [v2.id]);
ok((await su('select count(*)::int n from completions where id = $1', [v2.id]))[0].n === 0, 'Isabel maakt eigen afvinking ongedaan');
const [log1] = await as(SAM, 'select * from undos where id = $1', [u1]);
ok(log1 && log1.task_name === 'Opvouwen & opruimen' && log1.points === 40 && log1.quantity === 10 && log1.undone_by === ISA && log1.done_by === ISA, 'logboek: wat, hoeveel en door wie');
ok((await as(EVE, 'select * from undos')).length === 0, 'Eve ziet het logboek van een ander huishouden niet');
ok(!!(await asErr(ISA, 'select undo_completion($1)', [v2.id])), 'twee keer ongedaan maken kan niet');
ok(!!(await asErr(ISA, `insert into completions (household_id, task_id, user_id, points) values ($1, $2, $3, 999)`, [h.id, vouw, ISA])), 'zelf punten invoegen kan niet (RLS)');

console.log('Samen');
const kk = b['Keuken grondig'].id;
const before = Object.fromEntries((await as(SAM, 'select * from standings()')).map(r => [r.user_id, Number(r.points)]));
const kState = (await board(SAM))['Keuken grondig'];
const [s1] = await as(SAM, 'select * from complete_task($1, 1, true)', [kk]);
ok(s1.partner_id === ISA && s1.points === Math.ceil(kState.points / 2), `samen keuken: ${kState.points} gedeeld = ${s1.points} elk`);
const after = Object.fromEntries((await as(ISA, 'select * from standings()')).map(r => [r.user_id, Number(r.points)]));
ok(after[SAM] - before[SAM] === s1.points && after[ISA] - before[ISA] === s1.points, 'stand: allebei de gedeelde punten');
ok((await board(ISA))['Keuken grondig'].status === 'locked', 'samen gedaan telt als één keer: nu op slot');
ok(!!(await asErr(EVE, 'select * from complete_task($1, 1, true)', [(await as(EVE, 'select * from board()'))[0].id])), 'samen kan niet zonder tweede lid');
const [s2] = await as(ISA, 'select * from complete_task($1, 3, true)', [vouw]);
ok(s2.points === 6 && s2.partner_id === SAM, `3 manden samen: 12 gedeeld = ${s2.points} elk`);
const [{ undo_completion: u2 }] = await as(ISA, 'select undo_completion($1)', [s1.id]);
ok((await su('select count(*)::int n from completions where id = $1', [s1.id]))[0].n === 0, 'Isabel (samen-partner) kan samen-afvinking ongedaan maken');
const [log2] = await as(SAM, 'select * from undos where id = $1', [u2]);
ok(log2.done_by === SAM && log2.partner_id === ISA && log2.undone_by === ISA, 'logboek: Sam deed het samen met Isabel, Isabel maakte ongedaan');
ok((await board(SAM))['Keuken grondig'].status !== 'locked', 'keuken weer open na ongedaan maken');

console.log('Ongedaan maken: hele maand');
const monthStart = "date_trunc('month', now() at time zone 'Europe/Amsterdam') at time zone 'Europe/Amsterdam'";
const koel = b['Koelkast uitmesten'].id;
const [k1] = await as(SAM, 'select * from complete_task($1)', [koel]);
await su(`update completions set done_at = greatest(now() - interval '3 hours', ${monthStart} + interval '1 minute') where id = $1`, [k1.id]);
ok((await board(SAM))['Koelkast uitmesten'].status === 'locked', 'koelkast op slot na afvinken');
await as(SAM, 'select undo_completion($1)', [k1.id]);
const kAfter = (await board(SAM))['Koelkast uitmesten'];
ok(kAfter.status === 'available' && kAfter.last_done_at === null && kAfter.points === 10, 'uren later ongedaan: koelkast weer open, 10 punten');
const magn = b['Magnetron schoonmaken'].id;
const [oud] = await su(`insert into completions (household_id, task_id, user_id, points, done_at) values ($1, $2, $3, 3, ${monthStart} - interval '1 minute') returning id`, [h.id, magn, SAM]);
const oudErr = await asErr(SAM, 'select undo_completion($1)', [oud.id]);
ok(!!oudErr && /afgesloten/.test(oudErr), 'vorige maand ligt vast');
const [d9] = await as(SAM, 'select * from complete_task($1)', [draai]);
const [o9] = await as(ISA, 'select * from complete_task($1)', [hang]);
ok(o9.consumes_completion_id === d9.id, 'nieuwe was gedraaid en opgehangen');
ok(/ophangen/.test(await asErr(SAM, 'select undo_completion($1)', [d9.id])), 'draaien kan niet terug zolang hij is opgehangen');
await as(ISA, 'select undo_completion($1)', [o9.id]);
ok((await board(SAM))['Was ophangen'].status === 'available', 'ophangen ongedaan: was hangt weer klaar');
await as(SAM, 'select undo_completion($1)', [d9.id]);
ok((await su('select count(*)::int n from completions where id = $1', [d9.id]))[0].n === 0, 'daarna kan draaien ook terug');

console.log('Stand');
const st = await as(SAM, 'select * from standings()');
const pts = Object.fromEntries(st.map(r => [r.user_id, Number(r.points)]));
ok(pts[SAM] > 0 && pts[ISA] > 0, `stand: Sam ${pts[SAM]}, Isabel ${pts[ISA]}`);

console.log('Instellingen: meteen geldig, met logboek');
const raam = b['Ramen lappen (binnen)'].id;
const [p1] = await as(SAM, `select * from propose_change('update_task', $1, '{"base_points": 15, "peak_days": 90}')`, [raam]);
ok(p1.status === 'applied' && p1.label === 'Ramen lappen (binnen)', 'wijziging direct doorgevoerd en gelogd');
ok(p1.previous.base_points === 12 && p1.previous.peak_days === 120 && Object.keys(p1.previous).length === 2, 'logboek bewaart de oude waarden (12 punten, 120 dagen)');
ok((await su('select base_points from tasks where id = $1', [raam]))[0].base_points === 15, 'ramen nu 15');
ok(!!(await asErr(SAM, `update tasks set base_points = 99 where id = $1 returning id`, [raam])), 'direct in de tabel wijzigen kan niet');
const [p2] = await as(ISA, `select * from propose_change('update_task', $1, '{"name": "Ramen binnen"}')`, [raam]);
ok(p2.label === 'Ramen lappen (binnen)' && p2.previous.name === 'Ramen lappen (binnen)', 'hernoemen: oude naam in logboek');
const [p3] = await as(ISA, `select * from propose_change('update_rules', null, '{"cap": 3}')`);
ok(Number(p3.previous.cap) === 2 && Number((await su('select cap from households where id = $1', [h.id]))[0].cap) === 3, 'spelregel meteen aangepast, ×2 → ×3 gelogd');
await as(ISA, `select * from propose_change('update_rules', null, '{"cap": 2}')`);
await as(ISA, `select * from propose_change('add_task', null, '{"name":"Balkon vegen","kind":"interval","base_points":4,"peak_days":28,"never_lock":true,"done_definition":["Vegen","Plantenbak netjes"]}')`);
b = await board(SAM);
ok(b['Balkon vegen']?.done_definition.length === 2 && b['Balkon vegen'].never_lock, 'nieuwe taak meteen op het bord, met vinkje');
await as(SAM, `select * from propose_change('remove_task', $1, '{}')`, [b['Vensterbanken afnemen'].id]);
b = await board(SAM);
ok(!b['Vensterbanken afnemen'], 'taak meteen verwijderd');
ok(!!(await asErr(EVE, `select * from propose_change('update_task', $1, '{"base_points": 1}')`, [raam])), 'buitenstaander kan niets aanpassen');
const lg = await as(ISA, 'select * from proposals order by created_at');
ok(lg.length === 6 && lg.every((x) => x.status === 'applied') && lg[0].proposed_by === SAM && lg[1].proposed_by === ISA, 'Isabel ziet het hele logboek, met wie het deed');
ok(!!(await asErr(SAM, 'delete from proposals')) && !!(await asErr(SAM, `update proposals set label = 'x'`)), 'logboek is niet aan te passen');
const pastPoints = (await su('select sum(points)::int s from completions'))[0].s;
ok(pastPoints > 0, `verdiende punten blijven staan (${pastPoints})`);

console.log('Nooit op slot');
const afval = b['Afval wegbrengen'].id;
ok(b['Afval wegbrengen'].never_lock, 'afval staat standaard op nooit op slot');
const [a1] = await as(SAM, 'select * from complete_task($1)', [afval]);
const [a2] = await as(ISA, 'select * from complete_task($1)', [afval]);
ok(a1.points === 2 && a2.points === 2, 'twee keer achter elkaar kan: 2 en 2 punten');
const atA = async (days) => { await su(`update completions set done_at = now() - (${days} * interval '1 day') where task_id = $1`, [afval]); return (await board(ISA))['Afval wegbrengen']; };
x = await atA(1);   ok(x.points === 2 && x.status === 'available' && Number(x.factor) === 1, `dag 1: minstens de basispunten (${x.points})`);
x = await atA(4.5); ok(x.points === 3 && x.status === 'overdue', `dag 4,5: loopt op (${x.points})`);
x = await atA(6);   ok(x.points === 4 && x.status === 'peak', `dag 6: piek ${x.points}`);
await as(SAM, `select * from propose_change('update_task', $1, '{"never_lock": false}')`, [afval]);
await as(SAM, 'select * from complete_task($1)', [afval]);
ok((await board(SAM))['Afval wegbrengen'].status === 'locked', 'vinkje uit: gaat weer op slot');
await as(SAM, `select * from propose_change('update_task', $1, '{"never_lock": true}')`, [afval]);
ok((await board(SAM))['Afval wegbrengen'].status === 'available', 'vinkje aan: meteen weer open');

console.log('Losse klus');
const ptsNow = async () => Object.fromEntries((await as(SAM, 'select * from standings()')).filter(r => ymd(r.month) === ymd(new Date(new Date().getFullYear(), new Date().getMonth(), 1))).map(r => [r.user_id, Number(r.points)]));
const l0 = await ptsNow();
const [l1] = await as(ISA, `select * from complete_custom('  Kattenkots   opgeruimd ', 5)`);
ok(l1.custom_name === 'Kattenkots opgeruimd' && l1.points === 5 && l1.task_id === null, 'eigen naam en 5 punten');
const [l2] = await as(SAM, `select * from complete_custom('Hele schuur leeggehaald', 750, true)`);
ok(l2.points === 375 && l2.partner_id === ISA, 'geen maximum, en samen delen werkt (750 → 375 elk)');
const l3 = await ptsNow();
ok(l3[ISA] - l0[ISA] === 380 && l3[SAM] - l0[SAM] === 375, 'telt mee in de stand');
ok(!!(await asErr(ISA, `select * from complete_custom('   ', 5)`)) && !!(await asErr(ISA, `select * from complete_custom('Iets', 0)`)) && !!(await asErr(ISA, `select * from complete_custom('Iets', -5)`)), 'zonder naam of met 0 of minder punten kan niet');
ok(!!(await asErr(SAM, 'select undo_completion($1)', [l1.id])), 'Sam kan Isabels losse klus niet ongedaan maken');
const [{ undo_completion: lu }] = await as(ISA, 'select undo_completion($1)', [l1.id]);
ok((await as(SAM, 'select task_name from undos where id = $1', [lu]))[0].task_name === 'Kattenkots opgeruimd', 'ongedaan maken: naam staat in het logboek');

console.log('Wrapped-data');
await su(`insert into completions (household_id, task_id, user_id, points, done_at) values
  ($1, $2, $3, 7, '2026-10-31 23:30+01'), ($1, $2, $3, 8, '2026-11-01 00:10+01'), ($1, null, $3, 9, '2026-11-30 23:50+01'), ($1, $2, $3, 6, '2026-12-01 00:05+01')`.replace('null, $3, 9', '$2, $3, 9'), [h.id, raam, SAM]);
const nov = (await as(ISA, `select * from month_log('2026-11-01')`)).filter((r) => r.name === 'Ramen binnen');
ok(nov.length === 2 && nov[0].points === 8 && nov[1].points === 9, 'precies de maand, in Nederlandse tijd');
const cur = await as(SAM, 'select * from month_log(now()::date)');
ok(cur.some((r) => r.custom && r.name === 'Hele schuur leeggehaald'), 'losse klussen zitten erin');
ok((await as(EVE, `select * from month_log('2026-11-01')`)).length === 0, 'Eve ziet alleen haar eigen maand');

console.log('Widget');
const key = (await su('select widget_key from households where id = $1', [h.id]))[0].widget_key;
ok(/^[0-9a-f]{64}$/.test(key), 'widgetsleutel van 64 tekens');
const w = (await su('select widget_data($1) w', [key]))[0].w;
const stNow = Object.fromEntries((await as(SAM, 'select * from standings()')).filter(r => r.month.toISOString().slice(0,7) === w.month).map(r => [r.user_id, Number(r.points)]));
ok(w.members.length === 2 && w.members[0].name === 'Sam' && w.members[1].name === 'Isabel', 'widget: Sam en Isabel in vaste volgorde');
ok(w.members[0].points === (stNow[SAM] ?? 0) && w.members[1].points === (stNow[ISA] ?? 0), `widget-stand klopt met de Stand (${w.members[0].points}–${w.members[1].points})`);
ok(w.top.length > 0 && w.top[0].points >= w.top[w.top.length - 1].points, `toptaken op punten (${w.top[0].name} +${w.top[0].points})`);
ok(typeof w.days_left === 'number' && w.days_left >= 0 && w.days_left <= 30, `dagen over: ${w.days_left}`);
ok((await su('select widget_data($1) w', ['fout']))[0].w === null, 'verkeerde sleutel geeft niets');
ok(!!(await asErr(SAM, 'select widget_data($1)', [key])), 'app kan widget_data niet zelf aanroepen');
const [nk] = await as(SAM, 'select rotate_widget_key() k');
ok(nk.k !== key && (await su('select widget_data($1) w', [key]))[0].w === null, 'nieuwe sleutel: oude link werkt niet meer');

console.log('Maandelijkse melding (0004)');
await db.exec(`create schema net; create table net.calls (url text, body jsonb);
  create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000)
    returns bigint language sql as $$ insert into net.calls values (url, body); select 7::bigint $$;
  create schema cron; create table cron.jobs (name text, schedule text, command text);
  create function cron.schedule(job_name text, schedule text, command text) returns bigint language sql as $$ insert into cron.jobs values ($1, $2, $3); select 1::bigint $$;`);
await db.exec(fs.readFileSync(new URL('../supabase/migrations/0004_wrapped_melding.sql', import.meta.url), 'utf8').replace(/create extension[^;]+;/g, ''));
ok((await su('select schedule from cron.jobs'))[0].schedule === '0 8,9 1 * *', 'staat gepland op de 1e van de maand');
await su('select send_wrapped_push(true, true)');
const call = (await su('select * from net.calls'))[0];
ok(call.body.type === 'wrapped' && call.body.dry === true && call.body.secret.length === 64 && call.url.endsWith('/functions/v1/notify'), 'roept notify aan met het geheim');
ok(!!(await asErr(SAM, 'select send_wrapped_push(true, true)')), 'app kan de maandmelding niet zelf versturen');

console.log('Meldingen-abonnementen');
await as(SAM, `insert into push_subscriptions (user_id, endpoint, p256dh, auth) values ($1, 'https://push.example/sam', 'k', 'a')`, [SAM]);
ok(!!(await asErr(SAM, `insert into push_subscriptions (user_id, endpoint, p256dh, auth) values ($1, 'https://push.example/x', 'k', 'a')`, [ISA])), 'kan geen abonnement voor de ander aanmaken');
ok((await as(ISA, 'select * from push_subscriptions')).length === 0, 'Isabel ziet Sams abonnement niet');
ok(!!(await asErr(SAM, 'select * from app_secrets')), 'app_secrets onbereikbaar voor de app');

console.log(fails ? `\n${fails} test(s) mislukt` : '\nAlles groen');
process.exit(fails ? 1 : 0);
