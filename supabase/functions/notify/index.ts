// Schoonmaakspel — meldingen via web push.
// GET  → { publicKey }            (de app heeft die nodig om meldingen aan te zetten)
// POST → { type, id }             type: completion | undo | proposal | decision | test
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

function describe(kind: string, payload: Record<string, unknown>, taskName?: string) {
  const parts: string[] = [];
  const p = payload ?? {};
  if ("name" in p && kind === "update_task") parts.push(`naam "${p.name}"`);
  if ("base_points" in p) parts.push(`${p.base_points} punten`);
  if ("peak_days" in p) parts.push(`piek na ${p.peak_days} dagen`);
  if ("room" in p) parts.push(`ruimte ${p.room}`);
  if ("done_definition" in p) parts.push(`nieuwe "Klaar als"`);
  if ("max_units" in p) parts.push(`max ${p.max_units} per keer`);
  if ("lock_fraction" in p) parts.push(`op slot tot ${Math.round(Number(p.lock_fraction) * 100)}% van de piektijd`);
  if ("cap" in p) parts.push(`piek = ×${p.cap}`);
  if (kind === "add_task") return `Nieuwe taak: ${p.name} (${p.base_points} punten)`;
  if (kind === "remove_task") return `${taskName ?? "Taak"} verwijderen`;
  if (kind === "update_rules") return `Spelregels: ${parts.join(", ")}`;
  return `${taskName ?? "Taak"}: ${parts.join(", ") || "aangepast"}`;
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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  const keys = await vapidKeys();
  if (req.method === "GET") return json({ publicKey: keys.publicKey });

  // Wie roept aan?
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: auth } = await admin.auth.getUser(jwt);
  const actorId = auth?.user?.id;
  if (!actorId) return json({ error: "Niet ingelogd" }, 401);

  const { data: me } = await admin.from("members").select("*").eq("user_id", actorId).single();
  if (!me) return json({ error: "Geen huishouden" }, 403);
  const { data: members } = await admin.from("members").select("*").eq("household_id", me.household_id).order("created_at");
  const nameOf = (id: string) => members?.find((m) => m.user_id === id)?.display_name ?? "Iemand";

  const { type, id } = await req.json().catch(() => ({}));
  let title = "";
  let body = "";
  let recipients: string[] = (members ?? []).filter((m) => m.user_id !== actorId).map((m) => m.user_id);

  if (type === "completion") {
    const { data: c } = await admin.from("completions").select("*, tasks(name, unit_label)").eq("id", id).single();
    if (!c || c.household_id !== me.household_id || c.user_id !== actorId) return json({ error: "Onbekend" }, 404);
    const line = await scoreLine(me.household_id, members ?? []);
    const extra = c.quantity > 1 ? ` · ${c.quantity} ${c.tasks?.unit_label ?? ""}en` : "";
    if (c.partner_id) {
      title = `Samen +${c.points} elk`;
      body = `${nameOf(actorId)} vinkte samen met jou af: ${c.tasks?.name}${extra}\n${line}`;
    } else {
      title = `${nameOf(actorId)} +${c.points}`;
      body = `${c.tasks?.name}${extra}\n${line}`;
    }
  } else if (type === "proposal" || type === "decision") {
    const { data: p } = await admin.from("proposals").select("*, tasks(name)").eq("id", id).single();
    if (!p || p.household_id !== me.household_id) return json({ error: "Onbekend" }, 404);
    const what = describe(p.kind, p.payload, p.tasks?.name);
    if (type === "proposal") {
      if (p.status !== "open") return json({ skipped: true });
      title = `Voorstel van ${nameOf(p.proposed_by)}`;
      body = `${what}${p.reason ? `\n"${p.reason}"` : ""}`;
    } else {
      title = `${nameOf(actorId)} ${p.status === "accepted" ? "ging akkoord" : "wees je voorstel af"}`;
      body = what;
      recipients = [p.proposed_by];
    }
  } else if (type === "undo") {
    const { data: u } = await admin.from("undos").select("*").eq("id", id).single();
    if (!u || u.household_id !== me.household_id || u.undone_by !== actorId) return json({ error: "Onbekend" }, 404);
    const line = await scoreLine(me.household_id, members ?? []);
    const qty = u.quantity > 1 ? ` (${u.quantity}×)` : "";
    title = `${nameOf(actorId)} maakte ${u.task_name} ongedaan`;
    body = `−${u.points}${u.partner_id ? " elk" : ""}${qty}\n${line}`;
  } else if (type === "test") {
    title = "Meldingen staan aan";
    body = "Je hoort het als de ander iets afvinkt.";
    recipients = [actorId];
  } else {
    return json({ error: "Onbekend type" }, 400);
  }

  const { data: subs } = await admin.from("push_subscriptions").select("*").in("user_id", recipients);
  webpush.setVapidDetails("https://sams-groceries.github.io/schoonmaakspel/", keys.publicKey, keys.privateKey);
  const payload = JSON.stringify({ title, body, url: "./", tag: `${type}-${id ?? "test"}` });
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
  return json({ sent });
});
