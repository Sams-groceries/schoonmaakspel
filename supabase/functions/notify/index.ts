// Schoonmaakspel — meldingen via web push.
// GET  → { publicKey }            (de app heeft die nodig om meldingen aan te zetten)
// POST → { type, id }             type: completion | undo | change | test
// POST → { type: "wrapped", secret } door de planner in de database, op de 1e van de maand
// De VAPID-sleutels maakt deze functie zelf aan en bewaart ze in app_secrets.

import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

// Oude (service_role) of nieuwe (sb_secret_…) sleutel, wat Supabase ook meegeeft.
function serviceKey(): string {
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  try {
    const all = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}") as Record<string, string>;
    return all.default ?? Object.values(all)[0] ?? "";
  } catch {
    return "";
  }
}

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  serviceKey(),
  { auth: { persistSession: false } },
);

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

async function readKeys() {
  const { data } = await admin.from("app_secrets").select("key,value").in("key", ["vapid_public", "vapid_private"]);
  return Object.fromEntries((data ?? []).map((r) => [r.key, r.value])) as Record<string, string>;
}

async function vapidKeys() {
  let k = await readKeys();
  if (!k.vapid_public || !k.vapid_private) {
    const fresh = webpush.generateVAPIDKeys();
    await admin.from("app_secrets").upsert(
      [{ key: "vapid_public", value: fresh.publicKey }, { key: "vapid_private", value: fresh.privateKey }],
      { onConflict: "key", ignoreDuplicates: true },
    );
    k = await readKeys();
  }
  return { publicKey: k.vapid_public, privateKey: k.vapid_private };
}

// Wat er veranderde, met de oude waarde erbij: "Badkamer schoonmaken: 20 → 25 punten".
function describe(kind: string, d: Record<string, unknown>, old: Record<string, unknown>, label?: string) {
  const ft = (key: string, fmt: (v: unknown) => string, unit = "") =>
    `${old[key] !== undefined && old[key] !== null ? `${fmt(old[key])} → ` : ""}${fmt(d[key])}${unit}`;
  const str = (v: unknown) => String(v);
  const pct = (v: unknown) => `${Math.round(Number(v) * 100)}%`;
  const mul = (v: unknown) => `×${String(Number(v)).replace(".", ",")}`;
  const parts: string[] = [];
  if (kind === "add_task") return `Nieuwe taak: ${d.name} (${d.base_points} punten)`;
  if (kind === "remove_task") return `${label ?? "Taak"} verwijderd`;
  if ("name" in d) parts.push(`heet nu "${d.name}"`);
  if ("base_points" in d) parts.push(ft("base_points", str, " punten"));
  if ("peak_days" in d) parts.push(`piek na ${ft("peak_days", str, " dagen")}`);
  if ("never_lock" in d) parts.push(d.never_lock ? "gaat nooit meer op slot" : "gaat weer op slot");
  if ("room" in d) parts.push(`ruimte ${d.room || "leeg"}`);
  if ("unit_label" in d) parts.push(`per ${d.unit_label}`);
  if ("done_definition" in d) parts.push('"Klaar als" aangepast');
  if ("lock_fraction" in d) parts.push(`op slot: eerste ${ft("lock_fraction", pct)}`);
  if ("cap" in d) parts.push(`op de piek ${ft("cap", mul)}`);
  const what = parts.join(", ") || "aangepast";
  return kind === "update_rules" ? `Spelregels: ${what}` : `${label ?? "Taak"}: ${what}`;
}

// "Sam 42 – Isabel 37": de stand van deze maand.
async function scoreLine(householdId: string, members: { user_id: string; display_name: string }[]) {
  const { data: h } = await admin.from("households").select("timezone").eq("id", householdId).single();
  const tz = h?.timezone ?? "Europe/Amsterdam";
  const now = new Date();
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit" });
  const ym = fmt.format(now);
  const { data: recent } = await admin.from("completions").select("user_id, partner_id, points, done_at")
    .eq("household_id", householdId).gte("done_at", new Date(now.getTime() - 32 * 86400000).toISOString());
  const score: Record<string, number> = {};
  for (const r of recent ?? []) {
    if (fmt.format(new Date(r.done_at)) !== ym) continue;
    score[r.user_id] = (score[r.user_id] ?? 0) + r.points;
    if (r.partner_id) score[r.partner_id] = (score[r.partner_id] ?? 0) + r.points;
  }
  return members.map((m) => `${m.display_name} ${score[m.user_id] ?? 0}`).join(" – ");
}

type Message = { title: string; body: string; tag: string; url?: string };

async function send(keys: { publicKey: string; privateKey: string }, recipients: string[], m: Message) {
  const { data: subs } = await admin.from("push_subscriptions").select("*").in("user_id", recipients);
  webpush.setVapidDetails("https://sams-groceries.github.io/schoonmaakspel/", keys.publicKey, keys.privateKey);
  const payload = JSON.stringify({ url: "./", ...m });
  let sent = 0;
  await Promise.all((subs ?? []).map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 86400 });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await admin.from("push_subscriptions").delete().eq("id", s.id);
      else console.error("push mislukt", code, (e as Error).message);
    }
  }));
  return sent;
}

// Op de 1e: "December Wrapped staat klaar" voor elk huishouden dat die maand iets deed.
async function sendWrapped(keys: { publicKey: string; privateKey: string }, dry: boolean) {
  const { data: households } = await admin.from("households").select("id, timezone");
  let ready = 0, sent = 0;
  for (const h of households ?? []) {
    const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: h.timezone, year: "numeric", month: "2-digit" });
    const [y, m] = fmt.format(new Date()).split("-").map(Number);
    const prev = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
    const { data: rows } = await admin.from("completions").select("done_at")
      .eq("household_id", h.id).gte("done_at", new Date(Date.now() - 64 * 86400000).toISOString());
    const n = (rows ?? []).filter((r) => fmt.format(new Date(r.done_at)) === prev).length;
    if (!n) continue;
    ready++;
    if (dry) continue;
    const month = new Date(`${prev}-15T12:00:00Z`).toLocaleDateString("nl-NL", { month: "long", timeZone: "UTC" });
    const { data: mem } = await admin.from("members").select("user_id").eq("household_id", h.id);
    sent += await send(keys, (mem ?? []).map((x) => x.user_id), {
      title: `${month.charAt(0).toUpperCase()}${month.slice(1)} Wrapped staat klaar`,
      body: `${n} ${n === 1 ? "klus" : "klussen"}, één eindstrijd. Tik om terug te kijken.`,
      tag: `wrapped-${prev}`,
      url: `./?wrapped=${prev}`,
    });
  }
  return { ready, sent, dry };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  const keys = await vapidKeys();
  if (req.method === "GET") return json({ publicKey: keys.publicKey });
  const input = await req.json().catch(() => ({})) as { type?: string; id?: string; secret?: string; dry?: boolean };

  if (input.type === "wrapped") {
    const { data: s } = await admin.from("app_secrets").select("value").eq("key", "cron_secret").maybeSingle();
    if (!s?.value || input.secret !== s.value) return json({ error: "Geen toegang" }, 401);
    return json(await sendWrapped(keys, input.dry === true));
  }

  // Wie roept aan?
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: auth } = await admin.auth.getUser(jwt);
  const actorId = auth?.user?.id;
  if (!actorId) return json({ error: "Niet ingelogd" }, 401);

  const { data: me } = await admin.from("members").select("*").eq("user_id", actorId).single();
  if (!me) return json({ error: "Geen huishouden" }, 403);
  const { data: members } = await admin.from("members").select("*").eq("household_id", me.household_id).order("created_at");
  const nameOf = (id: string) => members?.find((m) => m.user_id === id)?.display_name ?? "Iemand";

  const { type, id } = input;
  let title = "";
  let body = "";
  let recipients: string[] = (members ?? []).filter((m) => m.user_id !== actorId).map((m) => m.user_id);

  if (type === "completion") {
    const { data: c } = await admin.from("completions").select("*, tasks(name, unit_label)").eq("id", id).single();
    if (!c || c.household_id !== me.household_id || c.user_id !== actorId) return json({ error: "Onbekend" }, 404);
    const line = await scoreLine(me.household_id, members ?? []);
    const what = c.custom_name ?? c.tasks?.name ?? "Klus";
    const extra = c.quantity > 1 ? ` · ${c.quantity} ${c.tasks?.unit_label ?? ""}en` : "";
    if (c.partner_id) {
      title = `Samen +${c.points} elk`;
      body = `${nameOf(actorId)} vinkte samen met jou af: ${what}${extra}\n${line}`;
    } else {
      title = `${nameOf(actorId)} +${c.points}`;
      body = `${what}${c.custom_name ? " (losse klus)" : extra}\n${line}`;
    }
  } else if (type === "change") {
    const { data: p } = await admin.from("proposals").select("*").eq("id", id).single();
    if (!p || p.household_id !== me.household_id || p.proposed_by !== actorId) return json({ error: "Onbekend" }, 404);
    title = `${nameOf(actorId)} paste de regels aan`;
    body = describe(p.kind, p.payload ?? {}, p.previous ?? {}, p.label ?? undefined);
  } else if (type === "undo") {
    const { data: u } = await admin.from("undos").select("*").eq("id", id).single();
    if (!u || u.household_id !== me.household_id || u.undone_by !== actorId) return json({ error: "Onbekend" }, 404);
    const line = await scoreLine(me.household_id, members ?? []);
    const qty = u.quantity > 1 ? ` (${u.quantity}×)` : "";
    title = `${nameOf(actorId)} maakte ${u.task_name} ongedaan`;
    body = `−${u.points}${u.partner_id ? " elk" : ""}${qty}\n${line}`;
  } else if (type === "test") {
    title = "Meldingen staan aan";
    body = "Je hoort het als de ander iets afvinkt of aanpast.";
    recipients = [actorId];
  } else {
    return json({ error: "Onbekend type" }, 400);
  }

  return json({ sent: await send(keys, recipients, { title, body, tag: `${type}-${id ?? "test"}` }) });
});
