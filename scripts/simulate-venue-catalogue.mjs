// D4: simulación de solo lectura del catálogo de recintos propuesto sobre las
// candidatas normalizadas de una ejecución. No modifica el catálogo verificado
// ni escribe en la base.
//
//   node scripts/simulate-venue-catalogue.mjs <carpeta con normalized-candidates.json> [--json]
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { VENUES } from './lib/evidence-assessment.mjs';
import { applyVenueCatalogue, catalogueWithProposal, communesMentioned, validateVenueCatalogue } from './lib/venue-catalogue.mjs';

const args = process.argv.slice(2);
const json = args.includes('--json');
const [dir] = args.filter(a => a !== '--json');
if (!dir) { console.error('Uso: node scripts/simulate-venue-catalogue.mjs <carpeta> [--json]'); process.exit(2); }

const readJson = async path => JSON.parse(await readFile(path, 'utf8'));
const geography = await readJson(new URL('../data/rm-communes.json', import.meta.url));
const proposal = await readJson(new URL('../data/venue-catalogue-proposal.json', import.meta.url));
const normalized = await readJson(join(resolve(dir), 'normalized-candidates.json'));

const verified = VENUES.filter(v => v.verified === true);
const catalogue = catalogueWithProposal(verified, proposal);
const errors = validateVenueCatalogue(catalogue, geography);
if (errors.length) { console.error(`ERROR: catálogo inválido:\n- ${errors.join('\n- ')}`); process.exit(1); }

const rows = [...normalized.candidates, ...normalized.needsVerification].map(c => {
  const r = applyVenueCatalogue({ venue: c.venue, address: c.venue_address, commune: c.comuna, mentionedCommunes: communesMentioned(c.venue_address, geography) }, catalogue);
  return { provider: c.ticket_provider, title: c.original_title ?? null, before: { venue: c.venue, comuna: c.comuna }, after: { venue: r.venue, comuna: r.commune }, provenance: r.provenance, conflicts: r.conflicts, issues: c.issues ?? [] };
});
const count = f => rows.filter(f).length;
const summary = {
  candidates: rows.length,
  matched: count(r => r.provenance),
  matchedProposed: count(r => r.provenance && catalogue.find(v => r.provenance.includes(`:${v.id}:`))?.proposed),
  venueFilled: count(r => !r.before.venue && r.after.venue),
  venueCanonicalized: count(r => r.before.venue && r.after.venue && r.before.venue !== r.after.venue),
  communeFilled: count(r => !r.before.comuna && r.after.comuna),
  communeCleared: count(r => r.before.comuna && !r.after.comuna),
  conflicts: count(r => r.conflicts.length),
  resolvesVenueIssue: count(r => r.issues.includes('venue_not_confirmed') && r.after.venue),
  resolvesCommuneIssue: count(r => r.issues.includes('commune_not_confirmed') && r.after.comuna),
  unmatchedVenues: [...new Set(rows.filter(r => !r.provenance && r.before.venue).map(r => r.before.venue))].sort(),
};
const changes = rows.filter(r => r.conflicts.length || r.before.venue !== r.after.venue || r.before.comuna !== r.after.comuna);
if (json) console.log(JSON.stringify({ mode: 'simulation', writesPerformed: false, summary, changes }, null, 2));
else {
  console.log('\n=== RADARRISAS — SIMULACIÓN DEL CATÁLOGO DE RECINTOS (sin escrituras) ===\n');
  console.log(JSON.stringify(summary, null, 2));
  for (const r of changes) console.log(`${r.provider}: ${r.before.venue ?? '∅'} / ${r.before.comuna ?? '∅'} → ${r.after.venue ?? '∅'} / ${r.after.comuna ?? '∅'} ${r.conflicts.join(',')} [${r.provenance ?? '-'}]`);
}
