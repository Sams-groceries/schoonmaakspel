import { useState } from 'preact/hooks';
import { type Ctx, errMsg } from '../ctx';
import scriptTemplate from '../widget/scriptable.js?raw';

async function copy(text: string) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

export function WidgetCard({ ctx }: { ctx: Ctx }) {
  const { api, snap, me } = ctx;
  const [sure, setSure] = useState(false);
  const [manual, setManual] = useState('');
  const base = api.widgetBase();
  const key = snap.household.widget_key;

  if (!base || !key) {
    return (
      <section class="section">
        <span class="label">Widget</span>
        <div class="card pad"><span style={{ fontSize: 15, lineHeight: 1.4 }}>In de echte app staat hier je persoonlijke link voor een widget met de stand op je beginscherm.</span></div>
      </section>
    );
  }

  const wie = snap.members.findIndex((m) => m.user_id === me) === 1 ? 'b' : 'a';
  const link = `${base}?key=${key}&wie=${wie}`;
  const appUrl = location.origin + location.pathname;
  const script = scriptTemplate.replace('__URL__', link).replace('__APP__', appUrl);
  const kwgt = [
    `Link: ${link}`, '',
    'Formules voor tekstvelden in KWGT:',
    `Naam links:    $wg("${link}", json, .a.naam)$`,
    `Punten links:  $wg("${link}", json, .a.punten)$`,
    `Naam rechts:   $wg("${link}", json, .b.naam)$`,
    `Punten rechts: $wg("${link}", json, .b.punten)$`,
    `Dagen over:    nog $wg("${link}", json, .dagen)$ dagen`,
    `Inhaalregel:   $wg("${link}", json, .inhaal)$`,
    `Kleur links (als formule bij de kleur): $wg("${link}", json, .a.kleur)$`,
    `Kleur rechts: $wg("${link}", json, .b.kleur)$`,
  ].join('\n');

  const doCopy = async (text: string, msg: string) => {
    if (await copy(text)) { setManual(''); ctx.toast({ text: msg }); } else setManual(text);
  };

  return (
    <section class="section">
      <span class="label">Widget</span>
      <div class="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <span style={{ fontSize: 15, lineHeight: 1.4 }}>Zet de stand op je beginscherm. De widget ververst vanzelf, maar niet direct na elke afvinking.</span>
        <button class="btn" onClick={() => doCopy(script, 'Script gekopieerd. Plak het in Scriptable.')}>iPhone: kopieer script</button>
        <button class="btn ghost" onClick={() => doCopy(kwgt, 'Gekopieerd. Gebruik het in KWGT.')}>Android: kopieer link en formules</button>
        <details>
          <summary style={{ fontSize: 15, fontWeight: 600, minHeight: 32, cursor: 'pointer' }}>Hoe zet ik hem erop?</summary>
          <div style={{ fontSize: 15, lineHeight: 1.5, display: 'flex', flexDirection: 'column', gap: 10, marginTop: 8 }}>
            <div><b>iPhone</b><br />1. Installeer de gratis app Scriptable.<br />2. Tik hierboven op "kopieer script".<br />3. In Scriptable: + (nieuw script), plakken, en geef het de naam Schoonmaakspel.<br />4. Houd je beginscherm ingedrukt → + → Scriptable → kies klein of middel.<br />5. Houd de widget ingedrukt → Wijzig widget → Script: Schoonmaakspel.</div>
            <div><b>Android</b><br />1. Installeer KWGT.<br />2. Zet een KWGT-widget op je beginscherm en open de editor.<br />3. Voeg tekstvelden toe en plak de formules die je hierboven hebt gekopieerd.</div>
          </div>
        </details>
        {manual && (
          <label class="field"><span>Kopiëren lukte niet. Selecteer en kopieer zelf:</span>
            <textarea class="input" readOnly value={manual} style={{ minHeight: 140, fontSize: 12 }} onFocus={(e) => e.currentTarget.select()} />
          </label>
        )}
        <button class="btn text" onClick={async () => {
          if (!sure) { setSure(true); return; }
          try { await api.rotateWidgetKey(); ctx.toast({ text: 'Nieuwe sleutel. Oude widgets werken niet meer: kopieer opnieuw.' }); } catch (e) { ctx.toast({ text: errMsg(e), error: true }); }
          setSure(false); await ctx.reload();
        }}>{sure ? 'Tik nog eens: oude widgets stoppen dan' : 'Nieuwe sleutel maken'}</button>
      </div>
    </section>
  );
}
