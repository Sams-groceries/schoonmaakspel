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
// Geen extra rechten: de migratie geeft zelf de juiste rechten (zoals in een nieuw Supabase-project).
await db.exec(`revoke all on all functions in schema public from public;
  grant execute on function public.my_household(), public.is_locked(uuid), public.board(), public.standings(),
    public.create_household(text, timestamptz), public.join_household(text, text),
    public.complete_task(uuid, int, boolean), public.undo_completion(uuid),
    public.vote_lock(), public.propose_change(text, uuid, jsonb, text),
    public.decide_proposal(uuid, boolean), public.withdraw_proposal(uuid), public.rotate_widget_key()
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

console.log('Huishouden');
const [h] = await as(SAM, `select * from create_household('Sam', '2027-01-01T00:00:00+01')`);
ok(h.join_code.length === 6, `join code ${h.join_code}`);
await as(ISA, `select * from join_household($1, 'Isabel')`, [h.join_code.toLowerCase()]);
ok((await su('select count(*)::int n from members'))[0].n === 2, 'Isabel is lid');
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

console.log('Regels, vergrendelen, voorstellen');
const raam = b['Ramen lappen (binnen)'].id;
const [p1] = await as(SAM, `select * from propose_change('update_task', $1, '{"base_points": 15}')`, [raam]);
ok(p1.status === 'applied', 'inrichtfase: wijziging direct doorgevoerd');
ok((await su('select base_points from tasks where id = $1', [raam]))[0].base_points === 15, 'ramen nu 15');
ok(!!(await asErr(SAM, `update tasks set base_points = 99 where id = $1 returning id`, [raam])) || (await su('select base_points from tasks where id = $1', [raam]))[0].base_points === 15, 'direct tabel wijzigen kan niet');
let [hh] = await as(SAM, 'select * from vote_lock()');
ok(hh.locked_at && new Date(hh.locked_at) > new Date(), 'na 1 stem nog niet vergrendeld');
[hh] = await as(ISA, 'select * from vote_lock()');
ok(new Date(hh.locked_at) <= new Date(), 'na 2 stemmen vergrendeld');
const [p2] = await as(SAM, `select * from propose_change('update_task', $1, '{"base_points": 18}', 'rotklus')`, [raam]);
ok(p2.status === 'open', 'na vergrendelen: voorstel staat open');
ok((await su('select base_points from tasks where id = $1', [raam]))[0].base_points === 15, 'nog niet doorgevoerd');
ok(!!(await asErr(SAM, 'select * from decide_proposal($1, true)', [p2.id])), 'Sam kan eigen voorstel niet goedkeuren');
ok(!!(await asErr(EVE, 'select * from decide_proposal($1, true)', [p2.id])), 'buitenstaander kan niet beslissen');
const [p2b] = await as(ISA, 'select * from decide_proposal($1, true)', [p2.id]);
ok(p2b.status === 'accepted' && (await su('select base_points from tasks where id = $1', [raam]))[0].base_points === 18, 'Isabel akkoord → 18');
const [p3] = await as(ISA, `select * from propose_change('update_rules', null, '{"cap": 3}')`);
await as(SAM, 'select * from decide_proposal($1, false)', [p3.id]);
ok((await su('select cap from households where id = $1', [h.id]))[0].cap == 2, 'afgewezen regelwijziging niet doorgevoerd');
const [p4] = await as(ISA, `select * from propose_change('add_task', null, '{"name":"Balkon vegen","kind":"interval","base_points":4,"peak_days":28,"done_definition":["Vegen","Plantenbak netjes"]}')`);
await as(SAM, 'select * from decide_proposal($1, true)', [p4.id]);
b = await board(SAM);
ok(b['Balkon vegen'] && b['Balkon vegen'].done_definition.length === 2, 'nieuwe taak toegevoegd na akkoord');
const [p5] = await as(SAM, `select * from propose_change('remove_task', $1, '{}')`, [b['Vensterbanken afnemen'].id]);
await as(ISA, 'select * from decide_proposal($1, true)', [p5.id]);
b = await board(SAM);
ok(!b['Vensterbanken afnemen'], 'taak verwijderd na akkoord');
const pastPoints = (await su('select sum(points)::int s from completions'))[0].s;
ok(pastPoints > 0, `verdiende punten blijven staan (${pastPoints})`);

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

console.log('Meldingen-abonnementen');
await as(SAM, `insert into push_subscriptions (user_id, endpoint, p256dh, auth) values ($1, 'https://push.example/sam', 'k', 'a')`, [SAM]);
ok(!!(await asErr(SAM, `insert into push_subscriptions (user_id, endpoint, p256dh, auth) values ($1, 'https://push.example/x', 'k', 'a')`, [ISA])), 'kan geen abonnement voor de ander aanmaken');
ok((await as(ISA, 'select * from push_subscriptions')).length === 0, 'Isabel ziet Sams abonnement niet');
ok(!!(await asErr(SAM, 'select * from app_secrets')), 'app_secrets onbereikbaar voor de app');

console.log(fails ? `\n${fails} test(s) mislukt` : '\nAlles groen');
process.exit(fails ? 1 : 0);
