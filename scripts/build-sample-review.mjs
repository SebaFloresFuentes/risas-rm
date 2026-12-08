// Revisor local de la muestra editorial del modo sombra. Genera UN archivo
// HTML autónomo, sin red (CSP default-src 'none'), a partir de la instantánea
// de solo lectura y de la muestra. NO incluye predicciones del motor: el
// diario (journal) no se lee. No escribe en Supabase ni modifica la muestra;
// las decisiones se exportan como un archivo nuevo con el formato de
// sample.json (`decision`: approved | pending | rejected | duplicate).
//
//   node scripts/build-sample-review.mjs <snapshot.json> <sample.json> [suplemento.json|-] <salida.html>
import { readFileSync, writeFileSync } from 'node:fs';

const EXCLUDED_MARK = /SYNTHETIC STAGING FIXTURE|STAGING\s*QA|NO TRANSFERIR/i;

function httpsOrNull(value) {
  try { const u = new URL(String(value)); return u.protocol === 'https:' ? u.href : null; } catch { return null; }
}

/** Datos visibles por candidata: solo hechos de la fuente, nunca predicciones. */
export function reviewEntries(snapshot, sampleDoc, supplementDoc = null) {
  if (sampleDoc?.kind !== 'radarrisas-shadow-sample') throw new Error('Muestra inválida');
  const rows = new Map((snapshot?.rows ?? []).map((r) => [r.candidate?.id, r]));
  const excluded = new Set((supplementDoc?.excludedFromOriginal ?? []).map((x) => x.candidateId));
  const list = [
    ...sampleDoc.candidates.map((c) => ({ ...c, part: 'original' })),
    ...(supplementDoc?.candidates ?? []).map((c) => ({ ...c, part: 'suplemento' })),
  ];
  return list.map((c) => {
    const row = rows.get(c.candidateId) ?? {};
    const k = row.candidate ?? {};
    const o = row.observation ?? null;
    const v = row.verification ?? null;
    const notReal = excluded.has(c.candidateId) || EXCLUDED_MARK.test(`${k.ticket_provider ?? ''} ${k.editorial_notes ?? ''}`) || !k.ticket_provider;
    return {
      candidateId: c.candidateId, part: c.part, notReal,
      comedian: k.comedian ?? null, show: k.show ?? null,
      date: k.event_date ?? c.eventDate ?? null, time: k.event_time ?? c.eventTime ?? null,
      venue: k.venue ?? null, address: k.venue_address ?? null, commune: k.comuna ?? null,
      source: k.ticket_provider ?? c.source ?? null,
      links: [...new Set([httpsOrNull(k.source_url), httpsOrNull(k.ticket_url)].filter(Boolean))],
      notes: k.editorial_notes ?? null,
      evidence: o ? {
        observedAt: o.observed_at ?? null, dateStatus: o.date_status ?? null,
        fields: Object.entries(o.evidence?.fields ?? {}).map(([name, f]) => ({ name, value: typeof f?.value === 'string' ? f.value : JSON.stringify(f?.value ?? null), status: f?.status ?? null, provenance: f?.provenance ?? null })),
        conflicts: o.evidence?.conflicts ?? [],
      } : null,
      verification: v ? { result: v.result ?? null, conflicts: v.conflicts ?? [], checkedAt: v.checked_at ?? null } : null,
    };
  });
}

export function renderHtml(entries, sampleDoc, supplementDoc) {
  const meta = { snapshotSha256: sampleDoc.snapshotSha256, evaluatedAt: sampleDoc.evaluatedAt, supplement: Boolean(supplementDoc) };
  // JSON incrustado como dato inerte: se escapan <, > y & para que nada cierre el <script>.
  const data = JSON.stringify({ meta, entries, original: sampleDoc, supplement: supplementDoc })
    .replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/\u2028|\u2029/g, '');
  return `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'none'; connect-src 'none'; form-action 'none'; base-uri 'none'">
<meta name="referrer" content="no-referrer">
<title>Muestra editorial — modo sombra</title>
<style>
body{font:14px/1.45 system-ui,sans-serif;margin:0;background:#f6f6f4;color:#1d1d1b}
header{position:sticky;top:0;background:#fff;border-bottom:1px solid #ddd;padding:10px 16px;display:flex;gap:16px;align-items:center;flex-wrap:wrap;z-index:1}
main{max-width:1100px;margin:0 auto;padding:16px}
.card{background:#fff;border:1px solid #ddd;border-radius:8px;padding:12px 14px;margin:0 0 12px}
.card.excluded{opacity:.6}
h2{font-size:16px;margin:0 0 4px}.muted{color:#666}.tag{display:inline-block;border:1px solid #bbb;border-radius:10px;padding:0 6px;font-size:12px;margin-left:6px}
details{margin-top:6px}table{border-collapse:collapse;font-size:12px}td{border-top:1px solid #eee;padding:2px 6px;vertical-align:top}
fieldset{border:0;padding:0;margin:8px 0 0;display:flex;gap:14px;flex-wrap:wrap}textarea{width:100%;min-height:42px;margin-top:6px}
button{padding:6px 10px}
@media (max-width:760px){header{position:static}}
.card{scroll-margin-top:90px}
</style></head><body>
<header><strong>Muestra editorial</strong><span id="progress" class="muted"></span>
<button id="export" type="button">Exportar decisiones (JSON)</button>
<span class="muted">Sin predicciones del motor. Nada se envía a ningún servidor.</span></header>
<main id="list"></main>
<script id="data" type="application/json">${data}</script>
<script>
"use strict";
const D = JSON.parse(document.getElementById('data').textContent);
const KEY = 'radarrisas-sample-' + D.meta.snapshotSha256;
const MAP = { publicable: 'approved', revision: 'pending', bloqueada: 'rejected', duplicada: 'duplicate' };
let state = {};
try { state = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { state = {}; }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} progress(); };
const el = (tag, text, cls) => { const n = document.createElement(tag); if (text != null) n.textContent = String(text); if (cls) n.className = cls; return n; };
function progress() {
  const decidable = D.entries.filter((e) => !e.notReal);
  const done = decidable.filter((e) => state[e.candidateId] && state[e.candidateId].decision).length;
  document.getElementById('progress').textContent = done + ' de ' + decidable.length + ' candidatas reales decididas';
}
const list = document.getElementById('list');
D.entries.forEach((e, i) => {
  const card = el('section', null, 'card' + (e.notReal ? ' excluded' : ''));
  const h = el('h2', (i + 1) + '. ' + (e.comedian || '—') + ' · ' + (e.show || '—'));
  h.appendChild(el('span', e.part, 'tag'));
  if (e.notReal) h.appendChild(el('span', 'no real (QA, sintética o sin fuente): no se decide', 'tag'));
  card.appendChild(h);
  card.appendChild(el('div', (e.date || 'sin fecha') + ' ' + (e.time || 'sin hora') + ' · ' + (e.venue || 'recinto desconocido') + ' · ' + (e.commune || 'comuna desconocida') + (e.address ? ' (' + e.address + ')' : '')));
  card.appendChild(el('div', 'Fuente: ' + (e.source || 'desconocida'), 'muted'));
  e.links.forEach((href) => { const a = el('a', href); a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer'; const d = el('div'); d.appendChild(a); card.appendChild(d); });
  if (e.notes) card.appendChild(el('div', 'Notas de ingesta: ' + e.notes, 'muted'));
  const det = el('details'); det.appendChild(el('summary', 'Evidencia disponible'));
  if (e.evidence) {
    det.appendChild(el('div', 'Observada: ' + (e.evidence.observedAt || '—') + ' · estado de la fecha: ' + (e.evidence.dateStatus || '—')));
    const t = el('table'); e.evidence.fields.forEach((f) => { const tr = el('tr'); [f.name, f.value, f.status, f.provenance].forEach((x) => tr.appendChild(el('td', x == null ? '' : x))); t.appendChild(tr); }); det.appendChild(t);
    if (e.evidence.conflicts.length) det.appendChild(el('div', 'Conflictos: ' + JSON.stringify(e.evidence.conflicts)));
  } else det.appendChild(el('div', 'Sin observación asociada.'));
  if (e.verification) det.appendChild(el('div', 'Verificación independiente: ' + e.verification.result + (e.verification.conflicts.length ? ' (' + e.verification.conflicts.join(', ') + ')' : '') + ' · ' + (e.verification.checkedAt || '')));
  else det.appendChild(el('div', 'Sin verificación independiente.'));
  card.appendChild(det);
  if (!e.notReal) {
    const fs = el('fieldset'); const cur = state[e.candidateId] || {};
    [['publicable', 'Publicable'], ['revision', 'Revisión'], ['bloqueada', 'Bloqueada'], ['duplicada', 'Duplicada']].forEach(([v, label]) => {
      const lab = el('label'); const r = document.createElement('input'); r.type = 'radio'; r.name = 'd-' + e.candidateId; r.value = v; r.checked = cur.editorial === v;
      r.addEventListener('change', () => { state[e.candidateId] = Object.assign({}, state[e.candidateId], { editorial: v, decision: MAP[v] }); save(); });
      lab.appendChild(r); lab.appendChild(document.createTextNode(' ' + label)); fs.appendChild(lab);
    });
    card.appendChild(fs);
    const ta = document.createElement('textarea'); ta.placeholder = 'Observaciones'; ta.value = cur.notes || '';
    ta.addEventListener('input', () => { state[e.candidateId] = Object.assign({}, state[e.candidateId], { notes: ta.value }); save(); });
    card.appendChild(ta);
  }
  list.appendChild(card);
});
progress();
function decided(doc) {
  return Object.assign({}, doc, { decidedAt: new Date().toISOString(), candidates: doc.candidates.map((c) => {
    const s = state[c.candidateId] || {};
    return Object.assign({}, c, { decision: s.decision || null, editorialDecision: s.editorial || null, editorialNotes: s.notes || null });
  }) });
}
document.getElementById('export').addEventListener('click', () => {
  const out = { kind: 'radarrisas-shadow-editorial-decisions', exportedAt: new Date().toISOString(), sample: decided(D.original), supplement: D.supplement ? decided(D.supplement) : null };
  const blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'sample-decisions-' + D.meta.snapshotSha256.slice(0, 12) + '.json'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
</script></body></html>
`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [snap, samp, supp, out] = process.argv.slice(2);
  if (!snap || !samp || !supp || !out) { console.error('uso: build-sample-review.mjs <snapshot.json> <sample.json> <suplemento.json|-> <salida.html>'); process.exit(2); }
  const read = (p) => JSON.parse(readFileSync(p, 'utf8'));
  const sampleDoc = read(samp);
  const supplementDoc = supp === '-' ? null : read(supp);
  const entries = reviewEntries(read(snap), sampleDoc, supplementDoc);
  writeFileSync(out, renderHtml(entries, sampleDoc, supplementDoc), { mode: 0o600 });
  console.log(JSON.stringify({ html: out, entries: entries.length, decidable: entries.filter((e) => !e.notReal).length }));
}
