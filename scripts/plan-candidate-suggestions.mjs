// Plan de sugerencias de enriquecimiento (solo archivo). No llama a ninguna
// RPC: la migración 202612070001 no está aplicada en ningún entorno remoto.
// La base decide en cada llamada si la candidata sigue pendiente y si el
// campo está vacío; el plan solo propone.
//
//   node scripts/plan-candidate-suggestions.mjs [carpeta]   (por defecto data/)
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSuggestionPayloads } from './lib/candidate-enrichment.mjs';

const dir = resolve(process.argv[2] ?? fileURLToPath(new URL('../data/', import.meta.url)));
const readJson = async name => JSON.parse(await readFile(join(dir, name), 'utf8'));
const plan = await readJson('supabase-sync-plan.json');
const normalized = await readJson('normalized-candidates.json');
const payloads = buildSuggestionPayloads(plan, normalized, { runId: process.env.RADARRISAS_PIPELINE_RUN_ID ?? null });
const summary = payloads.reduce((acc, p) => ({ ...acc, [`${p.field}:${p.discovery_key ? 'discovery_key' : 'source_record'}`]: (acc[`${p.field}:${p.discovery_key ? 'discovery_key' : 'source_record'}`] ?? 0) + 1 }), {});
await writeFile(join(dir, 'candidate-suggestions-plan.json'), JSON.stringify({ generatedAt: new Date().toISOString(), mode: 'plan_only', writesPerformed: false, summary, payloads }, null, 2) + '\n');
console.log(JSON.stringify({ mode: 'plan_only', writesPerformed: false, total: payloads.length, summary }));
