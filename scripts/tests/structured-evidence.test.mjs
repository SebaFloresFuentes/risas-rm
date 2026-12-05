import test from 'node:test';
import assert from 'node:assert/strict';
import { structuredEvidence } from '../lib/structured-evidence.mjs';

const base = { name: 'Show', date: '2027-01-03', time: '20:00', url: 'https://example.com/a', sourceUrl: 'https://example.com/a', venue: 'Sala', address: 'Providencia', region: 'rm', issues: [] };
test('las seis fuentes conservan procedencia sin confundir etiquetas con identificadores', () => {
  for (const source of ['Ticketplus','PuntoTicket','Comedy Pass','Club San Miguel','Ticketealo','Palermo Teatro Bar']) {
    const result = structuredEvidence({ ...base, source, sourceId: 'source-id', sourceEvidence: { originalDate: '2027-01-03', categoryContext: 'standup' } }, '77777777-0000-4000-8000-000000000001', '2026-11-30T20:00:00Z');
    assert.equal(result.source, source);
    assert.equal(result.source_record_id, ['Club San Miguel','Ticketealo','Palermo Teatro Bar'].includes(source) ? 'source-id' : null);
    assert.equal(result.evidence.fields.commune.status, 'unknown');
    assert.equal(result.extractor_version, 'unversioned');
  }
});
test('inferencia, conflictos y funciones con URL compartida se conservan', () => {
  const a = structuredEvidence({ ...base, source: 'Comedy Pass', dateStatus: 'inferred', issues: ['possible_match'], sourceEvidence: { originalDate: { day: 3, month: 1 } } }, '77777777-0000-4000-8000-000000000001', '2026-11-30T20:00:00Z');
  const b = structuredEvidence({ ...base, time: '22:00', source: 'Comedy Pass', dateStatus: 'inferred' }, '77777777-0000-4000-8000-000000000001', '2026-11-30T20:00:00Z');
  assert.equal(a.date_status, 'inferred'); assert.match(a.year_inference_method, /santiago/);
  assert.deepEqual(JSON.parse(a.evidence.fields.original_date.value), { day: 3, month: 1 });
  assert.equal(a.evidence.fields.original_date.status, 'confirmed');
  assert.equal(a.evidence.fields.active_upcoming_listing, undefined);
  assert.equal(a.evidence.fields.year_inference_support.value, 'review_required');
  assert.deepEqual(a.evidence.conflicts, ['possible_match']); assert.notEqual(a.performance_key, b.performance_key);
});
test('fecha ambigua sin año conserva su estado sin inventar una fecha', () => {
  const result = structuredEvidence({ ...base, source: 'Comedy Pass', date: null, dateStatus: 'ambiguous' }, '77777777-0000-4000-8000-000000000001', '2026-11-30T20:00:00Z');
  assert.equal(result.date_status, 'ambiguous');
  assert.equal(result.normalized_date, null);
  assert.equal(result.evidence.fields.year_inference_support.value, 'review_required');
});
test('URL no segura o fuente desconocida no genera observación', () => {
  assert.equal(structuredEvidence({ ...base, source: 'Otra' }, 'x', 'x'), null);
  assert.equal(structuredEvidence({ ...base, source: 'Ticketplus', sourceUrl: 'http://example.com' }, 'x', 'x'), null);
});
test('la comuna explícita se distingue de ciudad y contradicciones', () => {
  const geography = { provinces: { Santiago: ['Santiago', 'Providencia', 'Ñuñoa'] } };
  const make = address => structuredEvidence({ ...base, source: 'Palermo Teatro Bar', address }, '77777777-0000-4000-8000-000000000001', '2026-11-30T20:00:00Z', geography);
  assert.equal(make('Calle, Providencia, Santiago').evidence.fields.commune.value, 'Providencia');
  assert.equal(make('Calle, Santiago').evidence.fields.commune.status, 'unknown');
  assert.ok(make('Calle, Providencia, Ñuñoa').evidence.conflicts.includes('contradictory_communes'));
});
