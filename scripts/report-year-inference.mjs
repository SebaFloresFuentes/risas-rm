// D3: informe de solo lectura de las funciones de Comedy Pass con año
// inferido en una carpeta de artefactos. No escribe ni conecta con servicios.
//
//   node scripts/report-year-inference.mjs <carpeta> [--json]
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { auditInferredYear } from './lib/year-inference-audit.mjs';

const args = process.argv.slice(2);
const json = args.includes('--json');
const [dir] = args.filter(a => a !== '--json');
if (!dir) { console.error('Uso: node scripts/report-year-inference.mjs <carpeta> [--json]'); process.exit(2); }
const listing = JSON.parse(await readFile(join(resolve(dir), 'comedypass-discovered.json'), 'utf8'));
// La vigencia de la cartelera se evalúa en el momento de la ejecución.
const at = new Date(listing.generatedAt);
const rows = (listing.events ?? []).filter(e => e?.date && e.date.year == null).map(e => auditInferredYear(e, listing, at));
const by = key => rows.reduce((acc, r) => ({ ...acc, [r[key]]: (acc[r[key]] ?? 0) + 1 }), {});
const failing = {};
for (const r of rows) for (const [k, v] of Object.entries(r.checks)) if (!v) failing[k] = (failing[k] ?? 0) + 1;
const summary = { inferredYear: rows.length, classification: by('classification'), failingChecks: failing, generatedAt: listing.generatedAt };
if (json) console.log(JSON.stringify({ mode: 'audit', writesPerformed: false, summary, rows }, null, 2));
else {
  console.log('\n=== RADARRISAS — AUDITORÍA DE AÑO INFERIDO (solo lectura) ===\n');
  console.log(JSON.stringify(summary, null, 2));
  for (const r of rows.filter(r => r.classification !== 'evidencia_por_funcion_para_revision')) console.log(`${r.classification}: ${r.title} → ${r.hypothesis} ${JSON.stringify(Object.keys(r.checks).filter(k => !r.checks[k]))}`);
}
