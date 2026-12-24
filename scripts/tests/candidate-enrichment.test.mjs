import test from 'node:test';
import assert from 'node:assert/strict';
import { planEnrichment, candidateIdentity } from '../lib/candidate-enrichment.mjs';

const src = (extra = {}) => ({ source_namespace: 'palermo', source_id: '42', source_id_verified: true, event_date: '2026-12-10', event_time: '21:00', source_url: 'https://example.test/e/42', ...extra });
const confirmed = names => ({ status: 'confirmed', names, provenance: 'source_structured_artists' });

test('solo sugiere completar campos vacíos de pendientes y nunca escribe', () => {
  const r = planEnrichment({
    existing: [{ review_status: 'pending', candidate: src({ comedian: null, show: 'Stand-up comedy', venue: 'Palermo Teatro Bar' }) }],
    fresh: [{ candidate: src({ comedian: 'Angelo Soul', show: 'Docente Indecente', venue: 'Palermo' }), comedianIdentification: confirmed(['Angelo Soul']) }],
  });
  assert.equal(r.writesPerformed, false);
  assert.deepEqual(r.suggestions.map(s => [s.field, s.value, s.identityStrength]), [['comedian', 'Angelo Soul', 'source'], ['show', 'Docente Indecente', 'source']]);
  assert.deepEqual(r.conflicts.map(c => [c.field, c.current, c.observed]), [['venue', 'Palermo Teatro Bar', 'Palermo']]);
});

test('omite aprobadas, rechazadas, duplicadas, archivadas y estados desconocidos', () => {
  const fresh = [{ candidate: src({ comedian: 'A B' }), comedianIdentification: confirmed(['A B']) }];
  const r = planEnrichment({ fresh, existing: [
    { review_status: 'approved', candidate: src() }, { review_status: 'rejected', candidate: src() },
    { review_status: 'duplicate', candidate: src() }, { review_status: 'pending', archived_at: '2026-12-01T00:00:00Z', candidate: src() },
    { review_status: 'otro', candidate: src() },
  ] });
  assert.equal(r.suggestions.length, 0);
  assert.deepEqual(r.summary.skipped, { estado_approved: 1, estado_rejected: 1, estado_duplicate: 1, archivada: 1, estado_desconocido: 1 });
});

test('un comediante inferido es solo una pista, no un valor', () => {
  const r = planEnrichment({
    existing: [{ candidate: src() }],
    fresh: [{ candidate: src(), comedianIdentification: { status: 'inferred', names: ['Ignacio Socias'], provenance: 'title_names_before_date' } }],
  });
  assert.equal(r.suggestions.length, 0);
  assert.deepEqual(r.hints.map(h => h.value), ['Ignacio Socias']);
});

test('la identidad exige mismo registro, fecha y hora; otra función no se enriquece', () => {
  const r = planEnrichment({
    existing: [{ candidate: src({ event_time: '20:00' }) }],
    fresh: [{ candidate: src({ comedian: 'A B' }), comedianIdentification: confirmed(['A B']) }],
  });
  assert.equal(r.suggestions.length, 0);
  assert.equal(r.summary.skipped.sin_observacion_nueva, 1);
});

test('identidad por clave de descubrimiento queda marcada como débil y la ambigua se omite', () => {
  const weak = { source_url: 'https://example.test/x', event_date: '2026-12-10', event_time: '21:00' };
  assert.equal(candidateIdentity(weak, 'url|x|2026-12-10|21:00').strength, 'weak');
  assert.equal(candidateIdentity({ source_namespace: 'p', source_id: '1', source_id_verified: false }), null);
  const r = planEnrichment({
    existing: [{ discoveryKey: 'k1', candidate: weak }, { discoveryKey: 'k2', candidate: weak }],
    fresh: [{ discoveryKey: 'k1', candidate: { ...weak, comuna: 'Providencia' } }, { discoveryKey: 'k2', candidate: weak }, { discoveryKey: 'k2', candidate: { ...weak, comuna: 'Ñuñoa' } }],
  });
  assert.deepEqual(r.suggestions.map(s => [s.field, s.value, s.review]), [['comuna', 'Providencia', 'identidad_debil_revisar']]);
  assert.equal(r.summary.skipped.identidad_ambigua, 1);
});

test('el mismo elenco en otro orden no es conflicto', () => {
  const r = planEnrichment({
    existing: [{ candidate: src({ comedian: 'Pedro Ruminot + Alison Mandel' }) }],
    fresh: [{ candidate: src({ comedian: 'Alison Mandel + Pedro Ruminot' }), comedianIdentification: confirmed(['Alison Mandel', 'Pedro Ruminot']) }],
  });
  assert.equal(r.conflicts.length, 0);
});

test('las cargas solo llevan comediante confirmado y espectáculo explícito, con la identidad de la ingesta', async () => {
  const { buildSuggestionPayloads } = await import('../lib/candidate-enrichment.mjs');
  const a = { source_url: 'https://ticketealo.cl/events/a', event_date: '2026-12-15', event_time: '19:30' };
  const b = { source_url: 'https://comedypass.online/tienda/b', event_date: '2026-12-16', event_time: '20:00' };
  const plan = { candidateActions: [
    { action: 'source_incomplete_history_check_required', idempotencyKey: 'origin|perf', candidate: { ...a, source_id_verified: true, source_namespace: 'ticketealo', source_id: 'id-1' } },
    { action: 'incomplete_history_check_required', idempotencyKey: 'url|b|2026-12-16|20:00', candidate: { ...b, source_id_verified: false } },
  ] };
  const normalized = {
    comedianIdentification: [{ ...a, status: 'inferred', names: ['Lu Namor'], provenance: 'title_names_before_date_after_con' }, { ...b, status: 'confirmed', names: ['Ignacio Socias'], provenance: 'catalogue_alias' }],
    showIdentification: [{ ...a, show: 'Colitas de Mono', provenance: 'title_segment_rule' }, { ...b, show: 'Ponte Tú', provenance: 'title_quoted' }],
  };
  const p = buildSuggestionPayloads(plan, normalized, { runId: 'r' });
  assert.deepEqual(p.map(x => [x.field, x.value, x.discovery_key ?? x.source_id, x.evidence_status]), [
    ['comedian', 'Ignacio Socias', 'url|b|2026-12-16|20:00', 'confirmed'],
    ['show', 'Ponte Tú', 'url|b|2026-12-16|20:00', 'confirmed'],
  ]);
});
