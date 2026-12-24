import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { DEFAULTS, LIMITS, batchOptions, buildPairs, selectBatch } from '../lib/independent-batch.mjs';
import { RECOVERY_AUTHORIZATION as AUTH, buildScope, readScope, validateArtifactFiles, validateDispatch, validateRecoveryRun } from '../lib/verify-source-run-guard.mjs';

const clone = (value) => structuredClone(value);
const NOW = new Date('2026-12-17T03:00:00Z');
const sha = (text) => createHash('sha256').update(text).digest('hex');

// ---- Metadatos de la corrida original (forma de la API de GitHub) ----
const RUN = Object.freeze({ id: AUTH.runId, run_number: AUTH.runNumber, run_attempt: 1, head_sha: AUTH.headSha, head_branch: AUTH.branch, event: 'workflow_dispatch', path: AUTH.workflowPath, status: 'completed', conclusion: 'failure', actor: { id: AUTH.actorId }, triggering_actor: { id: AUTH.actorId }, repository: { full_name: AUTH.repository } });
const JOBS = Object.freeze([
  { name: AUTH.jobs.coordinate, conclusion: 'success', steps: [] },
  { name: AUTH.jobs.discover, conclusion: 'failure', steps: [{ name: 'Ingestar', conclusion: 'success' }, { name: AUTH.failedStep, conclusion: 'failure' }, { name: 'Post Configurar Node.js', conclusion: 'skipped' }] },
  { name: AUTH.jobs.associated, conclusion: 'skipped', steps: [] },
  { name: AUTH.jobs.shadow, conclusion: 'skipped', steps: [] },
]);
const ARTIFACTS = Object.freeze([{ name: AUTH.artifactName, expired: false, expires_at: '2026-12-31T00:09:21Z', digest: AUTH.artifactDigest, workflow_run: { id: AUTH.runId, head_sha: AUTH.headSha } }]);
const ok = () => validateRecoveryRun({ run: clone(RUN), jobs: clone(JOBS), artifacts: clone(ARTIFACTS), now: NOW });

const DISPATCH = Object.freeze({
  github: { eventName: 'workflow_dispatch', ref: 'refs/heads/codex/fase2-p0', repository: AUTH.repository, actorId: String(AUTH.actorId), actor: 'owner', triggeringActor: 'owner', runAttempt: '1', runId: '50000000001' },
  inputs: { verify_only_run_id: String(AUTH.runId), verify_only_confirmation: AUTH.confirmation, shadow_mode: true, write_enabled: true, c2_synthetic_run: false, trigger: 'manual' },
});
const dispatch = (mutate) => { const d = clone(DISPATCH); mutate?.(d); return validateDispatch(d); };

test('la autorización está atada a una sola corrida y su confirmación la nombra', () => {
  assert.equal(AUTH.runId, 49937563816);
  assert.equal(AUTH.confirmation, `VERIFICAR-SIN-INGESTA-${AUTH.runId}`);
  assert.equal(AUTH.artifactName, `risas-rm-discovery-${AUTH.runNumber}`);
  assert.ok(Object.isFrozen(AUTH) && Object.isFrozen(AUTH.files) && Object.isFrozen(AUTH.jobs));
  assert.equal(Object.keys(AUTH.files).length, 4);
});

test('despacho: el caso autorizado pasa', () => assert.equal(dispatch(), true));

test('despacho: otra corrida, confirmación errónea o ausente, otro actor, reintento y combinaciones de entradas fallan cerrados', () => {
  const cases = {
    'otra corrida': (d) => { d.inputs.verify_only_run_id = '49937563817'; },
    'corrida vacía': (d) => { d.inputs.verify_only_run_id = ''; },
    'confirmación de otra corrida': (d) => { d.inputs.verify_only_confirmation = 'VERIFICAR-SIN-INGESTA-49937563817'; },
    'confirmación en minúsculas': (d) => { d.inputs.verify_only_confirmation = AUTH.confirmation.toLowerCase(); },
    'sin confirmación': (d) => { d.inputs.verify_only_confirmation = ''; },
    'otro actor': (d) => { d.github.actorId = '1234'; },
    'relanzado por otra persona': (d) => { d.github.triggeringActor = 'otro'; },
    'reintento': (d) => { d.github.runAttempt = '2'; },
    'rama distinta': (d) => { d.github.ref = 'refs/heads/main'; },
    'repositorio distinto': (d) => { d.github.repository = 'otro/risas-rm'; },
    'evento distinto': (d) => { d.github.eventName = 'push'; },
    'la corrida original como corrida de recuperación': (d) => { d.github.runId = String(AUTH.runId); },
    'sin modo sombra': (d) => { d.inputs.shadow_mode = false; },
    'sin escritura': (d) => { d.inputs.write_enabled = false; },
    'con C.2 sintética': (d) => { d.inputs.c2_synthetic_run = true; },
    'programador externo': (d) => { d.inputs.trigger = 'external_schedule'; },
  };
  for (const [name, mutate] of Object.entries(cases)) assert.throws(() => dispatch(mutate), /Recuperación rechazada/, name);
});

test('corrida original: los metadatos esperados pasan y devuelven solo el artefacto autorizado', () => {
  assert.deepEqual(ok(), { artifactName: AUTH.artifactName, runId: AUTH.runId });
});

test('corrida original: identidad, commit, rama, evento, actor y estado distintos se rechazan', () => {
  const cases = {
    'otro id': (r) => { r.run.id = 49937563817; },
    'otro número': (r) => { r.run.run_number = 23; },
    'reintento': (r) => { r.run.run_attempt = 2; },
    'otro commit': (r) => { r.run.head_sha = 'a'.repeat(40); },
    'otra rama': (r) => { r.run.head_branch = 'main'; },
    'otro evento': (r) => { r.run.event = 'schedule'; },
    'otro workflow': (r) => { r.run.path = '.github/workflows/discover-events.yml'; },
    'otro actor': (r) => { r.run.actor.id = 1; },
    'otro lanzador': (r) => { r.run.triggering_actor.id = 1; },
    'otro repositorio': (r) => { r.run.repository.full_name = 'otro/repo'; },
    'en curso': (r) => { r.run.status = 'in_progress'; },
    'concluyó bien': (r) => { r.run.conclusion = 'success'; },
    'cancelada': (r) => { r.run.conclusion = 'cancelled'; },
  };
  for (const [name, mutate] of Object.entries(cases)) {
    const r = { run: clone(RUN), jobs: clone(JOBS), artifacts: clone(ARTIFACTS), now: NOW };
    mutate(r);
    assert.throws(() => validateRecoveryRun(r), /Recuperación rechazada/, name);
  }
});

test('corrida original: solo vale si falló únicamente por la cobertura y la verificación no corrió', () => {
  const cases = {
    'coordinate falló': (j) => { j[0].conclusion = 'failure'; },
    'discover no falló': (j) => { j[1].conclusion = 'success'; },
    'falló otro paso': (j) => { j[1].steps[0].conclusion = 'failure'; },
    'fallaron dos pasos': (j) => { j[1].steps.push({ name: 'Otro', conclusion: 'failure' }); },
    'el paso de cobertura no falló': (j) => { j[1].steps[1].conclusion = 'success'; },
    'shadow-verify ya corrió': (j) => { j[3].conclusion = 'success'; },
    'verify-associated ya corrió': (j) => { j[2].conclusion = 'success'; },
    'trabajo extra': (j) => { j.push({ name: 'Extra', conclusion: 'success', steps: [] }); },
    'trabajo ausente': (j) => { j.pop(); },
  };
  for (const [name, mutate] of Object.entries(cases)) {
    const jobs = clone(JOBS);
    mutate(jobs);
    assert.throws(() => validateRecoveryRun({ run: clone(RUN), jobs, artifacts: clone(ARTIFACTS), now: NOW }), /Recuperación rechazada/, name);
  }
});

test('artefacto: caducado, alterado, de otra corrida, duplicado, ausente o a punto de caducar se rechazan', () => {
  const cases = {
    'caducado': (a) => { a[0].expired = true; },
    'resumen alterado': (a) => { a[0].digest = `sha256:${'0'.repeat(64)}`; },
    'sin resumen': (a) => { delete a[0].digest; },
    'de otra corrida': (a) => { a[0].workflow_run.id = 49937563817; },
    'de otro commit': (a) => { a[0].workflow_run.head_sha = 'b'.repeat(40); },
    'otro nombre (otra corrida)': (a) => { a[0].name = 'risas-rm-discovery-21'; },
    'duplicado': (a) => { a.push(clone(a[0])); },
    'ausente': (a) => { a.length = 0; },
    'caduca en menos de una hora': (a) => { a[0].expires_at = '2026-12-17T03:30:00Z'; },
  };
  for (const [name, mutate] of Object.entries(cases)) {
    const artifacts = clone(ARTIFACTS);
    mutate(artifacts);
    assert.throws(() => validateRecoveryRun({ run: clone(RUN), jobs: clone(JOBS), artifacts, now: NOW }), /Recuperación rechazada/, name);
  }
});

test('ventana: la autorización caduca a los siete días del despacho', () => {
  const inside = new Date('2026-12-24T00:03:23Z');
  assert.doesNotThrow(() => validateRecoveryRun({ run: clone(RUN), jobs: clone(JOBS), artifacts: clone(ARTIFACTS), now: inside }));
  const after = new Date('2026-12-24T00:03:25Z');
  assert.throws(() => validateRecoveryRun({ run: clone(RUN), jobs: clone(JOBS), artifacts: clone(ARTIFACTS), now: after }), /caducada/);
});

// ---- Archivos del artefacto con una autorización sintética (mismos mecanismos) ----
const RUN_ID = '7a439825-461e-4428-b36e-17556c837778';
function fixtureFiles(mutate = () => {}) {
  const f = {
    'discovery-source-manifest.json': { pipelineRun: { runId: RUN_ID }, sources: ['Ticketplus', 'PuntoTicket', 'Comedy Pass', 'Club San Miguel', 'Ticketealo', 'Palermo Teatro Bar'].map((name) => ({ name, status: name === 'Ticketplus' ? 'incomplete' : 'success' })) },
    'event-evidence-observations.json': { runId: RUN_ID, missingOrIncompleteSources: ['Ticketplus'], observations: [] },
    'persisted-evidence-current.json': { runId: RUN_ID, complete: true, observations: [] },
    'evidence-association-current.json': { runId: RUN_ID, dryRun: false, complete: true, errors: 0, results: [] },
  };
  mutate(f);
  return Object.fromEntries(Object.entries(f).map(([k, v]) => [k, JSON.stringify(v)]));
}
const authFor = (files) => ({ ...AUTH, pipelineRunId: RUN_ID, files: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, sha(v)])) });

test('archivos: con hashes y ejecución correctos se excluye la fuente incompleta', () => {
  const files = fixtureFiles();
  const result = validateArtifactFiles(files, authFor(files));
  assert.deepEqual(result.allowedSources, ['PuntoTicket', 'Comedy Pass', 'Club San Miguel', 'Ticketealo', 'Palermo Teatro Bar']);
  assert.deepEqual(result.excludedSources, ['Ticketplus']);
  assert.equal(result.runId, RUN_ID);
});

test('archivos: alterados, ausentes, de otra ejecución o ilegibles se rechazan', () => {
  const files = fixtureFiles();
  const auth = authFor(files);
  const tampered = { ...files, 'event-evidence-observations.json': files['event-evidence-observations.json'].replace('Ticketplus', 'Nadie') };
  assert.throws(() => validateArtifactFiles(tampered, auth), /hash autorizado/);
  const missing = { ...files }; delete missing['persisted-evidence-current.json'];
  assert.throws(() => validateArtifactFiles(missing, auth), /falta/);
  // Mismo contenido con otra ejecución y hash recalculado: solo la comprobación de ejecución lo detiene.
  for (const name of Object.keys(files)) {
    const other = fixtureFiles((f) => { if (name === 'discovery-source-manifest.json') f[name].pipelineRun.runId = '11111111-1111-4111-8111-111111111111'; else f[name].runId = '11111111-1111-4111-8111-111111111111'; });
    assert.throws(() => validateArtifactFiles(other, authFor(other)), /otra ejecución/, name);
  }
  const garbled = { ...files, 'evidence-association-current.json': '{no es json' };
  assert.throws(() => validateArtifactFiles(garbled, { ...auth, files: { ...auth.files, 'evidence-association-current.json': sha('{no es json') } }), /JSON válido/);
});

test('archivos: una fuente con otro estado, marcada incompleta o no verificable queda fuera; sin fuentes completas se rechaza', () => {
  const files = fixtureFiles((f) => {
    f['discovery-source-manifest.json'].sources.find((s) => s.name === 'Ticketealo').status = 'error';
    f['event-evidence-observations.json'].missingOrIncompleteSources.push('Palermo Teatro Bar');
    f['discovery-source-manifest.json'].sources.push({ name: 'Fuente nueva', status: 'success' });
  });
  const result = validateArtifactFiles(files, authFor(files));
  assert.deepEqual(result.allowedSources, ['PuntoTicket', 'Comedy Pass', 'Club San Miguel']);
  assert.deepEqual(result.excludedSources.sort(), ['Fuente nueva', 'Palermo Teatro Bar', 'Ticketealo', 'Ticketplus']);
  const none = fixtureFiles((f) => { for (const s of f['discovery-source-manifest.json'].sources) s.status = 'error'; });
  assert.throws(() => validateArtifactFiles(none, authFor(none)), /ninguna fuente/);
});

test('alcance: solo vale para la corrida autorizada y su ejecución; rechaza alterado u otro', () => {
  const scope = buildScope({ runId: AUTH.pipelineRunId, allowedSources: ['Comedy Pass', 'Palermo Teatro Bar'], excludedSources: ['Ticketplus'] });
  assert.deepEqual(readScope(scope, AUTH.pipelineRunId), ['Comedy Pass', 'Palermo Teatro Bar']);
  const bad = {
    'otra corrida autorizada': { ...scope, authorizedRunId: 49937563817 },
    'otra ejecución': { ...scope, runId: '11111111-1111-4111-8111-111111111111' },
    'tipo erróneo': { ...scope, kind: 'otro' },
    'versión errónea': { ...scope, version: 2 },
    'sin fuentes': { ...scope, allowedSources: [] },
    'fuente desconocida': { ...scope, allowedSources: ['Comedy Pass', 'Fuente inventada'] },
    'no es lista': { ...scope, allowedSources: 'Comedy Pass' },
    'ausente': undefined,
  };
  for (const [name, value] of Object.entries(bad)) assert.throws(() => readScope(value, AUTH.pipelineRunId), /Recuperación rechazada/, name);
  assert.throws(() => readScope(scope, '11111111-1111-4111-8111-111111111111'), /otra ejecución/, 'el lote corre con otra ejecución');
});

// ---- Selección: alcance y límites ----
const FUTURE = '2027-03-10';
const pairsOf = (source, n, start = 0) => Array.from({ length: n }, (_, i) => ({ observationId: `${source}-o${start + i}`, candidateId: `${source}-c${start + i}`, source, sourceRecordId: `r${start + i}`, eventDate: FUTURE, eventTime: '20:00', dateStatus: 'explicit', synthetic: false }));

test('selección: las fuentes fuera del alcance se omiten con su motivo y los límites no cambian', () => {
  const pairs = [...pairsOf('Ticketplus', 5), ...pairsOf('Comedy Pass', 30), ...pairsOf('Palermo Teatro Bar', 30), ...pairsOf('Club San Miguel', 3)];
  const allowedSources = ['Comedy Pass', 'Palermo Teatro Bar', 'Club San Miguel'];
  const out = selectBatch({ pairs, checkpoint: { entries: {} }, verifierVersion: 'v', now: NOW, options: DEFAULTS, allowedSources });
  assert.equal(out.skipped.source_not_in_scope, 5);
  assert.ok(out.selected.every((p) => allowedSources.includes(p.source)));
  assert.ok(out.selected.length <= 25);
  const per = {}; for (const p of out.selected) per[p.source] = (per[p.source] ?? 0) + 1;
  assert.ok(Object.values(per).every((n) => n <= 10), JSON.stringify(per));
  assert.equal(out.selected.length, 23); // 10 + 10 + 3
  assert.equal(out.skipped.source_limit, 40);
});

test('selección: sin alcance (modo sombra normal) nada cambia y no aparece el nuevo motivo', () => {
  const pairs = [...pairsOf('Ticketplus', 5), ...pairsOf('Comedy Pass', 5)];
  const out = selectBatch({ pairs, checkpoint: { entries: {} }, verifierVersion: 'v', now: NOW, options: DEFAULTS });
  assert.equal(out.selected.length, 10);
  assert.equal(out.skipped.source_not_in_scope, undefined);
});

test('límites del lote: valores por defecto autorizados y topes intactos', () => {
  assert.deepEqual({ ...DEFAULTS }, { maxItems: 25, maxPerSource: 10, budgetMs: 15 * 60_000, sourceIntervalMs: 3000 });
  assert.deepEqual({ ...LIMITS }, { maxItems: 50, maxPerSource: 20, maxBudgetMs: 30 * 60_000, minSourceIntervalMs: 1000 });
  assert.deepEqual(batchOptions({}), { ...DEFAULTS });
  assert.throws(() => batchOptions({ RADARRISAS_BATCH_MAX_ITEMS: '51' }));
  assert.throws(() => batchOptions({ RADARRISAS_BATCH_BUDGET_MS: String(31 * 60_000) }));
});

// ---- Datos reales de la corrida (solo si existe la copia local verificada) ----
const REAL = join(homedir(), 'RadarRisas-backups/staging/shadow/2026-12-17-r4/risas-rm-discovery-22');
const hasReal = existsSync(join(REAL, 'discovery-source-manifest.json'));
test('datos reales de la corrida 49937563816: pasan la guardia y dejan 25 pares sin Ticketplus', { skip: !hasReal && 'copia local del artefacto no disponible' }, () => {
  const read = (name) => readFileSync(join(REAL, name));
  const files = Object.fromEntries(Object.keys(AUTH.files).map((name) => [name, read(name)]));
  const result = validateArtifactFiles(files);
  assert.deepEqual(result.excludedSources, ['Ticketplus']);
  assert.equal(result.allowedSources.length, 5);
  const pairs = buildPairs({ runId: result.runId, observations: JSON.parse(files['event-evidence-observations.json']), persisted: JSON.parse(files['persisted-evidence-current.json']), association: JSON.parse(files['evidence-association-current.json']) });
  const out = selectBatch({ pairs, checkpoint: { entries: {} }, verifierVersion: 'v', now: new Date('2026-12-17T02:00:00Z'), options: DEFAULTS, allowedSources: result.allowedSources });
  assert.ok(out.selected.length <= 25 && out.selected.every((p) => result.allowedSources.includes(p.source)));
  const per = {}; for (const p of out.selected) per[p.source] = (per[p.source] ?? 0) + 1;
  assert.ok(Object.values(per).every((n) => n <= 10));
});
test('datos reales: un archivo alterado de la corrida real se rechaza', { skip: !hasReal && 'copia local del artefacto no disponible' }, () => {
  const files = Object.fromEntries(Object.keys(AUTH.files).map((name) => [name, readFileSync(join(REAL, name))]));
  files['evidence-association-current.json'] = Buffer.concat([files['evidence-association-current.json'], Buffer.from(' ')]);
  assert.throws(() => validateArtifactFiles(files), /hash autorizado/);
});
