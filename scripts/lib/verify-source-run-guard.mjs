// Guardia de la recuperación "solo verificación" de la corrida R4.
//
// La autorización es UNA constante revisable en Git, atada a una corrida
// concreta (id, número, commit, actor, artefacto, resumen y hashes de archivo).
// No hay parámetros para apuntar a otra corrida: otra corrida, otro artefacto,
// un artefacto alterado o caducado, o un despacho distinto fallan cerrados.
// Nada aquí publica, decide elegibilidad ni toca la base de datos; solo valida
// metadatos de GitHub y archivos ya descargados, y calcula el alcance (fuentes
// con cobertura completa) que el lote debe respetar.
import { createHash } from 'node:crypto';
import { VERIFIABLE_SOURCES } from './independent-batch.mjs';

export const RECOVERY_AUTHORIZATION = Object.freeze({
  version: 1,
  repository: 'SebaFloresFuentes/risas-rm',
  runId: 49937563816,
  runNumber: 22,
  runAttempt: 1,
  headSha: '542e148771e921b9268a5aecbb5c4804d8831d88',
  branch: 'codex/fase2-p0',
  workflowPath: '.github/workflows/staging-discover-events.yml',
  actorId: 49701603,
  conclusion: 'failure',
  jobs: Object.freeze({
    coordinate: 'Coordinar ciclo',
    discover: 'Buscar funciones de comedia',
    associated: 'Verificar y evaluar observaciones asociadas (solo C.2 sintética)',
    shadow: 'Modo sombra - verificación independiente por lotes (sin publicación)',
  }),
  failedStep: 'Señalar cobertura incompleta',
  artifactName: 'risas-rm-discovery-22',
  artifactDigest: 'sha256:2de5cb454a3fc95e425e2391218c6a7eea3e7adf9757f233897554072ac96264',
  pipelineRunId: '7a439825-461e-4428-b36e-17556c837778',
  // Ventana de la autorización: siete días desde el despacho de la corrida.
  notAfter: '2026-12-24T00:03:24Z',
  // El artefacto debe seguir disponible al menos esta holgura tras el inicio.
  artifactMinRemainingMs: 3600_000,
  confirmation: 'VERIFICAR-SIN-INGESTA-49937563816',
  files: Object.freeze({
    'discovery-source-manifest.json': 'c61873b46165b329754b763ad7fdb270bd1c5038cff83d73fb67f692279c7138',
    'event-evidence-observations.json': 'aa92f1c70620ccd90991cd1b5fa9ff58acefd74874c8a812d44f6671063b01ce',
    'persisted-evidence-current.json': '3ff8c9e7ab0f69f556edbae8eb5299b8458a97e507c60aa1835c7c1158e33a63',
    'evidence-association-current.json': '9a15ba4a495070fb610c0594db96b006538f1830e194ae3d745e2f6b357a100b',
  }),
});

const fail = (message) => { throw new Error(`Recuperación rechazada: ${message}`); };
const sha256 = (value) => createHash('sha256').update(value).digest('hex');

/** Valida el despacho actual (quién, dónde, con qué entradas). */
export function validateDispatch({ github, inputs }, auth = RECOVERY_AUTHORIZATION) {
  if (github?.eventName !== 'workflow_dispatch') fail('solo despacho manual');
  if (github.ref !== `refs/heads/${auth.branch}`) fail('rama no autorizada');
  if (String(github.repository) !== auth.repository) fail('repositorio no autorizado');
  if (String(github.actorId) !== String(auth.actorId) || github.triggeringActor !== github.actor) fail('solo el propietario puede despachar');
  if (String(github.runAttempt) !== '1') fail('un reintento no reutiliza la autorización');
  if (Number(github.runId) === auth.runId) fail('la corrida de recuperación no puede ser la corrida original');
  if (String(inputs?.verify_only_run_id ?? '') !== String(auth.runId)) fail('corrida distinta de la autorizada');
  if (inputs?.verify_only_confirmation !== auth.confirmation) fail('confirmación literal ausente o incorrecta');
  if (inputs?.shadow_mode !== true || inputs?.write_enabled !== true || inputs?.c2_synthetic_run === true || inputs?.trigger === 'external_schedule') fail('combinación de entradas no permitida');
  return true;
}

/** Valida los metadatos de la corrida original, sus trabajos y su artefacto. */
export function validateRecoveryRun({ run, jobs, artifacts, now = new Date() }, auth = RECOVERY_AUTHORIZATION) {
  if (!run || run.id !== auth.runId || run.run_number !== auth.runNumber || run.run_attempt !== auth.runAttempt) fail('identidad de la corrida original');
  if (run.head_sha !== auth.headSha || run.head_branch !== auth.branch) fail('commit o rama distintos');
  if (run.event !== 'workflow_dispatch' || run.path !== auth.workflowPath) fail('evento o workflow distintos');
  if (run.actor?.id !== auth.actorId || run.triggering_actor?.id !== auth.actorId) fail('actor distinto');
  if (run.repository?.full_name && run.repository.full_name !== auth.repository) fail('repositorio distinto');
  if (run.status !== 'completed' || run.conclusion !== auth.conclusion) fail('estado final distinto');
  if (!(now.getTime() <= Date.parse(auth.notAfter))) fail('autorización caducada');

  const list = Array.isArray(jobs) ? jobs : fail('trabajos ausentes');
  const byName = Object.fromEntries(list.map((j) => [j.name, j]));
  if (list.length !== Object.keys(auth.jobs).length) fail('conjunto de trabajos inesperado');
  if (byName[auth.jobs.coordinate]?.conclusion !== 'success') fail('coordinate no terminó bien');
  if (byName[auth.jobs.discover]?.conclusion !== 'failure') fail('discover no falló como se registró');
  if (byName[auth.jobs.associated]?.conclusion !== 'skipped' || byName[auth.jobs.shadow]?.conclusion !== 'skipped') fail('verificación ya ejecutada u omitida de otro modo');
  const failedSteps = (byName[auth.jobs.discover].steps ?? []).filter((s) => s.conclusion === 'failure').map((s) => s.name);
  if (failedSteps.length !== 1 || failedSteps[0] !== auth.failedStep) fail('la corrida falló por un motivo distinto de la cobertura');

  const matches = (Array.isArray(artifacts) ? artifacts : []).filter((a) => a.name === auth.artifactName);
  if (matches.length !== 1) fail('artefacto ausente o duplicado');
  const [artifact] = matches;
  if (artifact.expired !== false) fail('artefacto caducado');
  if (artifact.digest !== auth.artifactDigest) fail('el resumen del artefacto no coincide');
  if (artifact.workflow_run?.id !== auth.runId || artifact.workflow_run?.head_sha !== auth.headSha) fail('el artefacto pertenece a otra corrida');
  if (!(Date.parse(artifact.expires_at) - now.getTime() > auth.artifactMinRemainingMs)) fail('artefacto a punto de caducar');
  return { artifactName: artifact.name, runId: auth.runId };
}

/**
 * Valida los archivos descargados (hash exacto, misma ejecución) y calcula el
 * alcance: solo fuentes con estado `success` y sin marca de cobertura incompleta.
 */
export function validateArtifactFiles(files, auth = RECOVERY_AUTHORIZATION) {
  const parsed = {};
  for (const [name, expected] of Object.entries(auth.files)) {
    const raw = files?.[name];
    if (raw === undefined) fail(`falta ${name}`);
    if (sha256(raw) !== expected) fail(`${name} no coincide con el hash autorizado`);
    try { parsed[name] = JSON.parse(String(raw)); } catch { fail(`${name} no es JSON válido`); }
  }
  const manifest = parsed['discovery-source-manifest.json'];
  const observations = parsed['event-evidence-observations.json'];
  const ids = [manifest.pipelineRun?.runId, observations.runId, parsed['persisted-evidence-current.json'].runId, parsed['evidence-association-current.json'].runId];
  if (ids.some((id) => id !== auth.pipelineRunId)) fail('archivos de otra ejecución');
  const incomplete = new Set(observations.missingOrIncompleteSources ?? []);
  const allowedSources = [];
  const excludedSources = [];
  for (const source of manifest.sources ?? []) {
    const ok = source.status === 'success' && !incomplete.has(source.name) && VERIFIABLE_SOURCES.includes(source.name);
    (ok ? allowedSources : excludedSources).push(source.name);
  }
  if (allowedSources.length === 0) fail('ninguna fuente con cobertura completa');
  return { runId: auth.pipelineRunId, allowedSources, excludedSources };
}

export function buildScope(result, auth = RECOVERY_AUTHORIZATION) {
  return { kind: 'radarrisas-verify-scope', version: 1, authorizedRunId: auth.runId, runId: result.runId, allowedSources: result.allowedSources, excludedSources: result.excludedSources };
}

/** Lectura del alcance por el lote: solo vale para la ejecución autorizada. */
export function readScope(scope, runId, auth = RECOVERY_AUTHORIZATION) {
  if (scope?.kind !== 'radarrisas-verify-scope' || scope.version !== 1 || scope.authorizedRunId !== auth.runId) fail('alcance inválido');
  if (scope.runId !== auth.pipelineRunId || runId !== auth.pipelineRunId) fail('alcance de otra ejecución');
  if (!Array.isArray(scope.allowedSources) || scope.allowedSources.length === 0 || scope.allowedSources.some((s) => !VERIFIABLE_SOURCES.includes(s))) fail('fuentes del alcance inválidas');
  return scope.allowedSources;
}
