import test from 'node:test';
import assert from 'node:assert/strict';
import { candidateMetrics, compareMetrics, PLACEHOLDER_SHOW } from '../lib/candidate-metrics.mjs';

const normalized = {
  candidates: [
    { comedian: 'A', show: PLACEHOLDER_SHOW, event_date: '2026-12-10', event_time: '20:00', venue: 'V', comuna: 'Providencia', price_from: null, ticket_provider: 'PuntoTicket', source_id_verified: false },
  ],
  needsVerification: [
    { comedian: null, show: null, event_date: '2026-12-11', event_time: '21:00', venue: 'V', comuna: null, price_from: 1000, ticket_provider: 'Comedy Pass', source_id_verified: false, issues: ['comedian_not_confirmed', 'commune_not_confirmed'] },
    { comedian: null, show: 'S', event_date: '2026-12-12', event_time: '21:00', venue: null, comuna: 'Ñuñoa', price_from: 1000, ticket_provider: 'Comedy Pass', source_id_verified: true, issues: ['comedian_not_confirmed'] },
  ],
  excluded: [], duplicates: [],
  comedianIdentification: [{ status: 'confirmed', names: ['A'], provenance: 'catalogue_alias' }, { status: 'inferred', names: ['B'], provenance: 'title_names_en_venue' }, { status: 'unknown', names: [], provenance: null }],
};

test('cuenta motivos, combinaciones, vacíos y procedencia sin modificar la entrada', () => {
  const copy = structuredClone(normalized);
  const m = candidateMetrics({ normalized: copy });
  assert.deepEqual(copy, normalized);
  assert.deepEqual(m.totals, { candidates: 3, readyForReview: 1, needsVerification: 2, excluded: 0, duplicates: 0 });
  assert.deepEqual(m.issues, { comedian_not_confirmed: 2, commune_not_confirmed: 1 });
  assert.equal(m.issueCombinations['comedian_not_confirmed+commune_not_confirmed'], 1);
  assert.equal(m.comedianNotConfirmedByProvider['Comedy Pass'], 2);
  assert.equal(m.emptyFields.show, 2, 'el nombre provisional cuenta como vacío');
  assert.equal(m.emptyFields.comedian, 2);
  assert.equal(m.emptyFields.price_from, 1);
  assert.deepEqual(m.comedianIdentification.status, { confirmed: 1, inferred: 1, unknown: 1 });
  assert.equal(m.comedianIdentification.inferredWithSuggestion, 1);
});

test('resume observaciones y fuentes cuando existen', () => {
  const observations = { observations: [
    { source: 'Comedy Pass', source_record_id: null, date_status: 'inferred', year_inference_method: 'next', evidence: { fields: { artists: { status: 'unknown' } }, conflicts: ['venue_not_confirmed'] } },
    { source: 'Palermo Teatro Bar', source_record_id: 'x', date_status: 'confirmed', year_inference_method: null, evidence: { fields: { artists: { status: 'inferred' } }, conflicts: [] } },
  ] };
  const manifest = { sources: [{ name: 'Comedy Pass', status: 'success', found: 100, errors: 0 }] };
  const m = candidateMetrics({ normalized, observations, manifest });
  assert.equal(m.observations.total, 2);
  assert.equal(m.observations.dateStatus['inferred (next)'], 1);
  assert.equal(m.observations.sourceRecordId['Comedy Pass: sin ID'], 1);
  assert.deepEqual(m.observations.fieldStatus.artists, { inferred: 1, unknown: 1 });
  assert.deepEqual(m.observations.conflicts, { venue_not_confirmed: 1 });
  assert.deepEqual(m.sources['Comedy Pass'], { status: 'success', found: 100, errors: 0 });
});

test('rechaza artefactos con forma inesperada', () => {
  assert.throws(() => candidateMetrics({ normalized: {} }), /forma esperada/);
});

test('compara dos ejecuciones solo por diferencias numéricas', () => {
  const a = candidateMetrics({ normalized });
  const b = candidateMetrics({ normalized: { ...normalized, needsVerification: normalized.needsVerification.slice(1), candidates: [...normalized.candidates, normalized.candidates[0]] } });
  const d = compareMetrics(a, b);
  assert.deepEqual(d['totals.readyForReview'], { before: 1, after: 2, delta: 1 });
  assert.deepEqual(d['issues.commune_not_confirmed'], { before: 1, after: 0, delta: -1 });
  assert.equal(d['totals.candidates'], undefined);
});
