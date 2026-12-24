// Paso previo de `shadow-verify`: valida el alcance por cobertura contra la salida de `discover` y los archivos descargados.
// Sale con 1 (y el lote no se ejecuta) si el alcance está ausente, alterado o corresponde a otra corrida.
import { readFile } from 'node:fs/promises';
import { INPUT_FILES, SCOPE_FILE, validateCoverageScope } from './lib/coverage-scope.mjs';

const data = new URL('../data/', import.meta.url);
const text = async (name) => { try { return await readFile(new URL(name, data), 'utf8'); } catch (error) { if (error.code === 'ENOENT') return undefined; throw error; } };
const files = {};
for (const name of Object.values(INPUT_FILES)) files[name] = await text(name);
const env = process.env;
try {
  const result = validateCoverageScope({ scopeText: await text(SCOPE_FILE), files, expected: { digest: env.RADARRISAS_COVERAGE_DIGEST, state: env.RADARRISAS_COVERAGE_STATE,
    github: { repository: env.GITHUB_REPOSITORY, runId: env.GITHUB_RUN_ID, runNumber: env.GITHUB_RUN_NUMBER, sha: env.GITHUB_SHA } } });
  console.log(`Alcance válido (${result.state}). Se verificarán: ${result.allowedSources.join(', ')}. Excluidas: ${result.excludedSources.map((s) => s.name).join(', ') || 'ninguna'}.`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
