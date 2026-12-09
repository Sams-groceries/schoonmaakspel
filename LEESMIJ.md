# Schoonmaakspel

Sam vs Isabel: taken afvinken, punten scoren, maandelijks een winnaar.

- `app/` — de web-app (Preact + Vite), installeerbaar op het beginscherm, met meldingen.
- `supabase/migrations/0001_schoonmaakspel.sql` — database, puntenberekening en beveiliging.
- `supabase/migrations/0002_ongedaan_maken.sql` — ongedaan maken binnen de lopende maand, met logboek.
- `supabase/functions/notify/` — stuurt meldingen naar de ander (web push).
- `supabase/functions/widget/` — stand voor een widget op het beginscherm (Scriptable / KWGT).
- `test/` — tests van de database (`cd test && npm install && node test.mjs`).

## Inrichten

1. **Supabase**: nieuw project (regio Frankfurt).
   - SQL Editor → New query → plak `0001_schoonmaakspel.sql` → Run. Daarna hetzelfde met `0002_ongedaan_maken.sql`.
   - Edge Functions → Deploy a new function → Via Editor → naam `notify` → plak `supabase/functions/notify/index.ts` → Deploy.
   - Idem met naam `widget` en `supabase/functions/widget/index.ts`; zet daarna bij `widget` **Verify JWT** uit.
   - Authentication → Sign In / Providers → Email: zet **Confirm email** uit.
2. **App koppelen**: zet de Project URL en de publishable (anon) key in `app/src/config.ts`.
   Nooit de secret / service_role key.
3. **Online zetten**: push naar `main`; de workflow zet de app op GitHub Pages
   (Settings → Pages → Source: GitHub Actions).
4. **Installeren**: open de link
   - iPhone: in Safari → Deel → Zet op beginscherm, open hem vanaf het beginscherm, log in.
   - Android: in Chrome → Installeren.
   Daarna: Regels → Meldingen aanzetten, en eventueel Regels → Widget.
5. Als jullie allebei een account hebben: zet in Supabase bij Authentication de optie
   **Allow new users to sign up** uit, zodat niemand anders een account kan maken.

## Spelregels in het kort

- Elke taak heeft basispunten en een **piek na X dagen**.
- Op slot tijdens de eerste 25% van de tijd tot de piek.
- Halverwege de piek: de basispunten. Op de piek: ×2, en dat blijft zo.
- Was ophangen kan alleen als er een was gedraaid is (binnen 12 uur), en elke was één keer.
- Opvouwen telt per mand.
- Tot 1 januari kun je alles vrij aanpassen. Daarna (of eerder als jullie allebei op
  Vergrendelen drukken) gaat een wijziging alleen door als de ander akkoord geeft.
- Verdiende punten veranderen nooit meer achteraf.
