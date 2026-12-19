import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { computeCoverageScope, deriveCoverage, scopeDigest, validateCoverageScope, INPUT_FILES, REQUIRED_STEPS, SCOPE_FILE } from '../lib/coverage-scope.mjs';
import { VERIFIABLE_SOURCES, selectBatch } from '../lib/independent-batch.mjs';

const RUN = '7a439825-461e-4428-b36e-17556c837778';
const GH = { repository: 'SebaFloresFuentes/risas-rm', runId: '50344303004', runNumber: '25', sha: '7c7c6caa964e92932792ca38930420c3919ee0b4' };
const okSteps = () => Object.fromEntries([...REQUIRED_STEPS.map((id) => [id, { outcome: 'success' }]), ['ingest_c2', { outcome: 'skipped' }], ['record_c2', { outcome: 'skipped' }], ['associate_c2', { outcome: 'skipped' }]]);
const manifestOf = (statuses = {}, runId = RUN) => ({ sources: VERIFIABLE_SOURCES.map((name) => ({ name, status: statuses[name] ?? 'success', usable: true, found: 5, errors: statuses[name] && statuses[name] !== 'success' ? 1 : 0 })), pipelineRun: { runId } });
const filesOf = ({ statuses, missing = [], runId = RUN, obsRunId = runId, sync = {}, assoc = {} } = {}) => ({
  [INPUT_FILES.manifest]: JSON.stringify(manifestOf(statuses, runId)),
  [INPUT_FILES.observations]: JSON.stringify({ runId: obsRunId, missingOrIncompleteSources: missing, observations: [] }),
  [INPUT_FILES.persisted]: JSON.stringify({ runId, complete: true, observations: [] }),
  [INPUT_FILES.association]: JSON.stringify({ runId, complete: true, dryRun: false, errors: 0, results: [], ...assoc }),
  [INPUT_FILES.syncResult]: JSON.stringify({ mode: 'write', outcome: 'ok_with_warnings', errors: [], retained: [], ...sync.top, summary: { planned: 170, completed: 168, dryRun: 0, errors: 0, retained: 2, violations: 0, ...sync.summary } }),
});
const scopeOf = (opts = {}, steps = okSteps()) => computeCoverageScope({ files: filesOf(opts), steps, github: GH });
const validate = (scope, files, over = {}) => validateCoverageScope({ scopeText: scope === undefined ? undefined : typeof scope === 'string' ? scope : JSON.stringify(scope), files,
  expected: { digest: over.digest ?? scope?.digest, state: over.state ?? scope?.coverageState, pipelineRunId: RUN, github: over.github ?? GH } });

test('todas las fuentes completas: cobertura complete, ingesta correcta y las seis verificables', () => {
  const s = scopeOf();
  assert.equal(s.coverageState, 'complete');
  assert.equal(s.ingestOk, true);
  assert.deepEqual(s.verifiableSources, [...VERIFIABLE_SOURCES].sort());
  assert.deepEqual(s.excludedSources, []);
  assert.equal(s.digest, scopeDigest(s));
});

test('una fuente incompleta por HTTP 404 (Comedy Pass): partial, se excluye solo esa y la ingesta sigue correcta', () => {
  const s = scopeOf({ statuses: { 'Comedy Pass': 'incomplete' } });
  assert.equal(s.coverageState, 'partial');
  assert.equal(s.ingestOk, true);
  assert.ok(!s.verifiableSources.includes('Comedy Pass'));
  assert.equal(s.verifiableSources.length, 5);
  assert.deepEqual(s.excludedSources.map((e) => [e.name, e.status]), [['Comedy Pass', 'incomplete']]);
});

test('varias fuentes incompletas: partial con las completas restantes', () => {
  const s = scopeOf({ statuses: { 'Comedy Pass': 'incomplete', Ticketplus: 'error', 'Palermo Teatro Bar': 'empty_unverified' } });
  assert.equal(s.coverageState, 'partial');
  assert.deepEqual(s.verifiableSources, ['Club San Miguel', 'PuntoTicket', 'Ticketealo']);
  assert.deepEqual(s.excludedSources.map((e) => e.name).sort(), ['Comedy Pass', 'Palermo Teatro Bar', 'Ticketplus']);
});

test('todas las fuentes incompletas: none y ninguna verificable', () => {
  const statuses = Object.fromEntries(VERIFIABLE_SOURCES.map((n) => [n, 'incomplete']));
  const s = scopeOf({ statuses });
  assert.equal(s.coverageState, 'none');
  assert.deepEqual(s.verifiableSources, []);
});

test('una fuente «success» que las observaciones marcan incompleta también se excluye', () => {
  const s = scopeOf({ missing: ['Ticketplus'] });
  assert.equal(s.coverageState, 'partial');
  assert.ok(!s.verifiableSources.includes('Ticketplus'));
  assert.equal(s.excludedSources[0].reason, 'observations_incomplete');
});

test('fuente ausente del manifiesto: excluida (sin cobertura que confirmar)', () => {
  const files = filesOf();
  const m = JSON.parse(files[INPUT_FILES.manifest]);
  m.sources = m.sources.filter((x) => x.name !== 'Ticketealo');
  files[INPUT_FILES.manifest] = JSON.stringify(m);
  const s = computeCoverageScope({ files, steps: okSteps(), github: GH });
  assert.equal(s.coverageState, 'partial');
  assert.deepEqual(s.excludedSources, [{ name: 'Ticketealo', status: 'missing', reason: 'missing_from_manifest' }]);
});

test('fallo de ingesta (cualquier paso previo): ingest_ok=false aunque la cobertura sea parcial', () => {
  for (const id of REQUIRED_STEPS) {
    const steps = okSteps();
    steps[id] = { outcome: id === 'supabase' ? 'skipped' : 'failure' };
    const s = scopeOf({ statuses: { 'Comedy Pass': 'incomplete' } }, steps);
    assert.equal(s.ingestOk, false, id);
    assert.ok(s.reasons.some((r) => r.startsWith(`step_${id}:`)), id);
  }
});

test('un paso de la fixture sintética C.2 que corrió invalida la corrida real', () => {
  const steps = okSteps();
  steps.ingest_c2 = { outcome: 'success' };
  assert.equal(scopeOf({}, steps).ingestOk, false);
});

test('violaciones o errores de identidad/seguridad en la ingesta NO son cobertura', () => {
  for (const sync of [{ summary: { violations: 1 } }, { summary: { errors: 1 } }, { summary: { dryRun: 1 } }, { top: { errors: [{ key: 'x' }] } }, { top: { outcome: 'halted_security_violation' } }, { top: { outcome: 'failed' } }, { top: { mode: 'dry-run' } }]) {
    const s = scopeOf({ statuses: { 'Comedy Pass': 'incomplete' }, sync });
    assert.equal(s.ingestOk, false, JSON.stringify(sync));
    assert.ok(s.reasons.includes('sync_errors_or_violations'));
  }
  for (const assoc of [{ errors: 1 }, { dryRun: true }, { complete: false }]) {
    assert.equal(scopeOf({ statuses: { 'Comedy Pass': 'incomplete' }, assoc }).ingestOk, false, JSON.stringify(assoc));
  }
});

test('estado de fuente desconocido o manifiesto vacío: integridad, no cobertura (none + ingest_ok=false)', () => {
  const s = scopeOf({ statuses: { 'Comedy Pass': 'quarantined' } });
  assert.equal(s.coverageState, 'none');
  assert.equal(s.ingestOk, false);
  const files = filesOf();
  files[INPUT_FILES.manifest] = JSON.stringify({ sources: [], pipelineRun: { runId: RUN } });
  const e = computeCoverageScope({ files, steps: okSteps(), github: GH });
  assert.equal(e.coverageState, 'none');
  assert.equal(e.ingestOk, false);
});

test('archivos ausentes o de otra ejecución: ingest_ok=false', () => {
  const files = filesOf();
  delete files[INPUT_FILES.association];
  assert.equal(computeCoverageScope({ files, steps: okSteps(), github: GH }).ingestOk, false);
  assert.equal(scopeOf({ obsRunId: '11111111-1111-4111-8111-111111111111' }).ingestOk, false);
  assert.equal(computeCoverageScope({ files: {}, steps: {}, github: GH }).coverageState, 'none');
});

test('deriveCoverage es determinista y no depende del orden', () => {
  const m = manifestOf({ 'Comedy Pass': 'incomplete' });
  const a = deriveCoverage(m, { missingOrIncompleteSources: [] });
  m.sources.reverse();
  assert.deepEqual(deriveCoverage(m, { missingOrIncompleteSources: [] }), a);
});

// ---- Validación en el trabajo de verificación ----
test('alcance parcial válido: devuelve solo las fuentes completas y marca partial', () => {
  const opts = { statuses: { 'Comedy Pass': 'incomplete' } };
  const scope = scopeOf(opts);
  const r = validate(scope, filesOf(opts));
  assert.equal(r.partial, true);
  assert.equal(r.state, 'partial');
  assert.ok(!r.allowedSources.includes('Comedy Pass'));
  assert.equal(r.allowedSources.length, 5);
});

test('alcance completo válido: todas las fuentes y partial=false', () => {
  const r = validate(scopeOf(), filesOf());
  assert.equal(r.partial, false);
  assert.equal(r.allowedSources.length, 6);
});

test('artefacto de alcance ausente o ilegible: se detiene', () => {
  const scope = scopeOf();
  assert.throws(() => validate(undefined, filesOf(), { digest: scope.digest, state: 'complete' }), /ausente/);
  assert.throws(() => validate('{no es json', filesOf(), { digest: scope.digest, state: 'complete' }), /ilegible/);
});

test('alcance alterado (contenido o resumen): se detiene', () => {
  const opts = { statuses: { 'Comedy Pass': 'incomplete' } };
  const scope = scopeOf(opts);
  // Cambia las fuentes sin recalcular el resumen.
  const edited = { ...scope, verifiableSources: [...scope.verifiableSources, 'Comedy Pass'].sort() };
  assert.throws(() => validate(edited, filesOf(opts), { digest: scope.digest }), /alterado/);
  // Cambia las fuentes y recalcula el resumen interno: ya no coincide con el publicado por el trabajo.
  const forged = { ...edited }; forged.digest = scopeDigest(forged);
  assert.throws(() => validate(forged, filesOf(opts), { digest: scope.digest }), /resumen publicado/);
  // Aunque el atacante controle también el resumen publicado, se recalcula desde el manifiesto.
  assert.throws(() => validate(forged, filesOf(opts), { digest: forged.digest }), /no coinciden con el manifiesto/);
});

test('alcance de otra corrida (run, número, commit, repositorio): se detiene', () => {
  const scope = scopeOf();
  for (const key of ['runId', 'runNumber', 'sha', 'repository']) {
    assert.throws(() => validate(scope, filesOf(), { github: { ...GH, [key]: 'otro' } }), /otra corrida/, key);
  }
  const other = computeCoverageScope({ files: filesOf(), steps: okSteps(), github: { ...GH, runId: '1' } });
  assert.throws(() => validate(other, filesOf(), { digest: other.digest }), /otra corrida/);
});

test('archivos descargados alterados, ausentes o de otra ejecución: se detiene', () => {
  const opts = { statuses: { 'Comedy Pass': 'incomplete' } };
  const scope = scopeOf(opts);
  const swapped = filesOf({ ...opts, statuses: { 'Comedy Pass': 'success' } });
  assert.throws(() => validate(scope, swapped), /no coincide con el alcance/);
  const missing = filesOf(opts); delete missing[INPUT_FILES.observations];
  assert.throws(() => validate(scope, missing), /falta/);
  assert.throws(() => validate(scope, filesOf({ ...opts, runId: '22222222-2222-4222-8222-222222222222' })), /no coincide|otra ejecución/);
});

test('estado none, ingesta fallida o estado distinto del publicado: no se verifica', () => {
  const none = scopeOf({ statuses: Object.fromEntries(VERIFIABLE_SOURCES.map((n) => [n, 'error'])) });
  assert.throws(() => validate(none, filesOf({ statuses: Object.fromEntries(VERIFIABLE_SOURCES.map((n) => [n, 'error'])) })), /no verificable/);
  const failed = scopeOf({}, { ...okSteps(), shadow_ingest: { outcome: 'failure' } });
  assert.throws(() => validate(failed, filesOf()), /ingesta/);
  const scope = scopeOf();
  assert.throws(() => validate(scope, filesOf(), { state: 'partial' }), /no verificable|distinto/);
});

// ---- Selección del lote ----
const pair = (source, n, day) => ({ observationId: `o-${source}-${n}`, candidateId: `c-${source}-${n}`, source, sourceRecordId: String(n), eventDate: `2027-01-${String(day).padStart(2, '0')}`, eventTime: '20:00', dateStatus: 'confirmed', synthetic: false });
const pairs = [...Array(8)].flatMap((_, i) => VERIFIABLE_SOURCES.map((s) => pair(s, i, 10 + i)));

test('lote: la fuente incompleta no se verifica y las completas rellenan los cupos', () => {
  const allowed = VERIFIABLE_SOURCES.filter((s) => s !== 'Comedy Pass');
  const r = selectBatch({ pairs, checkpoint: { entries: {} }, verifierVersion: 'v', now: new Date('2026-12-18T00:00:00Z'), coverageSources: allowed });
  assert.ok(r.selected.length > 0);
  assert.ok(r.selected.every((p) => p.source !== 'Comedy Pass'));
  assert.equal(r.skipped.source_incomplete_coverage, 8);
  assert.ok(r.selected.length <= 25);
  assert.ok(Math.max(...Object.values(r.selected.reduce((m, p) => ({ ...m, [p.source]: (m[p.source] ?? 0) + 1 }), {}))) <= 10);
});

test('lote: sin alcance el comportamiento es idéntico al actual (no regresión)', () => {
  const base = selectBatch({ pairs, checkpoint: { entries: {} }, verifierVersion: 'v', now: new Date('2026-12-18T00:00:00Z') });
  const withAll = selectBatch({ pairs, checkpoint: { entries: {} }, verifierVersion: 'v', now: new Date('2026-12-18T00:00:00Z'), coverageSources: [...VERIFIABLE_SOURCES] });
  assert.deepEqual(withAll.selected, base.selected);
  assert.equal(base.skipped.source_incomplete_coverage, undefined);
});

test('lote: observaciones antiguas de la fuente incompleta no sustituyen a las actuales (solo se ven los pares de esta corrida y se excluyen por fuente)', () => {
  const old = { ...pair('Comedy Pass', 99, 5), observationId: 'o-viejo' };
  const r = selectBatch({ pairs: [...pairs, old], checkpoint: { entries: {} }, verifierVersion: 'v', now: new Date('2026-12-18T00:00:00Z'), coverageSources: VERIFIABLE_SOURCES.filter((s) => s !== 'Comedy Pass') });
  assert.ok(!r.selected.some((p) => p.observationId === 'o-viejo'));
});

test('con todas las fuentes excluidas (alcance vacío) no se selecciona nada', () => {
  const r = selectBatch({ pairs, checkpoint: { entries: {} }, verifierVersion: 'v', now: new Date('2026-12-18T00:00:00Z'), coverageSources: [] });
  assert.equal(r.selected.length, 0);
});

// ---- Flujo de trabajo ----
const text = readFileSync(new URL('../../.github/workflows/staging-discover-events.yml', import.meta.url), 'utf8');
const job = (name) => {
  const start = text.indexOf(`\n  ${name}:\n`);
  assert.ok(start >= 0, `existe ${name}`);
  const next = text.slice(start + 3).search(/\n  [a-z][\w-]*:\n/);
  return text.slice(start, next < 0 ? undefined : start + 3 + next);
};
const jobIf = (name) => job(name).match(/\n    if: (.+)\n/)[1];
const evalIf = (expr, ctx) => {
  const body = expr.replace(/always\(\)/g, 'true').replace(/!=/g, '!==').replace(/([^!=])==([^=])/g, '$1===$2');
  assert.ok(!/[^\w\s.'()!=&|-]/.test(body.replace(/'[^']*'/g, "''")), `expresión no soportada: ${body}`);
  return new Function('github', 'inputs', 'needs', `return (${body});`)(ctx.github, ctx.inputs, ctx.needs);
};
const OWNER = { event_name: 'workflow_dispatch', ref: 'refs/heads/codex/fase2-p0', actor_id: '49701603', actor: 'owner', triggering_actor: 'owner' };
const INPUTS = { write_enabled: true, shadow_mode: true, c2_synthetic_run: false, trigger: 'manual', verify_only_run_id: '' };
const shadowRuns = (result, outputs = {}, over = {}) => evalIf(jobIf('shadow-verify'), { github: { ...OWNER, ...over.github }, inputs: { ...INPUTS, ...over.inputs }, needs: { discover: { result, outputs } } });

test('shadow-verify: se ejecuta con discover exitoso o fallido SOLO por cobertura parcial con ingesta correcta', () => {
  assert.equal(shadowRuns('success'), true);
  assert.equal(shadowRuns('failure', { ingest_ok: 'true', coverage_state: 'partial' }), true);
});

test('shadow-verify: cualquier otro resultado de discover la omite (ingesta, cobertura none/complete, cancelación, omisión, salidas ausentes)', () => {
  assert.equal(shadowRuns('failure', { ingest_ok: 'false', coverage_state: 'partial' }), false);
  assert.equal(shadowRuns('failure', { ingest_ok: 'true', coverage_state: 'none' }), false);
  assert.equal(shadowRuns('failure', { ingest_ok: 'true', coverage_state: 'complete' }), false);
  assert.equal(shadowRuns('failure', { ingest_ok: '', coverage_state: '' }), false);
  assert.equal(shadowRuns('failure', {}), false);
  assert.equal(shadowRuns('cancelled', { ingest_ok: 'true', coverage_state: 'partial' }), false);
  assert.equal(shadowRuns('skipped', { ingest_ok: 'true', coverage_state: 'partial' }), false);
});

test('shadow-verify conserva las demás condiciones: solo el propietario, despacho manual, modo sombra con escritura, sin sintética ni programador', () => {
  const partial = { ingest_ok: 'true', coverage_state: 'partial' };
  assert.equal(shadowRuns('failure', partial, { github: { actor_id: '1' } }), false);
  assert.equal(shadowRuns('failure', partial, { github: { triggering_actor: 'otro' } }), false);
  assert.equal(shadowRuns('failure', partial, { github: { event_name: 'push' } }), false);
  assert.equal(shadowRuns('failure', partial, { github: { ref: 'refs/heads/main' } }), false);
  for (const over of [{ shadow_mode: false }, { write_enabled: false }, { c2_synthetic_run: true }, { trigger: 'external_schedule' }]) {
    assert.equal(shadowRuns('failure', partial, { inputs: over }), false, JSON.stringify(over));
  }
});

test('se conserva la aprobación independiente: shadow-verify sigue en el entorno staging-verifier y valida el alcance dentro del trabajo aprobado', () => {
  const j = job('shadow-verify');
  assert.match(j, /\n {4}environment: staging-verifier\n/);
  assert.ok(j.indexOf('Validar alcance de cobertura de esta corrida') > 0 && j.indexOf('Verificar por lotes') > j.indexOf('Validar alcance de cobertura de esta corrida'));
  assert.match(j, /RADARRISAS_COVERAGE_SCOPE_REQUIRED: 'true'/);
  assert.match(j, /RADARRISAS_COVERAGE_DIGEST: \$\{\{ needs\.discover\.outputs\.scope_digest \}\}/);
  assert.doesNotMatch(job('discover'), /staging-verifier/);
});

test('el paso de cobertura de discover no se relaja: sigue fallando, sin continue-on-error, y el cálculo del alcance va antes', () => {
  assert.doesNotMatch(text, /continue-on-error/);
  const d = job('discover');
  const cover = d.indexOf('- name: Señalar cobertura incompleta');
  assert.ok(cover > 0);
  const block = d.slice(cover, d.indexOf('- name: Publicar resumen'));
  assert.match(block, /if: always\(\)/);
  assert.match(block, /process\.exitCode=1/);
  assert.ok(d.indexOf('id: scope') > 0 && d.indexOf('id: scope') < d.indexOf('- name: Guardar resultados') && d.indexOf('- name: Guardar resultados') < cover);
  assert.match(d, /data\/coverage-scope\.json/);
});

test('Healthchecks: el aviso sigue en discover con el estado real del trabajo (/fail ante cobertura incompleta) y no hay ping de éxito en verificación ni resultado-global', () => {
  const d = job('discover');
  const hc = d.slice(d.indexOf('- name: Notificar a Healthchecks (staging)'));
  assert.match(hc, /if: always\(\)/);
  assert.match(hc, /JOB_STATUS: \$\{\{ job\.status \}\}/);
  assert.match(hc, /suffix="\/fail"/);
  assert.ok(d.indexOf('Notificar a Healthchecks (staging)') > d.indexOf('- name: Señalar cobertura incompleta'));
  for (const name of ['shadow-verify', 'resultado-global']) assert.doesNotMatch(job(name), /HEALTHCHECKS|hc-ping/);
});

test('resultado-global: sin secretos ni entornos, solo despacho manual de la rama de staging y no se crea si discover se omitió', () => {
  const j = job('resultado-global');
  assert.doesNotMatch(j, /secrets\./);
  assert.doesNotMatch(j, /\n {4}environment:/);
  assert.match(jobIf('resultado-global'), /github\.event_name == 'workflow_dispatch'/);
  assert.match(jobIf('resultado-global'), /github\.ref == 'refs\/heads\/codex\/fase2-p0'/);
  const run = (discover, verify) => evalIf(jobIf('resultado-global'), { github: OWNER, inputs: INPUTS, needs: { discover: { result: discover, outputs: {} }, 'shadow-verify': { result: verify } } });
  assert.equal(run('failure', 'success'), true);
  assert.equal(run('skipped', 'skipped'), false);
});

// Ejecuta el script real del trabajo con una matriz de resultados.
const globalScript = (() => {
  const j = job('resultado-global');
  const body = j.slice(j.indexOf('        run: |\n') + '        run: |\n'.length);
  return body.split('\n').map((l) => l.replace(/^ {10}/, '')).join('\n');
})();
const runGlobal = (discover, verify, state = 'partial', ingest = 'true') => {
  const r = spawnSync('bash', ['-ec', globalScript], { encoding: 'utf8', env: { PATH: process.env.PATH, DISCOVER_RESULT: discover, VERIFY_RESULT: verify, COVERAGE_STATE: state, INGEST_OK: ingest, GITHUB_STEP_SUMMARY: '/dev/null' } });
  return r.status;
};

test('resultado global: sigue FALLIDO con cobertura incompleta aunque las demás fuentes se verifiquen bien', () => {
  assert.equal(runGlobal('failure', 'success'), 1);
});

test('resultado global: éxito solo con discover exitoso y verificación exitosa u omitida', () => {
  assert.equal(runGlobal('success', 'success', 'complete'), 0);
  assert.equal(runGlobal('success', 'skipped', 'complete'), 0);
});

test('resultado global: aprobación de staging-verifier rechazada (verificación fallida o cancelada) o discover no exitoso => fallido', () => {
  assert.equal(runGlobal('failure', 'failure'), 1);
  assert.equal(runGlobal('failure', 'cancelled'), 1);
  assert.equal(runGlobal('success', 'failure', 'complete'), 1);
  assert.equal(runGlobal('success', 'cancelled', 'complete'), 1);
  assert.equal(runGlobal('cancelled', 'skipped', ''), 1);
  assert.equal(runGlobal('failure', 'skipped', 'none', 'true'), 1);
});

test('simulación del ciclo 2 (Comedy Pass incompleta por HTTP 404): verificación parcial de las cinco fuentes completas y ejecución global roja', () => {
  const opts = { statuses: { 'Comedy Pass': 'incomplete' } };
  const scope = scopeOf(opts);
  // discover falla (cobertura) con ingesta correcta => shadow-verify corre.
  assert.equal(shadowRuns('failure', { ingest_ok: String(scope.ingestOk), coverage_state: scope.coverageState }), true);
  const v = validate(scope, filesOf(opts));
  const r = selectBatch({ pairs, checkpoint: { entries: {} }, verifierVersion: 'v', now: new Date('2026-12-18T00:00:00Z'), coverageSources: v.allowedSources });
  assert.ok(r.selected.length > 0 && r.selected.every((p) => p.source !== 'Comedy Pass'));
  assert.equal(runGlobal('failure', 'success', scope.coverageState, String(scope.ingestOk)), 1);
});

test('simulación de R4 (Ticketplus incompleta): mismo comportamiento, solo se excluye Ticketplus', () => {
  const opts = { statuses: { Ticketplus: 'incomplete' } };
  const scope = scopeOf(opts);
  assert.equal(scope.coverageState, 'partial');
  assert.deepEqual(scope.excludedSources.map((e) => e.name), ['Ticketplus']);
  assert.equal(validate(scope, filesOf(opts)).allowedSources.length, 5);
});

test('el lote exige el alcance por cobertura en el flujo de staging y es excluyente con la recuperación B', () => {
  const batch = readFileSync(new URL('../verify-independent-batch-staging.mjs', import.meta.url), 'utf8');
  assert.match(batch, /RADARRISAS_COVERAGE_SCOPE_REQUIRED === 'true'/);
  assert.match(batch, /son excluyentes/);
  assert.match(batch, /coverageSources: coverageScope\?\.allowedSources \?\? null/);
  assert.match(batch, /'\.\/lib\/coverage-scope\.mjs'/);
  assert.equal(SCOPE_FILE, 'coverage-scope.json');
});

test('no se amplía ni se reutiliza el mecanismo temporal B', () => {
  const lib = readFileSync(new URL('../lib/coverage-scope.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(lib, /verify-source-run-guard|RECOVERY_AUTHORIZATION|verify_only/);
  assert.match(job('shadow-verify'), /RADARRISAS_COVERAGE_SCOPE_REQUIRED/);
  assert.doesNotMatch(job('shadow-verify'), /verify_only|verify-scope/);
});

test('resultado de ingesta sin resumen: no es válido', () => {
  const files = { ...filesOf(), [INPUT_FILES.syncResult]: JSON.stringify({ mode: 'write', errors: [] }) };
  assert.equal(computeCoverageScope({ files, steps: okSteps(), github: GH }).ingestOk, false);
});

test('formas históricas de supabase-sync-result.json (sin violations ni outcome) siguen siendo válidas; sin resumen no lo son', () => {
  const legacy = (summary) => ({ files: { ...filesOf(), [INPUT_FILES.syncResult]: JSON.stringify({ mode: 'write', errors: [], summary }) } });
  assert.equal(computeCoverageScope({ ...legacy({ planned: 162, completed: 162, dryRun: 0, errors: 0 }), steps: okSteps(), github: GH }).ingestOk, true);
  assert.equal(computeCoverageScope({ ...legacy({ planned: 175, completed: 173, dryRun: 0, errors: 2 }), steps: okSteps(), github: GH }).ingestOk, false);
});

test('todos los pasos exigidos y los exclusivos de C.2 existen con ese id en el trabajo discover (sin deriva)', () => {
  const d = job('discover');
  for (const id of [...REQUIRED_STEPS, 'ingest_c2', 'record_c2', 'associate_c2', 'shadow_ingest']) assert.match(d, new RegExp(`\\n {8}id: ${id}\\n`), id);
  // Todo paso previo al cálculo del alcance con id propio queda cubierto: no hay pasos intermedios sin controlar.
  const before = d.slice(0, d.indexOf('id: scope'));
  const ids = [...before.matchAll(/\n {8}id: (\w+)\n/g)].map((m) => m[1]);
  const covered = new Set([...REQUIRED_STEPS, 'ingest_c2', 'record_c2', 'associate_c2']);
  assert.deepEqual(ids.filter((id) => !covered.has(id)), []);
});
