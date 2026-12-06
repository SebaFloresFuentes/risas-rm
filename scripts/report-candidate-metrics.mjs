// D0 (etapa D): informe de solo lectura sobre una carpeta de artefactos de
// descubrimiento (la de GitHub Actions descomprimida o `data/`), o comparación
// de dos ejecuciones. No escribe nada ni conecta con servicios externos.
//
//   node scripts/report-candidate-metrics.mjs <carpeta> [--json]
//   node scripts/report-candidate-metrics.mjs <antes> <después> [--json]
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { candidateMetrics, compareMetrics } from './lib/candidate-metrics.mjs';
import { compareSourceCoverage } from './lib/source-coverage.mjs';

const args = process.argv.slice(2);
const json = args.includes('--json');
const dirs = args.filter(a => a !== '--json');
if (dirs.length < 1 || dirs.length > 2) {
  console.error('Uso: node scripts/report-candidate-metrics.mjs <carpeta> [<carpeta posterior>] [--json]');
  process.exit(2);
}

const manifests = [];
async function load(dir) {
  const base = resolve(dir);
  const read = async (name, required = false) => {
    const path = join(base, name);
    if (!existsSync(path)) {
      if (required) throw new Error(`Falta ${name} en ${base}`);
      return null;
    }
    return JSON.parse(await readFile(path, 'utf8'));
  };
  manifests.push(await read('discovery-source-manifest.json'));
  return candidateMetrics({
    normalized: await read('normalized-candidates.json', true),
    observations: await read('event-evidence-observations.json'),
    manifest: await read('discovery-source-manifest.json'),
  });
}

try {
  const first = await load(dirs[0]);
  if (dirs.length === 1) {
    if (json) console.log(JSON.stringify(first, null, 2));
    else {
      console.log('\n=== RADARRISAS — MÉTRICAS DE CANDIDATAS (solo lectura) ===\n');
      console.table(first.totals);
      console.log('Motivos de verificación:'); console.table(first.issues);
      console.log('Sin comediante confirmado, por proveedor:'); console.table(first.comedianNotConfirmedByProvider);
      console.log('Campos vacíos (todas las candidatas):'); console.table(first.emptyFields);
      if (first.comedianIdentification) { console.log('Identificación de comediantes:'); console.log(JSON.stringify(first.comedianIdentification, null, 2)); }
      if (first.sources) { console.log('Fuentes:'); console.table(first.sources); }
    }
  } else {
    const second = await load(dirs[1]);
    const diff = compareMetrics(first, second);
    const coverage = manifests[0] && manifests[1] ? compareSourceCoverage(manifests[0], manifests[1]) : null;
    if (json) console.log(JSON.stringify({ before: first, after: second, diff, coverage }, null, 2));
    else {
      console.log('\n=== RADARRISAS — COMPARACIÓN DE MÉTRICAS (solo lectura) ===\n');
      console.table(diff);
      if (coverage) console.log(`Cobertura por fuente: ${coverage.status}${coverage.alerts.length ? ` ${JSON.stringify(coverage.alerts)}` : ''}`);
    }
  }
} catch (error) {
  console.error(`ERROR: ${error.message}`);
  process.exit(1);
}
