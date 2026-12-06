// D7: informe de solo lectura de candidatas bloqueadas de una carpeta de
// artefactos. Con --with-proposal usa además la propuesta de recintos D4 (sin
// aprobar) para medir su efecto hipotético. No escribe ni conecta.
//
//   node scripts/report-blocked-candidates.mjs <carpeta> [--with-proposal] [--json]
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { VENUES } from './lib/evidence-assessment.mjs';
import { catalogueWithProposal } from './lib/venue-catalogue.mjs';
import { classifyBlockedCandidates } from './lib/blocked-candidates.mjs';

const args = process.argv.slice(2);
const json = args.includes('--json');
const withProposal = args.includes('--with-proposal');
const [dir] = args.filter(a => !a.startsWith('--'));
if (!dir) { console.error('Uso: node scripts/report-blocked-candidates.mjs <carpeta> [--with-proposal] [--json]'); process.exit(2); }
const readJson = async path => JSON.parse(await readFile(path, 'utf8'));
const geography = await readJson(new URL('../data/rm-communes.json', import.meta.url));
const verified = VENUES.filter(v => v.verified === true);
const catalogue = withProposal ? catalogueWithProposal(verified, await readJson(new URL('../data/venue-catalogue-proposal.json', import.meta.url))) : verified;
const result = classifyBlockedCandidates(await readJson(join(resolve(dir), 'normalized-candidates.json')), { catalogue, geography });
if (json) console.log(JSON.stringify({ catalogue: withProposal ? 'verified+proposal' : 'verified', ...result }, null, 2));
else {
  console.log(`\n=== RADARRISAS — CANDIDATAS BLOQUEADAS (solo lectura; catálogo ${withProposal ? 'verificado + propuesta' : 'verificado'}) ===\n`);
  console.log(JSON.stringify(result.summary, null, 2));
}
