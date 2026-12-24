// Verificador independiente por lotes: selección, límites, recuperación,
// concurrencia, evidencia y métricas. Sin red ni base de datos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DEFAULTS, FRESH_MS, LIMITS, batchMetrics, batchOptions, buildPairs, evidenceRecord, reconcilePending, runBatch, selectBatch,
} from '../lib/independent-batch.mjs';

const RUN = '11111111-1111-4111-8111-111111111111';
const id = (n, p = 'a') => `${p.repeat(8)}-0000-4000-8000-${String(n).padStart(12, '0')}`;
const NOW = new Date('2026-12-07T15:00:00Z'); // 12:00 en Santiago
const VERSION = 'sha256-test';

function artifacts(list) {
  const observations = list.map((o, i) => ({ run_id: RUN, source: o.source ?? 'Ticketplus', source_record_id: `r${i}`, source_url: `https://ticketplus.cl/events/x${i}`,
    ticket_url: null, normalized_date: o.date !== undefined ? o.date : '2026-12-20', normalized_time: o.time !== undefined ? o.time : '21:00', date_status: o.dateStatus ?? 'explicit', evidence: {} }));
  const persisted = { runId: RUN, complete: true, observations: list.map((o, i) => ({ id: id(i + 1), source: observations[i].source, status: 'inserted' })) };
  const association = { runId: RUN, complete: true, dryRun: false, errors: 0,
    results: list.map((o, i) => ({ observationId: id(i + 1), status: o.status ?? 'inserted', candidateId: o.status === 'unmatched' ? null : id(i + 1, 'c') })) };
  return { runId: RUN, observations: { runId: RUN, observations }, persisted, association };
}
const pairsOf = (list) => buildPairs(artifacts(list));

test('entrada: exige artefactos completos y coherentes de una sola ejecución', () => {
  const ok = artifacts([{}, { status: 'unmatched' }, {}]);
  assert.equal(buildPairs(ok).length, 2, 'las observaciones sin candidata no se verifican');
  const bad = [
    (a) => { a.association.runId = id(9, 'b'); },
    (a) => { a.association.dryRun = true; },
    (a) => { a.persisted.complete = false; },
    (a) => { a.association.errors = 1; },
    (a) => { a.persisted.observations.pop(); },
    (a) => { a.persisted.observations[0].source = 'Comedy Pass'; },
    (a) => { a.association.results[2].candidateId = a.association.results[0].candidateId; },
    (a) => { a.association.results[0].observationId = id(99); },
    (a) => { a.observations.observations[1].run_id = id(9, 'b'); },
  ];
  for (const [i, mutate] of bad.entries()) {
    const a = structuredClone(ok);
    mutate(a);
    assert.throws(() => buildPairs(a), undefined, `caso ${i}`);
  }
});

test('selección: el año inferido no añade requisitos (AGENTS.md) y se registra para métricas', () => {
  const pairs = pairsOf([{ dateStatus: 'explicit' }, { dateStatus: 'inferred' }]);
  const { selected, skipped } = selectBatch({ pairs, checkpoint: { entries: {} }, verifierVersion: VERSION, now: NOW });
  assert.deepEqual(selected.map((p) => p.dateStatus).sort(), ['explicit', 'inferred']);
  assert.deepEqual(skipped, {});
  // Ninguna exigencia de horizonte: una función a 300 días se selecciona igual.
  const far = selectBatch({ pairs: pairsOf([{ dateStatus: 'inferred', date: '2027-10-01' }]), checkpoint: { entries: {} }, verifierVersion: VERSION, now: NOW });
  assert.equal(far.selected.length, 1);
});

test('selección: excluye funciones iniciadas, fecha u hora desconocidas, fuentes no verificables y la fixture sintética', () => {
  const pairs = pairsOf([
    { date: '2026-12-07', time: '11:00' }, // ya inició hoy (Santiago 12:00)
    { date: '2026-12-07', time: '12:00' }, // empieza justo ahora
    { date: '2026-12-07', time: '20:00' }, // hoy, más tarde: válida
    { date: null },
    { time: null },
    { source: 'Atrápalo' },
  ]);
  const { selected, skipped } = selectBatch({ pairs, checkpoint: { entries: {} }, verifierVersion: VERSION, now: NOW });
  assert.deepEqual(selected.map((p) => p.eventTime), ['20:00']);
  assert.deepEqual(skipped, { performance_started_or_past: 2, date_or_time_unknown: 2, source_not_verifiable: 1 });
  const synthetic = { ...pairs[2], synthetic: true };
  assert.deepEqual(selectBatch({ pairs: [synthetic], checkpoint: { entries: {} }, verifierVersion: VERSION, now: NOW }).skipped, { synthetic: 1 });
});

test('selección: vigencia de 24 h, reintento de no disponibles y nueva versión del verificador', () => {
  const pairs = pairsOf([{}, {}, {}, {}, {}]);
  const at = (h) => new Date(NOW.getTime() - h * 3600_000).toISOString();
  const entries = {
    [id(1)]: { status: 'completed', result: 'verified', verifierVersion: VERSION, completedAt: at(2) },
    [id(2)]: { status: 'completed', result: 'verified', verifierVersion: VERSION, completedAt: at(25) },
    [id(3)]: { status: 'completed', result: 'unavailable', verifierVersion: VERSION, completedAt: at(1) },
    [id(4)]: { status: 'completed', result: 'mismatch', verifierVersion: 'sha256-old', completedAt: at(1) },
    [id(5)]: { status: 'in_flight', verifierVersion: VERSION, startedAt: at(1) },
  };
  const { selected, skipped } = selectBatch({ pairs, checkpoint: { entries }, verifierVersion: VERSION, now: NOW });
  assert.deepEqual(selected.map((p) => p.observationId).sort(), [id(2), id(4)]);
  assert.deepEqual(skipped, { fresh_verification: 1, unavailable_backoff: 1, pending_reconciliation: 1 });
  assert.equal(FRESH_MS, 24 * 3600_000);
});

test('límites: orden por proximidad, máximo por lote y por fuente; opciones acotadas', () => {
  const list = [];
  for (let d = 30; d >= 10; d--) list.push({ date: `2026-12-${d}` });
  list.push({ source: 'Comedy Pass', date: '2026-12-31' }, { source: 'Comedy Pass', date: '2026-12-09' });
  const pairs = pairsOf(list);
  const options = { ...DEFAULTS, maxItems: 5, maxPerSource: 3 };
  const { selected, skipped } = selectBatch({ pairs, checkpoint: { entries: {} }, verifierVersion: VERSION, now: NOW, options });
  assert.deepEqual(selected.map((p) => `${p.source}:${p.eventDate}`), ['Comedy Pass:2026-12-09', 'Ticketplus:2026-12-10', 'Ticketplus:2026-12-11', 'Ticketplus:2026-12-12', 'Comedy Pass:2026-12-31']);
  assert.equal((skipped.source_limit ?? 0) + (skipped.batch_limit ?? 0), pairs.length - 5);
  assert.equal(skipped.source_limit, pairs.length - 5, 'el tope por fuente protege a cada fuente');
  const tight = selectBatch({ pairs, checkpoint: { entries: {} }, verifierVersion: VERSION, now: NOW, options: { ...DEFAULTS, maxItems: 2, maxPerSource: 10 } });
  assert.equal(tight.selected.length, 2);
  assert.equal(tight.skipped.batch_limit, pairs.length - 2);
  assert.deepEqual(batchOptions({}), { ...DEFAULTS });
  for (const env of [{ RADARRISAS_BATCH_MAX_ITEMS: '51' }, { RADARRISAS_BATCH_MAX_ITEMS: '0' }, { RADARRISAS_BATCH_MAX_PER_SOURCE: '21' },
    { RADARRISAS_BATCH_BUDGET_MS: String(LIMITS.maxBudgetMs + 1) }, { RADARRISAS_BATCH_SOURCE_INTERVAL_MS: '10' }, { RADARRISAS_BATCH_MAX_ITEMS: 'x' }]) {
    assert.throws(() => batchOptions(env), /fuera de rango/, JSON.stringify(env));
  }
});

// Reloj y almacenamiento simulados.
function harness({ verifyImpl, claimImpl, startMs = NOW.getTime() } = {}) {
  let clock = startMs;
  const log = [];
  const saves = [];
  const evidence = [];
  const state = { version: 1, runId: RUN, entries: {} };
  return {
    state, log, saves, evidence,
    deps: {
      state, verifierVersion: VERSION,
      now: () => new Date(clock),
      sleep: async (ms) => { log.push(`sleep:${ms}`); clock += ms; },
      save: async (s) => { saves.push(structuredClone(s)); },
      writeEvidence: async (e) => { evidence.push(e); },
      claim: async (pair) => { log.push(`claim:${pair.observationId}`); return claimImpl ? claimImpl(pair) : { status: 'claimed' }; },
      verify: async (op) => {
        log.push(`verify:${op.observationId}`);
        clock += 2000;
        return verifyImpl ? verifyImpl(op) : { observationId: op.observationId, dryRun: false, result: 'verified', verificationId: id(7, 'e'), conflicts: [], fetchedUrl: 'https://ticketplus.cl/events/x', attributes: { title: 'Show', venue: 'Sala', secret: 'nunca' } };
      },
    },
  };
}

test('ejecución con escritura: reclama, persiste la intención antes de solicitar y deja evidencia sin autoridad de publicación', async () => {
  const pairs = pairsOf([{}, {}]);
  const h = harness();
  const out = await runBatch({ selected: pairs, writeEnabled: true, options: DEFAULTS, ...h.deps });
  assert.deepEqual(out.map((o) => o.status), ['completed', 'completed']);
  assert.equal(h.log[0], `claim:${id(1)}`);
  assert.equal(h.log[1], `verify:${id(1)}`);
  // La primera escritura del estado es la intención, previa a la solicitud.
  assert.equal(h.saves[0].entries[id(1)].status, 'in_flight');
  assert.match(h.saves[0].entries[id(1)].verificationRunId, /^[0-9a-f-]{36}$/);
  assert.equal(h.state.entries[id(1)].status, 'completed');
  assert.equal(h.evidence.length, 2);
  assert.equal(h.evidence[0].publicationAuthority, false);
  assert.equal(h.evidence[0].fetchedHost, 'ticketplus.cl');
  assert.equal(h.evidence[0].attributes.secret, undefined, 'solo atributos públicos conocidos');
  // Ritmo por fuente: la segunda solicitud a la misma fuente espera.
  assert.ok(h.log.some((l) => l.startsWith('sleep:')));
});

test('simulación: sin reclamación ni estado de intención; un error no se oculta', async () => {
  const pairs = pairsOf([{}, {}]);
  const h = harness({ verifyImpl: (op) => (op.observationId === id(2) ? (() => { throw new Error('red'); })() : { observationId: op.observationId, dryRun: true, result: 'unavailable', conflicts: ['x'] }) });
  const out = await runBatch({ selected: pairs, writeEnabled: false, options: DEFAULTS, ...h.deps });
  assert.deepEqual(out.map((o) => o.status), ['completed', 'verification_error']);
  assert.equal(h.log.filter((l) => l.startsWith('claim:')).length, 0);
  assert.equal(h.saves.every((s) => Object.values(s.entries).every((e) => e.status !== 'in_flight')), true);
});

test('concurrencia: un par reclamado por otro ejecutor nunca se verifica dos veces; una reclamación incierta no envía nada', async () => {
  const claims = new Set();
  const sharedClaim = (pair) => (claims.has(pair.observationId) ? { status: 'already_claimed' } : (claims.add(pair.observationId), { status: 'claimed' }));
  const pairs = pairsOf([{}, {}, {}]);
  const a = harness({ claimImpl: sharedClaim });
  const b = harness({ claimImpl: sharedClaim });
  const c = harness({ claimImpl: sharedClaim });
  await Promise.all([a, b, c].map((h) => runBatch({ selected: pairs, writeEnabled: true, options: DEFAULTS, ...h.deps })));
  const verified = [a, b, c].flatMap((h) => h.log.filter((l) => l.startsWith('verify:')));
  assert.equal(verified.length, 3, 'cada observación se verifica una sola vez entre los tres ejecutores');
  assert.equal(new Set(verified).size, 3);
  const unsure = harness({ claimImpl: () => { throw new Error('timeout'); } });
  const out = await runBatch({ selected: pairs.slice(0, 1), writeEnabled: true, options: DEFAULTS, ...unsure.deps });
  assert.equal(out[0].status, 'claim_outcome_unknown');
  assert.equal(unsure.log.filter((l) => l.startsWith('verify:')).length, 0);
  const rejected = harness({ claimImpl: () => ({ status: 'binding_conflict' }) });
  assert.equal((await runBatch({ selected: pairs.slice(0, 1), writeEnabled: true, options: DEFAULTS, ...rejected.deps }))[0].status, 'claim_rejected');
});

test('interrupción: un resultado incierto queda pendiente, se reconcilia en lectura y nunca se reenvía', async () => {
  const pairs = pairsOf([{}, {}]);
  const h = harness({ verifyImpl: (op) => { if (op.observationId === id(1)) throw new Error('proceso cortado'); return { observationId: op.observationId, dryRun: false, result: 'mismatch', verificationId: id(8, 'e'), conflicts: ['date_conflict'] }; } });
  const out = await runBatch({ selected: pairs, writeEnabled: true, options: DEFAULTS, ...h.deps });
  assert.deepEqual(out.map((o) => o.status), ['outcome_unknown', 'completed']);
  assert.equal(h.state.entries[id(1)].status, 'outcome_unknown');
  // Simula muerte del proceso tras la intención: estado in_flight persistido.
  const crashed = { version: 1, runId: RUN, entries: { [id(3)]: { status: 'in_flight', verificationRunId: id(5, 'f'), verifierVersion: VERSION } , [id(1)]: h.state.entries[id(1)] } };
  const lookups = [];
  const rec = await reconcilePending({ state: crashed, save: async () => {}, lookup: async (q) => {
    lookups.push(q);
    return q.observationId === id(3) ? { status: 'confirmed', result: 'verified', verification_id: id(6, 'e') } : { status: 'unknown' };
  } });
  assert.deepEqual(rec.map((r) => r.status).sort(), ['outcome_unknown', 'reconciled']);
  assert.equal(crashed.entries[id(3)].status, 'completed');
  assert.equal(crashed.entries[id(3)].reconciled, true);
  assert.equal(lookups.find((q) => q.observationId === id(3)).verificationRunId, id(5, 'f'), 'consulta la operación exacta');
  // La selección posterior no vuelve a enviar la incierta.
  const again = selectBatch({ pairs: pairsOf([{}]), checkpoint: crashed, verifierVersion: VERSION, now: NOW });
  assert.deepEqual(again.skipped, { pending_reconciliation: 1 });
});

test('presupuesto de tiempo: lo que no cabe se aplaza, sin cortar una solicitud en curso', async () => {
  const pairs = pairsOf([{}, {}, {}]);
  const h = harness({ verifyImpl: (op) => ({ observationId: op.observationId, dryRun: true, result: 'verified', conflicts: [] }) });
  const options = { ...DEFAULTS, budgetMs: 60_000, sourceIntervalMs: 50_000 };
  const out = await runBatch({ selected: pairs, writeEnabled: false, options, ...h.deps });
  assert.deepEqual(out.map((o) => o.status), ['completed', 'completed', 'deferred_budget']);
});

test('métricas: cobertura, motivos, por fuente y por estado de fecha, sin autoridad de publicación', () => {
  const pairs = pairsOf([{ dateStatus: 'inferred' }, {}, { source: 'Comedy Pass' }, { date: null }]);
  const selection = selectBatch({ pairs, checkpoint: { entries: {} }, verifierVersion: VERSION, now: NOW });
  const outcomes = [
    { ...selection.selected[0], status: 'completed', result: 'verified', conflicts: [] },
    { ...selection.selected[1], status: 'completed', result: 'mismatch', conflicts: ['date_conflict'] },
    { ...selection.selected[2], status: 'outcome_unknown' },
  ];
  const m = batchMetrics({ runId: RUN, considered: selection.considered, selection, outcomes, writeEnabled: true, verifierVersion: VERSION, startedAt: 'a', finishedAt: 'b' });
  assert.equal(m.coverage.pairs, 4);
  assert.equal(m.coverage.selected, 3);
  assert.equal(m.coverage.completed, 2);
  assert.equal(m.coverage.verifiedRate, 0.5);
  assert.deepEqual(m.skipped, { date_or_time_unknown: 1 });
  assert.equal(m.readyForEligibility, 1);
  assert.equal(m.byDateStatus.inferred.selected + (m.byDateStatus.explicit?.selected ?? 0), 3);
  assert.equal(m.publicationAuthority, false);
  const e = evidenceRecord({ pair: selection.selected[0], result: { result: 'verified', dryRun: true, fetchedUrl: 'notaurl' }, verificationRunId: id(1, 'f'), verifierVersion: VERSION, completedAt: 'x' });
  assert.equal(e.fetchedHost, null);
});

test('el ejecutor solo verifica en staging, nunca publica ni atestigua año o enlace, y rechaza el modo sintético', () => {
  const runner = readFileSync(new URL('../verify-independent-batch-staging.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(runner, /rpc\('radarrisas_publish|publish_bound|publish_verified|record_verified_ticket_link|record_verified_year_evidence/i);
  assert.match(runner, /url !== `https:\/\/\$\{project\}\.supabase\.co`/);
  assert.match(runner, /RADARRISAS_VERIFIER_ATTEST_TICKET_LINK: 'false', RADARRISAS_VERIFIER_ATTEST_YEAR: 'false'/);
  assert.match(runner, /if \(c2SyntheticMode\(\)\) throw/);
  assert.match(runner, /SUPABASE_SERVICE_ROLE_KEY\) throw/);
  assert.match(runner, /acquireProcessFileLock/);
  assert.match(runner, /radarrisas_claim_verification_v1/);
});
