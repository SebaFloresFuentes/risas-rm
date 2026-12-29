import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { applySync } from '../lib/apply-sync.mjs';
import {
  ALLOWED_RETENTION_REASONS, EXIT, OUTCOME, HARD_MAX_RETENTIONS, STAGING_PROJECT,
  classifyRpcResult, isSecurityViolation, resolveTolerance,
} from '../lib/ingest-outcome.mjs';
import { retainedIdentityKeys, isRetainedObservation } from '../lib/retained-identities.mjs';

const D5_ENV = Object.freeze({
  RADARRISAS_SHADOW_MODE: 'true',
  RADARRISAS_SOURCE_ID_TRANSITION: 'true',
  RADARRISAS_CANDIDATES_ONLY: 'true',
  RADARRISAS_EXPECTED_SUPABASE_PROJECT: STAGING_PROJECT,
});
const LEGACY_ENV = Object.freeze({ RADARRISAS_CANDIDATES_ONLY: 'true' });

const action = (id, extra = {}) => ({
  action: 'source_history_check_required',
  rpc: 'radarrisas_ingest_source_candidate_v2',
  idempotencyKey: `origin:v1:${id}|performance:v1:${id}`,
  candidate: {
    comedian: 'X', show: null, event_date: '2027-01-15', event_time: '20:00', venue: 'Club', ticket_provider: 'Comedy Pass',
    source_id: id, source_namespace: 'comedy pass', source_id_verified: true, issues: [], ...extra,
  },
});
const planOf = (ids) => ({ candidateActions: ids.map((id) => action(id)), historyObservations: [] });

// RPC falso: `behavior[id]` decide la respuesta de la ingesta; registra cada llamada.
function fakeRpc(behavior = {}) {
  const calls = [];
  const callRpc = async (name, body) => {
    calls.push({ name, id: body?.p_candidate?.source_id });
    if (name === 'radarrisas_classify_candidate_history_v3') {
      const b = behavior[body.p_candidate.source_id];
      if (b?.classifyThrows) throw b.classifyThrows;
      return { status: 'same_source_record' };
    }
    if (name === 'radarrisas_ingest_source_candidate_v2' || name === 'radarrisas_ingest_source_candidate_v1') {
      const b = behavior[body.p_candidate.source_id] ?? { result: { status: 'existing_candidate', id: 'c' } };
      if (b.throws) throw b.throws;
      return b.result;
    }
    throw new Error(`RPC inesperada ${name}`);
  };
  return { callRpc, calls };
}
const retention = (reason) => ({ result: { status: 'identity_review_required', ...(reason === undefined ? {} : { reason }) } });
const httpError = (status, message) => Object.assign(new Error(message), { status });
const run = (ids, behavior, env = D5_ENV, writeEnabled = true) => {
  const rpc = fakeRpc(behavior);
  return applySync({
    plan: planOf(ids), writeEnabled, env,
    deps: { callRpc: rpc.callRpc, candidateRpcPayload: (a) => a.candidate, observationRpcPayload: (o) => o },
  }).then((out) => ({ ...out, calls: rpc.calls }));
};
const ids = (n, prefix = 'r') => Array.from({ length: n }, (_, i) => `${prefix}${i}`);
const ingestCalls = (calls) => calls.filter((c) => c.name.startsWith('radarrisas_ingest')).map((c) => c.id);

test('0 retenciones: sin incidencias, salida 0', async () => {
  const { report, exitCode } = await run(ids(5));
  assert.equal(report.outcome, OUTCOME.OK);
  assert.equal(exitCode, EXIT.OK);
  assert.deepEqual(report.summary, { planned: 5, completed: 5, dryRun: 0, errors: 0, retained: 0, violations: 0 });
});

test('1 retención con motivo permitido: completada con advertencias, motivo y trazabilidad conservados', async () => {
  const { report, exitCode, calls } = await run(ids(4), { r1: retention('ambiguous_legacy_candidates') });
  assert.equal(report.outcome, OUTCOME.WARNINGS);
  assert.equal(exitCode, EXIT.OK);
  assert.equal(report.errors.length, 0);
  assert.equal(report.retained.length, 1);
  const [item] = report.retained;
  assert.equal(item.reason, 'ambiguous_legacy_candidates');
  assert.equal(item.status, 'identity_review_required');
  assert.equal(item.key, 'origin:v1:r1|performance:v1:r1');
  assert.equal(item.source_record_id, 'r1');
  assert.equal(item.source_namespace, 'comedy pass');
  assert.ok(item.detectedAt);
  // La retenida solo llegó a clasificar e ingerir una vez: ninguna RPC adicional (candidata, revisión débil, vínculo).
  assert.equal(calls.filter((c) => c.id === 'r1').length, 2);
  assert.equal(report.results.filter((r) => r.key === item.key).length, 0, 'una retenida no figura como completada');
  assert.equal(report.summary.planned, 4);
});

test('regresión R3: 175 registros con 2 retenciones legítimas; los demás continúan y la salida es 0', async () => {
  const all = ids(175);
  const behavior = { r40: retention('ambiguous_legacy_candidates'), r120: retention('ambiguous_legacy_candidates') };
  const { report, exitCode, calls } = await run(all, behavior);
  assert.equal(report.summary.planned, 175);
  assert.equal(report.summary.completed, 173);
  assert.equal(report.summary.retained, 2);
  assert.equal(report.summary.errors, 0);
  assert.equal(exitCode, EXIT.OK);
  assert.equal(report.outcome, OUTCOME.WARNINGS);
  // Continuó después de cada retenida: se ingirieron los 175.
  assert.equal(ingestCalls(calls).length, 175);
  assert.equal(ingestCalls(calls).at(-1), 'r174');
  // Con el comportamiento anterior (sin tolerancia) el mismo caso falla, como R3.
  const legacy = await run(all, behavior, LEGACY_ENV);
  assert.equal(legacy.exitCode, EXIT.FAILED);
  assert.equal(legacy.report.summary.errors, 2);
});

test('límite de retenciones: 2 y 10 pasan; 11 detiene el procesamiento', async () => {
  const mk = (n) => Object.fromEntries(ids(n).map((id) => [id, retention('provider_mismatch')]));
  for (const n of [2, HARD_MAX_RETENTIONS]) {
    const { report, exitCode } = await run(ids(n + 5), mk(n));
    assert.equal(report.outcome, OUTCOME.WARNINGS, `n=${n}`);
    assert.equal(exitCode, EXIT.OK);
    assert.equal(report.summary.retained, n);
  }
  const over = await run(ids(30), mk(11));
  assert.equal(over.report.outcome, OUTCOME.LIMIT);
  assert.equal(over.exitCode, EXIT.FAILED);
  assert.equal(over.report.halted.class, 'retention_limit');
  assert.equal(over.report.summary.retained, 11);
  assert.ok(ingestCalls(over.calls).length <= 11, 'tras el máximo no se procesan más registros');
});

test('el máximo es configurable solo hacia abajo y se valida', async () => {
  const mk = (n) => Object.fromEntries(ids(n).map((id) => [id, retention('revoked_link')]));
  const low = await run(ids(10), mk(3), { ...D5_ENV, RADARRISAS_MAX_IDENTITY_RETENTIONS: '2' });
  assert.equal(low.report.outcome, OUTCOME.LIMIT);
  assert.equal(low.report.maxRetentions, 2);
  const zero = await run(ids(3), mk(1), { ...D5_ENV, RADARRISAS_MAX_IDENTITY_RETENTIONS: '0' });
  assert.equal(zero.report.outcome, OUTCOME.LIMIT, 'con máximo 0 cualquier retención detiene');
  await assert.rejects(() => run(ids(1), {}, { ...D5_ENV, RADARRISAS_MAX_IDENTITY_RETENTIONS: String(HARD_MAX_RETENTIONS + 1) }), /no puede superar/);
  await assert.rejects(() => run(ids(1), {}, { ...D5_ENV, RADARRISAS_MAX_IDENTITY_RETENTIONS: '-1' }), /entero/);
  await assert.rejects(() => run(ids(1), {}, { ...D5_ENV, RADARRISAS_MAX_IDENTITY_RETENTIONS: 'diez' }), /entero/);
});

test('retención con motivo desconocido, vacío o ausente detiene el flujo sin deducir el motivo', async () => {
  for (const reason of ['motivo_nuevo', '', undefined, 42]) {
    const { report, exitCode, calls } = await run(ids(6), { r2: retention(reason) });
    assert.equal(report.outcome, OUTCOME.UNKNOWN, String(reason));
    assert.equal(exitCode, EXIT.UNKNOWN_RETENTION);
    assert.equal(report.summary.retained, 0, 'no se acepta como retención legítima');
    assert.equal(report.halted.class, 'unknown_retention');
    assert.ok(ingestCalls(calls).length <= 3, 'se detiene de inmediato');
  }
  assert.deepEqual(classifyRpcResult({ status: 'identity_review_required' }, { enabled: true, max: 10 }), { class: 'unknown_retention', status: 'identity_review_required', reason: null });
});

test('una violación de seguridad detiene de inmediato aunque queden registros válidos', async () => {
  for (const error of [httpError(403, 'RPC x falló con HTTP 403: permiso denegado'), httpError(401, 'RPC x falló con HTTP 401'), new Error('Acceso de automatización no autorizado'), new Error('Supabase Auth emitió el rol inesperado anon.')]) {
    const { report, exitCode, calls } = await run(ids(8), { r3: { throws: error } });
    assert.equal(report.outcome, OUTCOME.VIOLATION);
    assert.equal(exitCode, EXIT.SECURITY_VIOLATION);
    assert.equal(report.summary.violations, 1);
    assert.equal(report.halted.class, 'security_violation');
    assert.equal(report.summary.completed, 3, 'lo ya procesado se conserva en el informe');
    assert.deepEqual(ingestCalls(calls), ['r0', 'r1', 'r2', 'r3'], 'no se procesa nada después');
  }
  // También cuando la violación ocurre en la clasificación previa a la ingesta.
  const early = await run(ids(5), { r1: { classifyThrows: httpError(403, 'RPC c falló con HTTP 403') } });
  assert.equal(early.exitCode, EXIT.SECURITY_VIOLATION);
  assert.deepEqual(ingestCalls(early.calls), ['r0']);
});

test('un error técnico real falla la ejecución pero no detiene a los demás registros', async () => {
  for (const error of [httpError(500, 'RPC x falló con HTTP 500'), new Error('fetch failed'), httpError(422, 'RPC x falló con HTTP 422')]) {
    const { report, exitCode, calls } = await run(ids(6), { r2: { throws: error }, r4: retention('different_source_identity') });
    assert.equal(report.outcome, OUTCOME.FAILED);
    assert.equal(exitCode, EXIT.FAILED);
    assert.equal(report.summary.errors, 1);
    assert.equal(report.summary.retained, 1);
    assert.equal(ingestCalls(calls).length, 6);
  }
});

test('sin la configuración exacta el comportamiento anterior se mantiene (retención = error, informe con su forma original)', async () => {
  const { report, exitCode } = await run(ids(3), { r1: retention('ambiguous_legacy_candidates') }, LEGACY_ENV);
  assert.equal(exitCode, EXIT.FAILED);
  assert.deepEqual(Object.keys(report), ['generatedAt', 'mode', 'writesEnabled', 'summary', 'results', 'errors'], 'misma forma que antes: sin campos nuevos');
  assert.deepEqual(Object.keys(report.summary), ['planned', 'completed', 'dryRun', 'errors']);
  assert.equal(report.errors[0].message, 'La RPC retuvo el registro: identity_review_required');
  assert.equal(report.errors[0].reason, 'ambiguous_legacy_candidates', 'el motivo se añade aparte sin cambiar el mensaje');
  assert.equal(report.summary.planned, 3);
  // 'false' explícito equivale a ausente.
  const off = await run(ids(2), { r0: retention('revoked_link') }, { ...D5_ENV, RADARRISAS_IDENTITY_RETENTION_TOLERANCE: 'false' });
  assert.equal(off.exitCode, EXIT.FAILED);
  assert.equal(off.report.outcome, undefined);
});

test('fuera del modo nuevo una violación NO detiene el bucle (comportamiento anterior: error y continuar, salida 1)', async () => {
  const { report, exitCode, calls } = await run(ids(5), { r1: { throws: httpError(403, 'RPC x falló con HTTP 403') } }, LEGACY_ENV);
  assert.equal(exitCode, EXIT.FAILED);
  assert.equal(report.halted, undefined);
  assert.equal(ingestCalls(calls).length, 5, 'procesa todos, como antes');
  assert.equal(report.summary.errors, 1);
});

test('la tolerancia exige explícitamente el modo sombra además de D5, staging, escritura, solo candidatas y sin C.2', async () => {
  const noShadow = { ...D5_ENV, RADARRISAS_SHADOW_MODE: undefined };
  assert.deepEqual(resolveTolerance(noShadow, { writeEnabled: true, c2Synthetic: false }), { enabled: false, max: 0 });
  assert.throws(() => resolveTolerance({ ...noShadow, RADARRISAS_IDENTITY_RETENTION_TOLERANCE: 'true' }, { writeEnabled: true, c2Synthetic: false }), /modo sombra/);
  assert.deepEqual(resolveTolerance({ ...D5_ENV, RADARRISAS_SHADOW_MODE: 'false' }, { writeEnabled: true, c2Synthetic: false }), { enabled: false, max: 0 });
  // Sin modo sombra una retención es un error (comportamiento anterior), no una advertencia.
  const out = await run(ids(3), { r1: retention('ambiguous_legacy_candidates') }, noShadow);
  assert.equal(out.exitCode, EXIT.FAILED);
  assert.equal(out.report.retained, undefined);
  // Cada condición por separado la desactiva (matriz), nunca la activa.
  const vars = ['RADARRISAS_SHADOW_MODE', 'RADARRISAS_SOURCE_ID_TRANSITION', 'RADARRISAS_CANDIDATES_ONLY', 'RADARRISAS_EXPECTED_SUPABASE_PROJECT'];
  for (const name of vars) assert.equal(resolveTolerance({ ...D5_ENV, [name]: undefined }, { writeEnabled: true, c2Synthetic: false }).enabled, false, name);
  assert.equal(resolveTolerance(D5_ENV, { writeEnabled: false, c2Synthetic: false }).enabled, false);
  assert.equal(resolveTolerance(D5_ENV, { writeEnabled: true, c2Synthetic: true }).enabled, false);
});

test('no puede activarse en producción: proyecto, variables y workflows', () => {
  const prodEnv = { RADARRISAS_SHADOW_MODE: 'true', RADARRISAS_SOURCE_ID_TRANSITION: 'true', RADARRISAS_CANDIDATES_ONLY: 'true', RADARRISAS_EXPECTED_SUPABASE_PROJECT: 'jfvvawackvodlvhrcndl' };
  assert.equal(resolveTolerance(prodEnv, { writeEnabled: true, c2Synthetic: false }).enabled, false, 'ni con todas las variables si el proyecto es producción');
  assert.equal(resolveTolerance({ ...prodEnv, RADARRISAS_EXPECTED_SUPABASE_PROJECT: undefined }, { writeEnabled: true, c2Synthetic: false }).enabled, false, 'ni sin proyecto esperado');
  for (const file of ['discover-events.yml', 'verify-commercial.yml']) {
    const text = readFileSync(new URL(`../../.github/workflows/${file}`, import.meta.url), 'utf8');
    assert.doesNotMatch(text, /SHADOW_MODE|SOURCE_ID_TRANSITION|IDENTITY_RETENTION|MAX_IDENTITY_RETENTIONS/, file);
  }
});

test('la tolerancia se deriva solo de D5 y sus condiciones; el interruptor de apagado la desactiva', async () => {
  assert.equal(resolveTolerance(D5_ENV, { writeEnabled: true, c2Synthetic: false }).enabled, true);
  assert.equal(resolveTolerance({ ...D5_ENV, RADARRISAS_IDENTITY_RETENTION_TOLERANCE: 'false' }, { writeEnabled: true, c2Synthetic: false }).enabled, false);
  // Producción, ensayo sin D5, C.2 sintética o sin escritura: sin tolerancia y sin error.
  for (const [env, w, c2] of [[{ ...D5_ENV, RADARRISAS_EXPECTED_SUPABASE_PROJECT: 'jfvvawackvodlvhrcndl' }, true, false], [{ ...D5_ENV, RADARRISAS_SOURCE_ID_TRANSITION: 'false' }, true, false], [D5_ENV, false, false], [D5_ENV, true, true], [{}, true, false]]) {
    assert.deepEqual(resolveTolerance(env, { writeEnabled: w, c2Synthetic: c2 }), { enabled: false, max: 0 });
  }
});

test('pedir la tolerancia fuera de staging, D5, solo-candidatas o escritura es una mala configuración (fail-closed)', async () => {
  const bad = [
    { ...D5_ENV, RADARRISAS_EXPECTED_SUPABASE_PROJECT: 'jfvvawackvodlvhrcndl' },
    { ...D5_ENV, RADARRISAS_EXPECTED_SUPABASE_PROJECT: undefined },
    { ...D5_ENV, RADARRISAS_SOURCE_ID_TRANSITION: 'false' },
    { ...D5_ENV, RADARRISAS_CANDIDATES_ONLY: 'false' },
  ].map((env) => ({ ...env, RADARRISAS_IDENTITY_RETENTION_TOLERANCE: 'true' }));
  for (const env of bad) await assert.rejects(() => run(ids(1), {}, env), /tolerancia/);
  await assert.rejects(() => run(ids(1), {}, { ...D5_ENV, RADARRISAS_IDENTITY_RETENTION_TOLERANCE: 'yes' }), /true o false/);
  await assert.rejects(() => run(ids(1), {}, { ...D5_ENV, RADARRISAS_IDENTITY_RETENTION_TOLERANCE: 'true' }, false), /escritura habilitada/);
  assert.throws(() => resolveTolerance({ ...D5_ENV, RADARRISAS_IDENTITY_RETENTION_TOLERANCE: 'true' }, { writeEnabled: true, c2Synthetic: true }), /sin C\.2 sintética/);
});

test('conflict, conflict_review e history_review_required siguen siendo errores aun con tolerancia', async () => {
  for (const status of ['conflict', 'conflict_review', 'history_review_required']) {
    const { report, exitCode } = await run(ids(2), { r0: { result: { status, reason: 'ambiguous_legacy_candidates' } } });
    assert.equal(exitCode, EXIT.FAILED, status);
    assert.equal(report.retained.length, 0);
    assert.equal(report.errors.length, 1);
  }
});

test('la lista blanca contiene exactamente los motivos de la RPC v2 y cada uno se acepta', async () => {
  assert.deepEqual([...ALLOWED_RETENTION_REASONS].sort(), ['ambiguous_legacy_candidates', 'candidate_already_linked', 'different_source_identity', 'partial_legacy_match', 'provider_mismatch', 'revoked_link']);
  const migration = readFileSync(new URL('../../supabase/migrations/202612070002_source_identity_transition.sql', import.meta.url), 'utf8');
  const inSql = [...migration.matchAll(/'identity_review_required', 'reason', '([a-z_]+)'/g)].map((m) => m[1]).sort();
  assert.deepEqual(inSql, [...ALLOWED_RETENTION_REASONS].sort(), 'la lista blanca coincide con la RPC');
  for (const reason of ALLOWED_RETENTION_REASONS) {
    const { report } = await run(ids(1), { r0: retention(reason) });
    assert.equal(report.retained[0].reason, reason);
  }
});

test('idempotencia desde el estado posterior a R3: 51 vínculos y 12 candidatas ya incorporadas no se repiten', async () => {
  // Base simulada: 71 existentes, 51 heredadas por vincular, 12 nuevas, 29 ya vinculadas, 10 de observación/revisión, 2 retenidas.
  const groups = { existing: ids(71, 'e'), legacy: ids(51, 'l'), fresh: ids(12, 'n'), linked: ids(29, 'k'), observed: ids(10, 'o'), held: ids(2, 'h') };
  const all = Object.values(groups).flat();
  const db = { links: new Set(), candidates: new Set(), writes: 0 };
  const callRpc = async (name, body) => {
    const id = body.p_candidate.source_id;
    if (name === 'radarrisas_classify_candidate_history_v3') return { status: groups.fresh.includes(id) ? 'review_required' : 'same_source_record' };
    if (groups.held.includes(id)) return { status: 'identity_review_required', reason: 'ambiguous_legacy_candidates' };
    if (groups.legacy.includes(id)) { if (db.links.has(id)) return { status: 'existing_candidate', identity: 'linked' }; db.links.add(id); db.writes += 1; return { status: 'existing_candidate', identity: 'linked_now' }; }
    if (groups.fresh.includes(id)) { if (db.candidates.has(id)) return { status: 'existing_candidate', identity: 'source_record' }; db.candidates.add(id); db.writes += 1; return { status: 'inserted' }; }
    return { status: 'existing_candidate' };
  };
  // Estado posterior a R3: los 51 vínculos y las 12 candidatas ya existen.
  groups.legacy.forEach((id) => db.links.add(id)); groups.fresh.forEach((id) => db.candidates.add(id)); db.writes = 0;
  const first = await applySync({ plan: planOf(all), writeEnabled: true, env: D5_ENV, deps: { callRpc, candidateRpcPayload: (a) => a.candidate, observationRpcPayload: (o) => o } });
  assert.equal(db.writes, 0, 'repetir no crea vínculos ni candidatas');
  assert.equal(first.report.summary.completed, 173);
  assert.equal(first.report.summary.retained, 2);
  assert.equal(first.exitCode, EXIT.OK);
  assert.equal(first.report.results.filter((r) => r.result?.identity === 'linked_now').length, 0);
  assert.equal(first.report.results.filter((r) => r.result?.status === 'inserted').length, 0);
  const second = await applySync({ plan: planOf(all), writeEnabled: true, env: D5_ENV, deps: { callRpc, candidateRpcPayload: (a) => a.candidate, observationRpcPayload: (o) => o } });
  assert.equal(db.writes, 0);
  assert.deepEqual(second.report.retained.map((r) => r.key), first.report.retained.map((r) => r.key), 'las mismas retenciones, sin crecer');
});

test('modo ensayo (sin escritura) no cambia: dry_run y salida 0', async () => {
  const { report, exitCode, calls } = await run(ids(3), {}, LEGACY_ENV, false);
  assert.equal(report.summary.dryRun, 3);
  assert.equal(exitCode, EXIT.OK);
  assert.equal(calls.length, 0);
});

test('22023 es error técnico y no permite continuar tras una violación real de las guardas (42501/55000/403)', async () => {
  const invalid = Object.assign(new Error('RPC x falló con HTTP 400: Identidad o candidato inválido'), { status: 400, code: '22023' });
  assert.equal(isSecurityViolation(invalid), false);
  const guard = Object.assign(new Error('RPC x falló con HTTP 400: guarda'), { status: 400, code: '42501' });
  assert.equal(isSecurityViolation(guard), true, 'una guarda de seguridad real (42501) detiene aunque el HTTP no sea 403');
  assert.equal(isSecurityViolation(Object.assign(new Error('x'), { status: 500, code: '55000' })), true, 'bloqueo de emergencia');
  assert.equal(isSecurityViolation(Object.assign(new Error('x'), { status: 409, code: '23505' })), false);
  // Con 22023 la ejecución termina en salida 1 (los pasos posteriores no corren); con 42501 se detiene de inmediato.
  const a = await run(ids(5), { r1: { throws: invalid } });
  assert.equal(a.exitCode, EXIT.FAILED);
  assert.equal(a.report.halted, undefined);
  const b = await run(ids(5), { r1: { throws: invalid }, r2: { throws: guard } });
  assert.equal(b.exitCode, EXIT.SECURITY_VIOLATION);
  assert.deepEqual(ingestCalls(b.calls), ['r0', 'r1', 'r2'], 'nada después de la violación real');
  // Las guardas de seguridad de la migración levantan 42501; 22023 solo valida parámetros.
  const sql = readFileSync(new URL('../../supabase/migrations/202612070002_source_identity_transition.sql', import.meta.url), 'utf8');
  assert.match(sql, /Acceso de automatización no autorizado' using errcode = '42501'/);
  assert.match(sql, /Identidad o candidato inválido' using errcode = '22023'/);
});

test('isSecurityViolation distingue seguridad de fallos técnicos', () => {
  assert.equal(isSecurityViolation(httpError(403, 'x')), true);
  assert.equal(isSecurityViolation(httpError(500, 'x')), false);
  assert.equal(isSecurityViolation(new Error('Identidad o candidato inválido')), false, 'datos inválidos: error técnico');
  assert.equal(isSecurityViolation(new Error('El destino Supabase no coincide con el proyecto autorizado.')), true);
});

test('el informe no contiene credenciales ni el cuerpo completo de las candidatas', async () => {
  const { report } = await run(ids(3), { r1: retention('revoked_link') });
  const text = JSON.stringify(report);
  assert.doesNotMatch(text, /password|apikey|authorization|bearer/i);
  assert.doesNotMatch(text, /editorial_notes|ticket_url/);
});

// ---- Observaciones posteriores: una retenida no puede eludirse ----
test('las observaciones de un registro retenido no se asocian aunque el resolutor responda otra cosa', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'radarrisas-retained-'));
  try {
    const file = join(dir, 'supabase-sync-result.json');
    const key = 'origin:v1:aaa|performance:v1:bbb';
    writeFileSync(file, JSON.stringify({ retained: [{ key, reason: 'ambiguous_legacy_candidates' }] }));
    const keys = await retainedIdentityKeys(new URL(`file://${file}`));
    assert.equal(isRetainedObservation({ origin_key: 'origin:v1:aaa', performance_key: 'performance:v1:bbb' }, keys), true);
    assert.equal(isRetainedObservation({ origin_key: 'origin:v1:aaa', performance_key: 'performance:v1:otra' }, keys), false, 'otra función del mismo origen no se retiene');
    assert.equal(isRetainedObservation({ origin_key: null, performance_key: null }, keys), false);
    // Misma URL (compartida o reutilizada) pero otra función: otra performance_key y/o otro origen => no se excluye.
    const sharedUrl = 'https://ticketplus.cl/events/misma-url';
    const retained = { origin_key: 'origin:v1:aaa', performance_key: 'performance:v1:bbb', source_url: sharedUrl, ticket_url: sharedUrl };
    const otherDate = { origin_key: 'origin:v1:aaa', performance_key: 'performance:v1:ccc', source_url: sharedUrl, ticket_url: sharedUrl };
    const otherOrigin = { origin_key: 'origin:v1:zzz', performance_key: 'performance:v1:bbb', source_url: sharedUrl, ticket_url: sharedUrl };
    assert.equal(isRetainedObservation(retained, keys), true);
    assert.equal(isRetainedObservation(otherDate, keys), false, 'misma URL, otra fecha/hora: se asocia con normalidad');
    assert.equal(isRetainedObservation(otherOrigin, keys), false, 'misma URL, otro origen: se asocia con normalidad');
    assert.equal((await retainedIdentityKeys(new URL('file:///no/existe.json'))).size, 0);
    writeFileSync(file, JSON.stringify({ retained: 'x' }));
    await assert.rejects(() => retainedIdentityKeys(new URL(`file://${file}`)), /no es una lista/);
    writeFileSync(file, '{no es json');
    await assert.rejects(() => retainedIdentityKeys(new URL(`file://${file}`)));
  } finally { rmSync(dir, { recursive: true, force: true }); }
  const script = readFileSync(new URL('../associate-evidence-staging.mjs', import.meta.url), 'utf8');
  assert.ok(script.indexOf('isRetainedObservation(item, retainedKeys)') > 0);
  assert.ok(script.indexOf('isRetainedObservation(item, retainedKeys)') < script.indexOf("callAutomationRpc('radarrisas_resolve_source_observation_v1'"), 'la guarda va antes de la RPC');
  const record = readFileSync(new URL('../record-source-evidence-staging.mjs', import.meta.url), 'utf8');
  assert.match(record, /origin_key: observation\.origin_key/);
});

// ---- Cableado del workflow ----
const staging = readFileSync(new URL('../../.github/workflows/staging-discover-events.yml', import.meta.url), 'utf8');
const stepOf = (text, name) => { const i = text.indexOf(`- name: ${name}`); assert.ok(i > 0, name); const n = text.indexOf('\n      - name:', i + 5); return text.slice(i, n < 0 ? undefined : n); };

test('el workflow de staging habilita la tolerancia solo con D5 y solo en el paso de ingesta en modo sombra', () => {
  const step = stepOf(staging, 'Ingestar candidatas reales pendientes (modo sombra)');
  assert.match(step, /id: shadow_ingest/);
  assert.doesNotMatch(staging, /^\s+RADARRISAS_IDENTITY_RETENTION_TOLERANCE:/m, 'sin interruptor propio: la tolerancia depende solo de D5');
  assert.equal((staging.match(/RADARRISAS_SOURCE_ID_TRANSITION/g) ?? []).length, 1, 'D5 sigue teniendo un único punto de activación');
  for (const file of ['discover-events.yml', 'verify-commercial.yml', 'staging-verify-commercial.yml']) {
    let text; try { text = readFileSync(new URL(`../../.github/workflows/${file}`, import.meta.url), 'utf8'); } catch { continue; }
    assert.doesNotMatch(text, /IDENTITY_RETENTION_TOLERANCE|MAX_IDENTITY_RETENTIONS/, file);
  }
});

test('observaciones y shadow-verify solo continúan si la ingesta termina bien; los artefactos se guardan siempre', () => {
  for (const name of ['Construir observaciones con procedencia de la ejecución', 'Planificar registro de observaciones sin escrituras']) {
    assert.doesNotMatch(stepOf(staging, name), /always\(\)|continue-on-error|failure\(\)/, name);
  }
  for (const name of ['Registrar observaciones persistentes (bloqueado)', 'Asociar observaciones persistidas (bloqueado)']) {
    const s = stepOf(staging, name);
    assert.doesNotMatch(s, /always\(\)|continue-on-error|failure\(\)/, name);
    assert.match(s, /RADARRISAS_C2_REMOTE_WRITES_BLOCKED == 'false' && inputs\.write_enabled/);
  }
  assert.doesNotMatch(stepOf(staging, 'Ingestar candidatas reales pendientes (modo sombra)'), /continue-on-error/);
  assert.match(stepOf(staging, 'Guardar resultados'), /if: always\(\)/);
  assert.match(stepOf(staging, 'Guardar resultados'), /data\/supabase-sync-result\.json/);
  const shadow = staging.slice(staging.indexOf('  shadow-verify:'));
  assert.match(shadow.slice(0, 200), /needs: discover/);
  // Propuesta C: shadow-verify corre tras un fallo de discover SOLO si la ingesta fue correcta y la cobertura parcial (salidas explícitas).
  assert.match(shadow.slice(0, 1400), /needs\.discover\.result == 'failure' && needs\.discover\.outputs\.ingest_ok == 'true' && needs\.discover\.outputs\.coverage_state == 'partial'/, 'shadow-verify solo corre tras un fallo de discover por cobertura parcial');
  assert.doesNotMatch(shadow.slice(0, 1400), /!cancelled\(\)|failure\(\)\s*&&/);
});

test('el script escribe el resultado antes de fijar el código de salida y nunca usa process.exit', () => {
  const script = readFileSync(new URL('../apply-supabase-sync.mjs', import.meta.url), 'utf8');
  assert.ok(script.indexOf('supabase-sync-result.json') < script.indexOf('process.exitCode = exitCode'));
  assert.doesNotMatch(script, /process\.exit\(/);
  assert.match(script, /::warning title=Completada con advertencias/);
});

// ---- Códigos de salida del script real (fetch simulado; sin red) ----
import { cpSync, mkdirSync, readFileSync as readFile2 } from 'node:fs';
import { spawnSync } from 'node:child_process';

function runScript({ plan, behavior, env }) {
  const dir = mkdtempSync(join(tmpdir(), 'radarrisas-sync-exit-'));
  try {
    mkdirSync(join(dir, 'scripts'), { recursive: true });
    mkdirSync(join(dir, 'data'));
    cpSync(new URL('../lib', import.meta.url), join(dir, 'scripts', 'lib'), { recursive: true });
    cpSync(new URL('../apply-supabase-sync.mjs', import.meta.url), join(dir, 'scripts', 'apply-supabase-sync.mjs'));
    cpSync(new URL('../../data/venue-catalogue.json', import.meta.url), join(dir, 'data', 'venue-catalogue.json'));
    writeFileSync(join(dir, 'data', 'supabase-sync-plan.json'), JSON.stringify(plan));
    writeFileSync(join(dir, 'behavior.json'), JSON.stringify(behavior));
    writeFileSync(join(dir, 'mock-fetch.mjs'), `
      import { readFileSync } from 'node:fs';
      const behavior = JSON.parse(readFileSync(${JSON.stringify(join(dir, 'behavior.json'))}, 'utf8'));
      const jwt = 'x.' + Buffer.from(JSON.stringify({ role: 'radarrisas_automation', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url') + '.y';
      const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
      globalThis.fetch = async (url, init) => {
        url = String(url);
        if (url.includes('/auth/v1/token')) return reply(200, { access_token: jwt });
        const name = url.split('/rpc/')[1];
        const body = JSON.parse(init.body);
        const id = body.p_candidate?.source_id;
        if (name === 'radarrisas_classify_candidate_history_v3') return reply(200, { status: 'same_source_record' });
        const b = behavior[id] ?? { status: 200, body: { status: 'existing_candidate' } };
        return reply(b.status, b.body);
      };`);
    const result = spawnSync(process.execPath, ['--import', join(dir, 'mock-fetch.mjs'), join(dir, 'scripts', 'apply-supabase-sync.mjs')], {
      encoding: 'utf8',
      env: { PATH: process.env.PATH, NEXT_PUBLIC_SUPABASE_URL: `https://${STAGING_PROJECT}.supabase.co`, SUPABASE_PUBLISHABLE_KEY: 'k', SUPABASE_AUTOMATION_EMAIL: 'a@example.test', SUPABASE_AUTOMATION_PASSWORD: 'p', RADARRISAS_WRITE_ENABLED: 'true', ...env },
    });
    let report = null;
    try { report = JSON.parse(readFile2(join(dir, 'data', 'supabase-sync-result.json'), 'utf8')); } catch { /* sin archivo */ }
    return { status: result.status, stderr: result.stderr, report };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
const SCRIPT_ENV = { ...D5_ENV, RADARRISAS_EXPECTED_SUPABASE_PROJECT: STAGING_PROJECT };
const ok = { status: 200, body: { status: 'existing_candidate' } };
const held = (reason) => ({ status: 200, body: { status: 'identity_review_required', ...(reason ? { reason } : {}) } });

test('script real: salida 0 con advertencias, y 1/2/3 en los demás casos; el resultado se escribe siempre', () => {
  const plan = planOf(ids(5));
  const warn = runScript({ plan, behavior: { r1: held('ambiguous_legacy_candidates') }, env: SCRIPT_ENV });
  assert.equal(warn.status, 0, warn.stderr);
  assert.equal(warn.report.outcome, 'ok_with_warnings');
  assert.equal(warn.report.retained[0].reason, 'ambiguous_legacy_candidates');

  const technical = runScript({ plan, behavior: { r1: { status: 500, body: { message: 'boom' } } }, env: SCRIPT_ENV });
  assert.equal(technical.status, EXIT.FAILED);
  assert.equal(technical.report.outcome, 'failed');

  const violation = runScript({ plan, behavior: { r1: { status: 403, body: { message: 'permission denied', code: '42501' } } }, env: SCRIPT_ENV });
  assert.equal(violation.status, EXIT.SECURITY_VIOLATION);
  assert.equal(violation.report.outcome, 'halted_security_violation');
  assert.equal(violation.report.halted.class, 'security_violation');

  const unknown = runScript({ plan, behavior: { r1: held('nuevo_motivo') }, env: SCRIPT_ENV });
  assert.equal(unknown.status, EXIT.UNKNOWN_RETENTION);
  assert.equal(unknown.report.outcome, 'halted_unknown_retention');

  const legacy = runScript({ plan, behavior: { r1: held('ambiguous_legacy_candidates') }, env: { ...SCRIPT_ENV, RADARRISAS_SHADOW_MODE: 'false' } });
  assert.equal(legacy.status, 1);
  assert.deepEqual(Object.keys(legacy.report), ['generatedAt', 'mode', 'writesEnabled', 'summary', 'results', 'errors']);
  void ok;
});

test('los códigos de salida 1, 2 y 3 impiden los pasos posteriores de observaciones y verificación; solo informes y artefactos usan always()', () => {
  const start = staging.indexOf('- name: Ingestar candidatas reales pendientes (modo sombra)');
  const end = staging.indexOf('- name: Generar informe estructurado');
  assert.ok(start > 0 && end > start);
  const between = staging.slice(start, end);
  const steps = between.split('\n      - name: ').slice(1).map((s) => s.split('\n')[0]);
  const later = steps.filter((name) => !name.startsWith('Ingestar candidatas reales'));
  assert.ok(later.length >= 6, 'se evaluaron los pasos intermedios');
  const section = (name) => { const i = between.indexOf(`- name: ${name}`); const n = between.indexOf('\n      - name:', i + 5); return between.slice(i, n < 0 ? undefined : n); };
  for (const name of later) {
    const body = section(name);
    assert.doesNotMatch(body, /always\(\)|failure\(\)|cancelled\(\)|continue-on-error/, `${name}: sin always()/failure()/cancelled()/continue-on-error`);
  }
  assert.doesNotMatch(section('Ingestar candidatas reales pendientes (modo sombra)'), /continue-on-error/);
  const after = staging.slice(end, staging.indexOf('  verify-associated:'));
  const alwaysSteps = [...after.matchAll(/- name: ([^\n]+)\n(?:\s+#[^\n]*\n)*\s+if: always\(\)/g)].map((m) => m[1]);
  assert.deepEqual(alwaysSteps.sort(), ['Calcular alcance de verificación por cobertura', 'Generar informe estructurado', 'Guardar resultados', 'Notificar a Healthchecks (staging)', 'Publicar resumen de la ejecución', 'Señalar cobertura incompleta'].sort());
  assert.doesNotMatch(staging.slice(staging.indexOf('  shadow-verify:'), staging.indexOf('  shadow-verify:') + 1400), /!cancelled\(\)|failure\(\)\s*&&/);
});

test('RADARRISAS_SHADOW_MODE solo lo fija el paso de ingesta en modo sombra', () => {
  assert.equal((staging.match(/RADARRISAS_SHADOW_MODE/g) ?? []).length, 1);
  assert.match(stepOf(staging, 'Ingestar candidatas reales pendientes (modo sombra)'), /RADARRISAS_SHADOW_MODE: 'true'/);
  const ingest = stepOf(staging, 'Ingestar candidatas reales pendientes (modo sombra)');
  assert.match(staging.slice(staging.indexOf(ingest) - 1, staging.indexOf(ingest) + ingest.length), /if: [^\n]*inputs\.shadow_mode[^\n]*inputs\.write_enabled/);
});
