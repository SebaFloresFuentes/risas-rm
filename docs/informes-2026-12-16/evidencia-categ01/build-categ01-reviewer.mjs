// Revisor editorial local de CATEG-01 (Comedy Pass). Genera UN archivo HTML autónomo, sin red
// (CSP default-src 'none'), con 30 fichas: 15 E1, 13 E3 y 2 E4 según el motor, mezcladas con una
// semilla fija. La clasificación del motor está oculta hasta que el revisor la revele; las decisiones
// se exportan como JSON. No escribe en ningún servicio.
//
//   node build-categ01-reviewer.mjs <worktree-categ01> <comedypass-discovered.json> <salida-dir>
//   node build-categ01-reviewer.mjs --compare <clave.json> <decisiones.json>
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
if (args[0] === '--compare') {
  const key = JSON.parse(readFileSync(args[1], 'utf8')); const dec = JSON.parse(readFileSync(args[2], 'utf8'));
  const by = new Map(dec.items.map(i => [i.id, i]));
  const table = {}; let decided = 0;
  for (const k of key.items) { const d = by.get(k.id)?.decision ?? null; if (d) decided++; const cell = `${k.engine.level}|${d ?? 'sin_decision'}`; table[cell] = (table[cell] ?? 0) + 1; }
  console.log(JSON.stringify({ total: key.items.length, decididas: decided, motorVsEditorial: table }, null, 2));
  process.exit(0);
}
const [worktree, file, outDir] = args;
if (!worktree || !file || !outDir) { console.error('uso: build-categ01-reviewer.mjs <worktree> <comedypass-discovered.json> <salida-dir>'); process.exit(2); }
const { assessComedyCategory } = await import(pathToFileURL(`${worktree}/scripts/lib/comedy-category.mjs`).href);
const events = JSON.parse(readFileSync(file, 'utf8')).events;
const httpsOrNull = v => { try { const u = new URL(String(v)); return u.protocol === 'https:' ? u.href : null; } catch { return null; } };
const norm = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const level = a => (a.status === 'confirmed' ? 'E1' : a.status === 'inferred' ? 'E3' : 'E4');
const rows = events.map(e => {
  const a = assessComedyCategory({ title: e.name, description: e.description, venue: e.location });
  const text = norm(`${e.name} ${e.description}`);
  // Prioridad: casos ambiguos, menciones de recintos, marcas y posibles conflictos de género.
  const score = (a.term === 'comedia' ? 2 : 0) + (a.source === 'title' ? 2 : 0) + (/comedy|comedia/.test(norm(e.location)) ? 1 : 0)
    + (/comedy ?pass|comedypass/.test(text) ? 1 : 0) + (/\bel comedy\b|al comedy|en el comedy/.test(text) ? 2 : 0) + (/humor|chiste|impro/.test(text) ? 1 : 0)
    + (/teatro|obra|musical|concierto|podcast|taller|unipersonal/.test(text) ? 2 : 0);
  const performer = norm(e.name).replace(/[«»"].*?[«»"]/g, '').split(/\s\d/)[0].trim();
  return { e, a, level: level(a), score, performer };
});
const pick = (lvl, n) => {
  const seen = new Set(); const out = [];
  for (const r of rows.filter(x => x.level === lvl).sort((x, y) => y.score - x.score || x.e.name.localeCompare(y.e.name))) {
    if (seen.has(r.performer)) continue; seen.add(r.performer); out.push(r); if (out.length === n) break;
  }
  return out;
};
const chosen = [...pick('E1', 15), ...pick('E3', 13), ...pick('E4', 2)];
if (chosen.length !== 30) throw new Error(`muestra incompleta: ${chosen.length}`);
// Mezcla determinista (semilla fija) para que el orden no revele la clasificación.
let seed = 20261216; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
for (let i = chosen.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [chosen[i], chosen[j]] = [chosen[j], chosen[i]]; }
const items = chosen.map((r, i) => ({
  id: `cp-${String(i + 1).padStart(2, '0')}-${createHash('sha256').update(String(r.e.url)).digest('hex').slice(0, 8)}`,
  title: r.e.name, description: r.e.description ?? '', venue: r.e.location ?? null, source: 'Comedy Pass', link: httpsOrNull(r.e.url),
  engine: { level: r.level, status: r.a.status, term: r.a.term, origin: r.a.source, provenance: r.a.provenance, excerpt: r.a.excerpt },
}));
mkdirSync(outDir, { recursive: true });
const sha = createHash('sha256').update(JSON.stringify(items.map(i => [i.id, i.title]))).digest('hex');
writeFileSync(`${outDir}/clave-categ01.json`, JSON.stringify({ kind: 'radarrisas-categ01-key', generatedAt: new Date().toISOString(), sampleSha256: sha, items: items.map(i => ({ id: i.id, title: i.title, link: i.link, engine: i.engine })) }, null, 2) + '\n');
const data = JSON.stringify({ meta: { sampleSha256: sha, n: items.length }, items })
  .replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/\u2028|\u2029/g, '');
const html = `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'none'; connect-src 'none'; form-action 'none'; base-uri 'none'">
<meta name="referrer" content="no-referrer">
<title>Revisión editorial CATEG-01 — categoría de comedia</title>
<style>
body{font:14px/1.45 system-ui,sans-serif;margin:0;background:#f6f6f4;color:#1d1d1b}
header{position:sticky;top:0;background:#fff;border-bottom:1px solid #ddd;padding:10px 16px;display:flex;gap:16px;align-items:center;flex-wrap:wrap;z-index:1}
main{max-width:1000px;margin:0 auto;padding:16px}.card{background:#fff;border:1px solid #ddd;border-radius:8px;padding:12px 14px;margin:0 0 12px}
h2{font-size:16px;margin:0 0 4px}.muted{color:#666}.desc{white-space:pre-wrap;background:#fafafa;border:1px solid #eee;border-radius:6px;padding:8px;margin:8px 0}
fieldset{border:0;padding:0;margin:8px 0 0;display:grid;gap:4px}textarea{width:100%;min-height:42px;margin-top:6px}button{padding:6px 10px}
.engine{display:none;margin-top:8px;border-left:3px solid #c90;padding-left:8px;font-size:13px}body.reveal .engine{display:block}
@media (max-width:760px){header{position:static}}
</style></head><body>
<header><strong>Revisión editorial CATEG-01</strong><span id="progress" class="muted"></span>
<button id="export" type="button">Exportar decisiones (JSON)</button>
<button id="reveal" type="button">Revelar clasificación del motor</button>
<span class="muted">Clasificación del motor oculta. Nada se envía a ningún servidor.</span></header>
<main><p class="muted">Pregunta por ficha: según el texto oficial de la ficha, ¿es un espectáculo de comedia (stand-up, humor, improvisación cómica)? Decida con el texto; el enlace original es solo para contrastar. La marca «ComedyPass» y el nombre del recinto no son evidencia de género.</p><div id="list"></div></main>
<script id="data" type="application/json">${data}</script>
<script>
"use strict";
const D = JSON.parse(document.getElementById('data').textContent);
const KEY = 'radarrisas-categ01-' + D.meta.sampleSha256;
const OPTIONS = [['comedia_explicita','Comedia: el texto lo declara de forma explícita'],['comedia_probable','Probablemente comedia, pero el texto no lo declara'],['no_comedia','No es comedia / otro género'],['indeterminada','No se puede decidir con este texto']];
let state = {}; try { state = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { state = {}; }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} progress(); };
const el = (t, text, cls) => { const n = document.createElement(t); if (text != null) n.textContent = String(text); if (cls) n.className = cls; return n; };
function progress() { const done = D.items.filter(i => state[i.id] && state[i.id].decision).length; document.getElementById('progress').textContent = done + ' de ' + D.items.length + ' decididas'; }
const list = document.getElementById('list');
D.items.forEach((it, idx) => {
  const card = el('section', null, 'card');
  card.appendChild(el('h2', (idx + 1) + '. ' + it.title));
  card.appendChild(el('div', 'Fuente: ' + it.source + ' · Recinto declarado: ' + (it.venue || 'desconocido'), 'muted'));
  if (it.link) { const a = el('a', it.link); a.href = it.link; a.target = '_blank'; a.rel = 'noopener noreferrer'; const d = el('div'); d.appendChild(a); card.appendChild(d); }
  card.appendChild(el('div', it.description || '(sin descripción)', 'desc'));
  const fs = el('fieldset'); const cur = state[it.id] || {};
  OPTIONS.forEach(([v, label]) => { const lab = el('label'); const r = document.createElement('input'); r.type = 'radio'; r.name = 'd-' + it.id; r.value = v; r.checked = cur.decision === v;
    r.addEventListener('change', () => { state[it.id] = Object.assign({}, state[it.id], { decision: v }); save(); }); lab.appendChild(r); lab.appendChild(document.createTextNode(' ' + label)); fs.appendChild(lab); });
  card.appendChild(fs);
  const ta = document.createElement('textarea'); ta.placeholder = 'Observaciones'; ta.value = cur.notes || '';
  ta.addEventListener('input', () => { state[it.id] = Object.assign({}, state[it.id], { notes: ta.value }); save(); }); card.appendChild(ta);
  const eng = el('div', null, 'engine');
  eng.appendChild(el('div', 'Motor: ' + it.engine.level + ' (' + it.engine.status + ')' + (it.engine.term ? ' · término: ' + it.engine.term : '') + (it.engine.origin ? ' · origen: ' + it.engine.origin : '') + ' · ' + it.engine.provenance));
  if (it.engine.excerpt) eng.appendChild(el('div', 'Extracto: «' + it.engine.excerpt + '»', 'muted'));
  card.appendChild(eng); list.appendChild(card);
});
progress();
document.getElementById('reveal').addEventListener('click', function () {
  const pending = D.items.filter(i => !(state[i.id] && state[i.id].decision)).length;
  if (pending && !confirm('Quedan ' + pending + ' fichas sin decidir. Revelar la clasificación puede sesgar esas decisiones. ¿Revelar de todos modos?')) return;
  document.body.classList.add('reveal'); this.disabled = true;
});
document.getElementById('export').addEventListener('click', () => {
  const out = { kind: 'radarrisas-categ01-editorial-decisions', sampleSha256: D.meta.sampleSha256, exportedAt: new Date().toISOString(), revealedBeforeExport: document.body.classList.contains('reveal'),
    items: D.items.map(i => ({ id: i.id, title: i.title, link: i.link, decision: (state[i.id] || {}).decision || null, notes: (state[i.id] || {}).notes || null })) };
  const blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = 'categ01-decisiones-' + D.meta.sampleSha256.slice(0, 12) + '.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
</script></body></html>
`;
writeFileSync(`${outDir}/revisor-categ01.html`, html);
console.log(JSON.stringify({ items: items.length, niveles: items.reduce((m, i) => (m[i.engine.level] = (m[i.engine.level] ?? 0) + 1, m), {}), sampleSha256: sha, html: `${outDir}/revisor-categ01.html`, clave: `${outDir}/clave-categ01.json` }, null, 2));
