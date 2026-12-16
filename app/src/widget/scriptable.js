// Schoonmaakspel-widget voor Scriptable (iPhone).
// Plak dit in een nieuw script in Scriptable en zet daarna een Scriptable-widget
// op je beginscherm (klein of middel). Kies bij "Script" dit script.
const DATA_URL = "__URL__";
const APP_URL = "__APP__";
// Zet op true voor de extra regel "Badkamer +20 en je staat voor".
const TOON_TIP = false;

const C = {
  paper: new Color("#F4EFE7"), ink: new Color("#1F1C19"), muted: new Color("#6B645C"),
  faint: new Color("#9A9087"), hl: new Color("#F2D16B"),
};

async function load() {
  const r = new Request(DATA_URL);
  r.timeoutInterval = 10;
  return await r.loadJSON();
}

function bar(width, a, b, colA, colB) {
  const h = 8, gap = 3;
  const ctx = new DrawContext();
  ctx.size = new Size(width, h);
  ctx.opaque = false;
  ctx.respectScreenScale = true;
  const total = Math.max(a, 1) + Math.max(b, 1);
  const wa = Math.round(((width - gap) * Math.max(a, 1)) / total);
  const pa = new Path(); pa.addRoundedRect(new Rect(0, 0, wa, h), 4, 4);
  ctx.addPath(pa); ctx.setFillColor(colA); ctx.fillPath();
  const pb = new Path(); pb.addRoundedRect(new Rect(wa + gap, 0, width - wa - gap, h), 4, 4);
  ctx.addPath(pb); ctx.setFillColor(colB); ctx.fillPath();
  return ctx.getImage();
}

function player(stack, p, alignRight, size) {
  const col = stack.addStack();
  col.layoutVertically();
  const n = col.addText(p ? p.naam : "—");
  n.font = Font.semiboldSystemFont(12);
  n.textColor = p ? new Color(p.kleur) : C.faint;
  n.lineLimit = 1;
  const v = col.addText(p ? String(p.punten) : "–");
  v.font = Font.heavySystemFont(size);
  v.textColor = p ? new Color(p.kleur) : C.faint;
  v.minimumScaleFactor = 0.6;
  v.lineLimit = 1;
  if (alignRight) { n.rightAlignText(); v.rightAlignText(); }
}

async function build() {
  const family = config.widgetFamily || "medium";
  const w = new ListWidget();
  w.backgroundColor = C.paper;
  w.url = APP_URL;
  w.setPadding(14, 16, 14, 16);
  w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);

  let d;
  try { d = await load(); } catch (e) { d = null; }
  if (!d || d.error) {
    const t = w.addText(d && d.error ? d.error : "Geen verbinding");
    t.font = Font.semiboldSystemFont(13); t.textColor = C.muted;
    return w;
  }

  const head = w.addStack();
  const m = head.addText(d.maand.charAt(0).toUpperCase() + d.maand.slice(1));
  m.font = Font.boldSystemFont(12); m.textColor = C.ink;
  head.addSpacer();
  const dl = head.addText(d.dagen === 0 ? "laatste dag" : `nog ${d.dagen} ${family === "small" ? "d" : "dagen"}`);
  dl.font = Font.systemFont(11); dl.textColor = C.muted;

  w.addSpacer(family === "small" ? 6 : 8);
  const row = w.addStack();
  row.bottomAlignContent();
  const big = family === "small" ? 34 : 42;
  player(row, d.a, false, big);
  row.addSpacer();
  if (family !== "small") {
    const dash = row.addText("–"); dash.font = Font.lightSystemFont(22); dash.textColor = C.faint;
    row.addSpacer();
  }
  player(row, d.b, true, big);

  w.addSpacer(6);
  const width = family === "small" ? 126 : 300;
  const img = w.addImage(bar(width, d.a ? d.a.punten : 0, d.b ? d.b.punten : 0,
    d.a ? new Color(d.a.kleur) : C.faint, d.b ? new Color(d.b.kleur) : C.faint));
  img.imageSize = new Size(width, 8);

  if (TOON_TIP && family !== "small" && d.inhaal) {
    w.addSpacer(8);
    const line = w.addStack();
    line.backgroundColor = C.hl;
    line.cornerRadius = 6;
    line.setPadding(3, 7, 3, 7);
    const t = line.addText(d.inhaal);
    t.font = Font.boldSystemFont(12); t.textColor = C.ink; t.lineLimit = 1; t.minimumScaleFactor = 0.8;
  }
  w.addSpacer();
  return w;
}

const widget = await build();
if (config.runsInWidget) {
  Script.setWidget(widget);
} else {
  await widget.presentMedium();
}
Script.complete();
