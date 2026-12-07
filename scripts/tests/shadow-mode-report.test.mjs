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
