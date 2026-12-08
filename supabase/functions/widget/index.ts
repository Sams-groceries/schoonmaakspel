// Schoonmaakspel — stand voor een widget op het beginscherm (Scriptable / KWGT).
// GET ?key=<widgetsleutel>&wie=a|b   (a = wie het huishouden begon, b = wie meedeed)
// Alleen-lezen: de stand van deze maand en de taken die nu het meeste opleveren.
// Zet bij deze functie "Verify JWT" UIT: een widget kan niet inloggen.

import { createClient } from "npm:@supabase/supabase-js@2";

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

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });

type Member = { name: string; color: string; points: number };
type Top = { name: string; points: number };

function catchUp(me: Member, other: Member | undefined, top: Top[]): string {
  if (!other) return "";
  const gap = other.points - me.points;
  if (gap < 0) return `Je staat ${-gap} ${-gap === 1 ? "punt" : "punten"} voor`;
  const beat = top.find((t) => t.points > gap);
  if (gap === 0) return top[0] ? `Gelijk · ${top[0].name} +${top[0].points} en je staat voor` : "Gelijke stand";
  if (beat) return `${beat.name} +${beat.points} en je staat voor`;
  return top[0] ? `Nog ${gap} achter · ${top[0].name} +${top[0].points}` : `Nog ${gap} achter`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  const url = new URL(req.url);
  const key = url.searchParams.get("key") ?? "";
  const wie = url.searchParams.get("wie") === "b" ? 1 : 0;
  if (!/^[0-9a-f]{64}$/.test(key)) return json({ error: "Onbekende sleutel" }, 404);

  const { data, error } = await admin.rpc("widget_data", { p_key: key });
  if (error || !data) return json({ error: "Onbekende sleutel" }, 404);

  const members = (data.members ?? []) as Member[];
  const top = (data.top ?? []) as Top[];
  const [a, b] = members;
  const me = members[wie] ?? a;
  const other = members[1 - wie];
  const month = new Date(`${data.month}-15T12:00:00Z`).toLocaleDateString("nl-NL", { month: "long" });

  return json({
    maand: month,
    dagen: data.days_left,
    a: a ? { naam: a.name, punten: a.points, kleur: a.color } : null,
    b: b ? { naam: b.name, punten: b.points, kleur: b.color } : null,
    ik: me?.name ?? null,
    leider: !a || !b || a.points === b.points ? null : (a.points > b.points ? a.name : b.name),
    verschil: a && b ? Math.abs(a.points - b.points) : 0,
    inhaal: me ? catchUp(me, other, top) : "",
    top: top.slice(0, 3).map((t) => ({ taak: t.name, punten: t.points })),
    bijgewerkt: new Date().toISOString(),
  });
});
