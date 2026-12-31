# Schoonmaakspel

Sam vs Isabel: taken afvinken, punten scoren, maandelijks een winnaar.

- `app/` — de web-app (Preact + Vite), installeerbaar op het beginscherm, met meldingen.
- `supabase/migrations/0001_schoonmaakspel.sql` — database, puntenberekening en beveiliging.
- `supabase/migrations/0002_ongedaan_maken.sql` — ongedaan maken binnen de lopende maand, met logboek.
- `supabase/migrations/0003_vrij_aanpassen_losse_klus_wrapped.sql` — instellingen zonder vergrendeling (met logboek), "nooit op slot", losse klus, data voor de Wrapped.
- `supabase/migrations/0004_wrapped_melding.sql` — melding op de 1e van de maand om 10:00 (bevat de project-URL).
- `supabase/functions/notify/` — stuurt meldingen naar de ander (web push).
- `supabase/functions/widget/` — stand voor een widget op het beginscherm (Scriptable / KWGT).
- `test/` — tests van de database (`cd test && npm install && node test.mjs`) en van de Wrapped-zinnen (`node wrapped.mjs`).

## Inrichten

1. **Supabase**: nieuw project (regio Frankfurt).
   - SQL Editor → New query → plak `0001_schoonmaakspel.sql` → Run. Daarna hetzelfde met `0002`, `0003` en `0004`, in die volgorde.
   - Edge Functions → Deploy a new function → Via Editor → naam `notify` → plak `supabase/functions/notify/index.ts` → Deploy.
   - Idem met naam `widget` en `supabase/functions/widget/index.ts`; zet daarna bij allebei **Verify JWT** uit.
   - Authentication → Sign In / Providers → Email: zet **Confirm email** uit.
2. **App koppelen**: zet de Project URL en de publishable (anon) key in `app/src/config.ts`.
   Nooit de secret / service_role key.
3. **Online zetten**: push naar `main`; de workflow zet de app op GitHub Pages
   (Settings → Pages → Source: GitHub Actions).
4. **Installeren**: open de link
   - iPhone: in Safari → Deel → Zet op beginscherm, open hem vanaf het beginscherm, log in.
   - Android: in Chrome → Installeren.
   Daarna: Regels → Meldingen aanzetten, en eventueel Regels → Widget.
5. Als jullie allebei een account hebben (bij ons gedaan op 30 december 2026): zet in Supabase bij Authentication de optie
   **Allow new users to sign up** uit, zodat niemand anders een account kan maken.
6. Vingerafdruk / Face ID: Authentication → Passkeys → aan, met Relying Party ID `sams-groceries.github.io` en origin
   `https://sams-groceries.github.io` (aangezet op 31 december 2026). Verander het ID niet: dan werken bestaande vingerafdrukken niet meer.

## Inloggen

- Je blijft ingelogd. Zonder verbinding zegt de app "Geen verbinding" en gaat hij vanzelf verder; het inlogscherm komt alleen als je echt uitgelogd bent.
- Regels → Inloggen: vingerafdruk of Face ID aanzetten (passkey), wachtwoord wijzigen, uitloggen op dit toestel.
- Passkeys zijn bij Supabase nog experimenteel, dus het wachtwoord blijft altijd werken.
- Helemaal buitengesloten? Zet in de SQL Editor een nieuw wachtwoord:
  `update auth.users set encrypted_password = extensions.crypt('NIEUW', extensions.gen_salt('bf')) where email = '...' returning email;`

## Spelregels in het kort

- Elke taak heeft basispunten en een **piek na X dagen**.
- Op slot tijdens de eerste 25% van de tijd tot de piek.
- Halverwege de piek: de basispunten. Op de piek: ×2, en dat blijft zo.
- Was ophangen kan alleen als er een was gedraaid is (binnen 12 uur), en elke was één keer.
- Opvouwen telt per mand.
- Bij een taak met het vinkje **Nooit op slot** (zoals Afval) kan afvinken altijd, voor minstens de basispunten.
- **Losse klus**: eigen naam en eigen punten, zonder maximum. Dat spreek je onderling af.
- Iedereen mag altijd alles aanpassen. Het geldt meteen, de ander krijgt een melding en het staat in het logboek.
- Op de 1e van de maand staat de **Wrapped** van de vorige maand klaar; oude staan bij Stand.
- Maanden vóór `households.season_start` (1 januari 2027) zijn proef en tellen niet mee als gewonnen.
- Verdiende punten veranderen nooit meer achteraf.
