// D7: evaluación de solo lectura de la corroboración de intérpretes entre
// fuentes sobre un feed auditado. No escribe nada ni cambia candidatas.
//
//   node scripts/report-cross-source-corroboration.mjs [audited-review-feed.json] [--json] [--filter texto]
import { readFile } from 'node:fs/promises';
import { VENUES } from './lib/evidence-assessment.mjs';
import { corroboratePerformers } from './lib/cross-source-corroboration.mjs';

const args = process.argv.slice(2);
const json = args.includes('--json');
const filterIndex = args.indexOf('--filter');
const filter = filterIndex >= 0 ? args[filterIndex + 1]?.toLowerCase() : null;
const path = args.find((a, i) => !a.startsWith('--') && i !== filterIndex + 1) ?? new URL('../data/audited-review-feed.json', import.meta.url);
const feed = JSON.parse(await readFile(path, 'utf8'));
const geography = JSON.parse(await readFile(new URL('../data/rm-communes.json', import.meta.url), 'utf8'));
const { evaluations } = corroboratePerformers(feed.events, {
  venues: VENUES,
  venueTerms: VENUES.flatMap(v => v.aliases),
  communeTerms: [...Object.values(geography.provinces).flat(), ...Object.keys(geography.aliases ?? {})],
});
const shown = filter ? evaluations.filter(e => e.names.join(' ').toLowerCase().includes(filter) || e.performance.includes(filter)) : evaluations;
const reasons = {};
for (const e of evaluations) for (const r of e.reasons) reasons[r] = (reasons[r] ?? 0) + 1;
const summary = { performancesWithTitleNames: evaluations.length, confirmed: evaluations.filter(e => e.status === 'confirmed').length, notCorroborated: evaluations.filter(e => e.status !== 'confirmed').length, reasons };
if (json) console.log(JSON.stringify({ mode: 'read_only', writesPerformed: false, summary, evaluations: shown }, null, 2));
else {
  console.log('\n=== RADARRISAS — CORROBORACIÓN DE INTÉRPRETES ENTRE FUENTES (solo lectura) ===\n');
  console.log(JSON.stringify(summary, null, 2));
  for (const e of shown) console.log(`${e.status === 'confirmed' ? '✔' : '·'} ${e.performance} ${e.names.join(' + ')} ${e.reasons.join(',')} [cuentan: ${e.counted.map(c => c.source).join(', ') || '-'}; apoyo: ${e.supporting.map(s => `${s.source}${s.dateExplicit ? '' : ' (año inferido)'}`).join(', ') || '-'}]`);
}
