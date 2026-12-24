// Alcance de verificación por cobertura de fuente (propuesta C, staging).
//
// Una fuente con cobertura incompleta (p. ej. una ficha con HTTP 404) deja de
// bloquear la verificación de las demás, SIN ocultar el fallo:
//   - el trabajo `discover` sigue fallando (el paso de cobertura no se toca);
//   - solo se verifican fuentes con cobertura completa de ESTA corrida, y solo
//     si la ingesta y todos los controles anteriores terminaron bien;
//   - el alcance se firma con un resumen (digest) publicado como salida del
//     trabajo y se vuelve a validar contra los archivos descargados;
//   - un artefacto ausente, alterado o de otra corrida detiene la verificación.
// Nada aquí publica, decide elegibilidad ni toca la base de datos. Es un
// mecanismo independiente de la recuperación temporal B.
import { createHash } from 'node:crypto';
import { VERIFIABLE_SOURCES } from './independent-batch.mjs';

export const SCOPE_FILE = 'coverage-scope.json';
export const SCOPE_KIND = 'radarrisas-coverage-scope';
export const COVERAGE_FAILURE_STATUSES = Object.freeze(['incomplete', 'error', 'empty_unverified']);
const KNOWN_STATUSES = Object.freeze(['success', ...COVERAGE_FAILURE_STATUSES]);
// Pasos del trabajo `discover` que deben terminar en `success` antes de poder
// verificar nada (ingesta real, observaciones y asociación incluidas).
export const REQUIRED_STEPS = Object.freeze(['validate_target', 'show_summary', 'structured_report', 'tests', 'discover_sources', 'build_feed', 'supabase', 'normalize', 'plan_sync',
  'ingest_plan', 'shadow_ingest', 'build_evidence', 'plan_evidence', 'record_evidence', 'associate_evidence']);
// Pasos exclusivos de la fixture sintética C.2: en una corrida real no pueden haber corrido.
export const SYNTHETIC_ONLY_STEPS = Object.freeze(['ingest_c2', 'record_c2', 'associate_c2']);
export const INPUT_FILES = Object.freeze({
  manifest: 'discovery-source-manifest.json',
  observations: 'event-evidence-observations.json',
  persisted: 'persisted-evidence-current.json',
  association: 'evidence-association-current.json',
  syncResult: 'supabase-sync-result.json',
});
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHA = /^[0-9a-f]{64}$/;

export const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const canonical = (value) => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  return JSON.stringify(value ?? null);
};
export const scopeDigest = (scope) => { const rest = { ...scope }; delete rest.digest; return sha256(canonical(rest)); };
const parse = (raw) => { try { return JSON.parse(String(raw)); } catch { return null; } };

/**
 * Cobertura por fuente a partir del manifiesto y de las observaciones de la corrida.
 * Una fuente solo es verificable si su estado es `success`, su informe es utilizable
 * y no figura como incompleta en las observaciones. Un estado desconocido es un
 * problema de integridad, nunca «simple cobertura».
 */
export function deriveCoverage(manifest, observations) {
  const missing = new Set(Array.isArray(observations?.missingOrIncompleteSources) ? observations.missingOrIncompleteSources : []);
  const listed = Array.isArray(manifest?.sources) ? manifest.sources : [];
  const names = listed.map((s) => s?.name);
  const problems = [];
  if (!Array.isArray(manifest?.sources) || listed.length === 0) problems.push('manifest_without_sources');
  if (new Set(names).size !== names.length) problems.push('manifest_duplicate_sources');
  const verifiable = [];
  const excluded = [];
  for (const source of listed) {
    if (typeof source?.name !== 'string' || !KNOWN_STATUSES.includes(source?.status)) { problems.push(`unknown_status:${source?.name ?? '?'}`); continue; }
    const complete = source.status === 'success' && source.usable !== false && !missing.has(source.name);
    if (complete && VERIFIABLE_SOURCES.includes(source.name)) verifiable.push(source.name);
    else if (!complete) excluded.push({ name: source.name, status: source.status === 'success' ? 'incomplete' : source.status, reason: source.status === 'success' ? 'observations_incomplete' : 'source_coverage' });
  }
  // Una fuente verificable que no figura en el manifiesto no tiene cobertura que confirmar.
  for (const name of VERIFIABLE_SOURCES) if (!names.includes(name)) excluded.push({ name, status: 'missing', reason: 'missing_from_manifest' });
  verifiable.sort();
  excluded.sort((a, b) => a.name.localeCompare(b.name));
  const state = problems.length > 0 || verifiable.length === 0 ? 'none' : excluded.length === 0 ? 'complete' : 'partial';
  return { state, verifiableSources: state === 'none' ? [] : verifiable, excludedSources: excluded, problems };
}

/**
 * Calcula el alcance de la corrida. `files` son los textos de los archivos de
 * `data/`; `steps` es el contexto `steps` de GitHub (solo se lee `outcome`).
 * Nunca lanza: ante cualquier duda devuelve `ingestOk=false` / `coverageState='none'`.
 */
export function computeCoverageScope({ files = {}, steps = {}, github = {} }) {
  const reasons = [];
  const outcome = (id) => steps?.[id]?.outcome;
  let ingestOk = true;
  const bad = (reason) => { ingestOk = false; reasons.push(reason); };
  for (const id of REQUIRED_STEPS) if (outcome(id) !== 'success') bad(`step_${id}:${outcome(id) ?? 'missing'}`);
  for (const id of SYNTHETIC_ONLY_STEPS) if (!['skipped', undefined].includes(outcome(id))) bad(`step_${id}:${outcome(id)}`);

  const parsed = Object.fromEntries(Object.entries(INPUT_FILES).map(([key, name]) => [key, files[name] === undefined ? null : parse(files[name])]));
  const inputs = Object.fromEntries(Object.entries(INPUT_FILES).map(([key, name]) => [key, files[name] === undefined ? null : sha256(files[name])]));
  for (const [key, name] of Object.entries(INPUT_FILES)) if (parsed[key] === null) bad(`file_${name}:${files[name] === undefined ? 'missing' : 'invalid'}`);

  const pipelineRunId = parsed.manifest?.pipelineRun?.runId ?? null;
  if (parsed.manifest && !UUID.test(pipelineRunId ?? '')) bad('manifest_run_id_invalid');
  for (const key of ['observations', 'persisted', 'association']) if (parsed[key] && parsed[key].runId !== pipelineRunId) bad(`run_id_mismatch:${key}`);
  if (parsed.persisted && parsed.persisted.complete !== true) bad('persisted_incomplete');
  if (parsed.association && (parsed.association.complete !== true || parsed.association.dryRun !== false || parsed.association.errors !== 0)) bad('association_incomplete_or_dry_run');
  // Errores, violaciones de identidad o de seguridad de la ingesta NO son cobertura.
  if (parsed.syncResult && !ingestResultOk(parsed.syncResult)) bad('sync_errors_or_violations');

  let coverage = { state: 'none', verifiableSources: [], excludedSources: [], problems: ['manifest_unavailable'] };
  if (parsed.manifest && parsed.observations) coverage = deriveCoverage(parsed.manifest, parsed.observations);
  for (const problem of coverage.problems) bad(`coverage:${problem}`);

  const scope = {
    kind: SCOPE_KIND, version: 1,
    github: { repository: String(github.repository ?? ''), runId: String(github.runId ?? ''), runNumber: String(github.runNumber ?? ''), sha: String(github.sha ?? '') },
    pipelineRunId, coverageState: coverage.state, ingestOk,
    verifiableSources: coverage.verifiableSources, excludedSources: coverage.excludedSources, reasons: [...new Set(reasons)].sort(), inputs,
  };
  return { ...scope, digest: scopeDigest(scope) };
}

// Forma real de supabase-sync-result.json: los conteos van en `summary`; `violations` y `outcome` solo existen desde R3b.
function ingestResultOk(result) {
  const c = result?.summary;
  if (result?.mode !== 'write' || !c || typeof c !== 'object') return false;
  if (c.errors !== 0 || c.dryRun !== 0 || ![0, undefined].includes(c.violations)) return false;
  if (Array.isArray(result.errors) && result.errors.length > 0) return false;
  return [undefined, 'ok', 'ok_with_warnings'].includes(result.outcome);
}

const fail = (message) => { throw new Error(`Alcance de cobertura rechazado: ${message}`); };

/**
 * Valida el alcance publicado por `discover` contra la salida del trabajo y los
 * archivos descargados. Cualquier discrepancia detiene la verificación.
 * `expected` viene de las salidas del trabajo y del contexto de GitHub (no del artefacto).
 */
export function validateCoverageScope({ scopeText, files, expected }) {
  const scope = scopeText === undefined ? fail('artefacto de alcance ausente') : parse(scopeText) ?? fail('artefacto de alcance ilegible');
  if (scope.kind !== SCOPE_KIND || scope.version !== 1) fail('tipo o versión inválidos');
  if (!SHA.test(scope.digest ?? '') || scopeDigest(scope) !== scope.digest) fail('el alcance fue alterado (resumen interno)');
  if (!SHA.test(expected?.digest ?? '') || scope.digest !== expected.digest) fail('el alcance no coincide con el resumen publicado por el trabajo');
  const g = scope.github ?? {};
  for (const key of ['repository', 'runId', 'runNumber', 'sha']) {
    if (!expected?.github?.[key] || String(g[key]) !== String(expected.github[key])) fail(`corresponde a otra corrida (${key})`);
  }
  if (!['complete', 'partial'].includes(scope.coverageState) || scope.coverageState !== expected.state) fail('estado de cobertura no verificable o distinto del publicado');
  if (scope.ingestOk !== true) fail('la ingesta o sus controles no terminaron bien');
  if (!UUID.test(scope.pipelineRunId ?? '') || (expected.pipelineRunId && scope.pipelineRunId !== expected.pipelineRunId)) fail('ejecución de observaciones distinta');
  for (const [key, name] of Object.entries(INPUT_FILES)) {
    if (files?.[name] === undefined) fail(`falta ${name}`);
    if (sha256(files[name]) !== scope.inputs?.[key]) fail(`${name} no coincide con el alcance (alterado o de otra corrida)`);
  }
  const manifest = parse(files[INPUT_FILES.manifest]);
  const observations = parse(files[INPUT_FILES.observations]);
  if (manifest?.pipelineRun?.runId !== scope.pipelineRunId || observations?.runId !== scope.pipelineRunId) fail('archivos de otra ejecución');
  // Contraste independiente: el alcance se recalcula desde los archivos, no se confía en la lista.
  const again = deriveCoverage(manifest, observations);
  if (again.state !== scope.coverageState || canonical(again.verifiableSources) !== canonical(scope.verifiableSources) || canonical(again.excludedSources) !== canonical(scope.excludedSources)) fail('las fuentes del alcance no coinciden con el manifiesto');
  if (scope.verifiableSources.length === 0 || scope.verifiableSources.some((s) => !VERIFIABLE_SOURCES.includes(s))) fail('sin fuentes verificables');
  return { state: scope.coverageState, allowedSources: [...scope.verifiableSources], excludedSources: scope.excludedSources, digest: scope.digest, partial: scope.coverageState === 'partial' };
}
