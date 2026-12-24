// Paso final de `discover` (antes de subir artefactos): calcula el alcance de verificación por cobertura.
// Solo escribe data/coverage-scope.json y salidas del paso; NO cambia el estado del trabajo ni oculta el fallo de cobertura
// (el paso «Señalar cobertura incompleta» sigue fallando). Cualquier duda => coverage_state=none / ingest_ok=false.
import { appendFileSync } from 'node:fs';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { INPUT_FILES, SCOPE_FILE, computeCoverageScope } from './lib/coverage-scope.mjs';

const data = new URL('../data/', import.meta.url);
const files = {};
for (const name of Object.values(INPUT_FILES)) {
  try { files[name] = await readFile(new URL(name, data), 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
}
let steps = {};
try { steps = JSON.parse(process.env.STEPS_JSON ?? '{}'); } catch { steps = {}; }
const env = process.env;
const scope = computeCoverageScope({ files, steps, github: { repository: env.GITHUB_REPOSITORY, runId: env.GITHUB_RUN_ID, runNumber: env.GITHUB_RUN_NUMBER, sha: env.GITHUB_SHA } });
const tmp = new URL(`${SCOPE_FILE}.tmp`, data);
await writeFile(tmp, `${JSON.stringify(scope, null, 2)}\n`, { mode: 0o600 });
await rename(tmp, new URL(SCOPE_FILE, data));

const lines = [`- Cobertura de fuentes: **${scope.coverageState}** · ingesta y controles: ${scope.ingestOk ? 'correctos' : 'CON FALLOS'}`,
  `- Fuentes verificables: ${scope.verifiableSources.join(', ') || 'ninguna'}`,
  `- Fuentes excluidas de la verificación: ${scope.excludedSources.map((s) => `${s.name} (${s.status})`).join(', ') || 'ninguna'}`];
if (scope.reasons.length > 0) lines.push(`- Motivos: ${scope.reasons.join(', ')}`);
console.log(lines.join('\n'));
if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `\n#### Alcance de verificación\n${lines.join('\n')}\n`);
if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `coverage_state=${scope.coverageState}\ningest_ok=${scope.ingestOk}\nscope_digest=${scope.digest}\n`);
