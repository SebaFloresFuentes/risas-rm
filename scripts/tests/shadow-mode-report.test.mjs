import test from 'node:test';
import assert from 'node:assert/strict';
import { predict, compare } from '../shadow-mode-report.mjs';

const claim = (value) => ({ value, status: 'confirmed', provenance: 'fixture_official_listing' });
const row = (id, overrides = {}) => ({
  candidate: { id, review_status: 'pending', comedian: 'Una artista', show: 'Un show de comedia', event_date: '2027-01-03', event_time: '20:00', venue: 'Palermo Teatro Bar', comuna: 'Providencia', ticket_provider: 'Palermo Teatro Bar', ...overrides.candidate },
  observation: { id: `obs-${id}`, source: 'Palermo Teatro Bar', source_url: `https://palermoteatrobar.cl/event/${id}`, normalized_date: '2027-01-03', normalized_time: '20:00', date_status: 'confirmed', observed_at: '2026-11-30T20:00:00Z', evidence: { fields: { title: claim('Un show de comedia'), comedy: claim('Stand Up'), venue: claim('Palermo Teatro Bar'), original_time: claim('20:00') }, conflicts: [] }, ...overrides.observation },
  context: { identity: 'source_record', history: 'clear', ...overrides.context },
});
const snapshot = { project: 'fixture', evaluatedAt: '2026-11-30T21:00:00Z', rows: [
  row('a'),
  row('b', { context: { history: 'possible_duplicate' } }),
  row('c', { candidate: { review_status: 'approved' } }),
  row('d', { candidate: { event_date: '2026-11-01' }, observation: { normalized_date: '2026-11-01' } }),
  row('s', { candidate: { editorial_notes: 'SYNTHETIC STAGING FIXTURE — prueba' } }),
] };

test('predict solo evalúa pendientes, en HYBRID y EXTENDED, sin capacidad de publicación', () => {
  const j = predict(snapshot);
  assert.equal(j.policy, 'diagnostico_sin_publicacion');
  assert.equal(j.pending, 3);
  assert.equal(j.syntheticExcluded, 1);
  assert.equal(j.predictions.length, 8);
  assert.equal(j.summary.HYBRID.wouldPublish, 1); // la sintética elegible no cuenta
  assert.ok(!j.predictions.some((p) => p.candidateId === 'c'));
  assert.equal(j.predictions.find((p) => p.candidateId === 'a' && p.mode === 'HYBRID').wouldPublish, true);
  assert.equal(j.predictions.find((p) => p.candidateId === 'b' && p.mode === 'HYBRID').wouldPublish, false);
  assert.equal(j.predictions.find((p) => p.candidateId === 'd' && p.mode === 'EXTENDED').wouldPublish, false);
  assert.match(j.snapshotSha256, /^[0-9a-f]{64}$/);
});

test('compare detecta falsos positivos y falsos negativos frente a la decisión editorial', () => {
  const j = predict(snapshot);
  const later = { evaluatedAt: '2026-12-07T21:00:00Z', rows: [
    { candidate: { id: 'a', review_status: 'rejected' } },
    { candidate: { id: 'b', review_status: 'approved' } },
    { candidate: { id: 'd', review_status: 'pending' } },
  ] };
  const r = compare(j, later);
  assert.equal(r.acceptance.HYBRID, 'FALSOS_POSITIVOS');
  assert.deepEqual(r.modes.HYBRID.falsePositives, [{ candidateId: 'a', editor: 'rejected' }]);
  assert.equal(r.modes.HYBRID.falseNegativeCount, 1);
  const ok = compare(j, { rows: [{ candidate: { id: 'a', review_status: 'approved' } }] });
  assert.equal(ok.acceptance.HYBRID, 'sin_falsos_positivos');
  assert.equal(ok.modes.HYBRID.confirmedByEditor, 1);
});

test('entradas inválidas fallan cerrado', () => {
  assert.throws(() => predict({ rows: [] }));
  assert.throws(() => compare({ kind: 'otro' }, { rows: [] }));
});

test('métricas diarias por fuente, estado de fecha y lote; muestra editorial determinista', async () => {
  const { daily, sample } = await import('../shadow-mode-report.mjs');
  const j = predict({ ...snapshot, automatic: { decisions: 1, published: 1, engine: 'MANUAL|false|{}' } });
  assert.equal(j.bySource.HYBRID['Palermo Teatro Bar'].evaluated, 3);
  assert.ok(j.byDateStatus.EXTENDED.confirmed);
  const batch = { kind: 'radarrisas-independent-batch-summary', runId: 'r', writeEnabled: true, coverage: { selected: 4, completed: 3, verified: 2, mismatch: 1, unavailable: 0, notCompleted: 1 }, statuses: { completed: 3, outcome_unknown: 1 }, skipped: { past: 2 }, bySource: {}, byDateStatus: {} };
  const d = daily(j, batch);
  assert.equal(d.verifier.errors, 2); assert.equal(d.verifier.outcomeUnknown, 1); assert.equal(d.modes.HYBRID.wouldPublish, 1);
  assert.deepEqual(d.automatic, { decisions: 1, published: 1, engine: 'MANUAL|false|{}' });
  assert.equal(daily(j).verifierMissing, true);
  assert.throws(() => daily(j, { kind: 'otro' }));
  const s1 = sample(j, 2), s2 = sample(j, 2);
  assert.deepEqual(s1, s2); // determinista
  assert.equal(s1.mandatoryWouldPublish, 1); // toda candidata que algún modo publicaría entra siempre
  assert.ok(s1.candidates.some((c) => c.candidateId === 'a'));
  assert.ok(!s1.candidates.some((c) => c.candidateId === 's')); // sintéticas fuera
  assert.equal(sample(j, 50).size, 3);
  const r = compare(j, { rows: [{ candidate: { id: 'a', review_status: 'rejected' } }, { candidate: { id: 'b', review_status: 'approved' } }] });
  assert.deepEqual(r.modes.HYBRID.bySource['Palermo Teatro Bar'], { decided: 2, falsePositives: 1, falseNegatives: 1, agree: 0 });
});

test('la muestra con veredictos editoriales se compara sin aprobar en staging', async () => {
  const { sample } = await import('../shadow-mode-report.mjs');
  const j = predict(snapshot);
  const s = sample(j, 3);
  assert.ok(s.candidates.every((c) => c.decision === null && 'eventDate' in c));
  s.candidates.find((c) => c.candidateId === 'a').decision = 'rejected';
  const r = compare(j, s);
  assert.equal(r.modes.HYBRID.falsePositiveCount, 1);
  s.candidates[0].decision = 'publicar';
  assert.throws(() => compare(j, s), /Decisión editorial inválida/);
});

test('metodología v2: separa reales, sintéticas/QA e indeterminadas y concilia los totales', async () => {
  const { originOf, reconcile, daily } = await import('../shadow-mode-report.mjs');
  assert.equal(originOf({ ticket_provider: 'Comedy Pass' }), 'real');
  assert.equal(originOf({ ticket_provider: 'STAGING QA NO TRANSFERIR' }), 'synthetic');
  assert.equal(originOf({ ticket_provider: 'staging qa' }), 'synthetic');
  assert.equal(originOf({ ticket_provider: 'Ticketplus', editorial_notes: 'SYNTHETIC STAGING FIXTURE' }), 'synthetic');
  assert.equal(originOf({ ticket_provider: null }), 'indeterminate');
  assert.equal(originOf({ ticket_provider: 'Otra' }), 'indeterminate');
  const j = predict({ ...snapshot, rows: [...snapshot.rows,
    row('q', { candidate: { ticket_provider: 'STAGING QA' } }),
    row('n', { candidate: { ticket_provider: null } })] });
  assert.equal(j.methodology, 'v2-origin-2026-12-08');
  assert.deepEqual(j.origins, { real: 3, synthetic: 2, indeterminate: 1 });
  assert.equal(j.pending, 3);
  assert.equal(j.summary.HYBRID.evaluated, 3);
  assert.equal(j.summary.HYBRID.wouldPublish, 1, 'QA e indeterminadas no cuentan aunque sean elegibles');
  assert.ok(reconcile(j));
  const d = daily(j);
  assert.equal(d.methodology, 'v2-origin-2026-12-08');
  assert.match(d.denominators.modes, /reales/);
  const broken = structuredClone(j); broken.bySource.HYBRID['Palermo Teatro Bar'].evaluated += 1;
  assert.throws(() => reconcile(broken), /Conciliación/);
});

test('la exportación del revisor (muestra + suplemento) se compara sin alterar el archivo', async () => {
  const { sample, editorialRows } = await import('../shadow-mode-report.mjs');
  const j = { ...predict(snapshot), snapshotSha256: 'h1' };
  const s = { ...sample(j, 3), snapshotSha256: 'h1' };
  s.candidates.find((c) => c.candidateId === 'a').decision = 'rejected';
  const supl = { kind: 'radarrisas-shadow-sample', supplementOf: 'h1', snapshotSha256: 'h1', candidates: [{ candidateId: 'b', origin: 'real', decision: 'approved' }, { candidateId: 'x', origin: 'real', decision: null }] };
  const exported = { kind: 'radarrisas-shadow-editorial-decisions', exportedAt: '2026-12-09T01:00:00Z', sample: s, supplement: supl };
  const before = JSON.stringify(exported);
  const rows = editorialRows(exported);
  assert.deepEqual(rows.rows.map((r) => [r.candidate.id, r.candidate.review_status]).sort(), [['a', 'rejected'], ['b', 'approved']]);
  const r = compare(j, exported);
  assert.equal(r.modes.HYBRID.falsePositiveCount, 1);
  assert.equal(JSON.stringify(exported), before, 'la entrada no se modifica');
  // Falla cerrado: instantánea distinta, contradicción y decisión inválida.
  assert.throws(() => compare({ ...j, snapshotSha256: 'otra' }, exported), /no corresponden/);
  assert.throws(() => editorialRows({ ...exported, supplement: { ...supl, snapshotSha256: 'h2', supplementOf: 'h2' } }), /instantáneas distintas/);
  assert.throws(() => editorialRows({ ...exported, supplement: { ...supl, candidates: [{ candidateId: 'a', decision: 'approved' }] } }), /contradictorias/);
  assert.throws(() => editorialRows({ ...exported, supplement: { ...supl, candidates: [{ candidateId: 'b', decision: 'publicar' }] } }), /Decisión editorial inválida/);
  assert.throws(() => editorialRows({ kind: 'otra' }), /Exportación editorial inválida/);
});
