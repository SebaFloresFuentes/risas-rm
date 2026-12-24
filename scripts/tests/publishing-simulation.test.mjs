import test from 'node:test';
import assert from 'node:assert/strict';
import { simulatePublishing, santiagoNow } from '../lib/publishing-simulation.mjs';

const candidate = { comedian: 'Artista', show: 'Show', event_date: '2026-12-01', event_time: '20:00', venue: 'Sala', comuna: 'Providencia', source_url: 'https://example.com/a', ticket_url: 'https://example.com/a' };
test('los tres modos conservan revisión cuando no existe evidencia verificable', () => {
  for (const mode of ['MANUAL', 'HYBRID', 'EXTENDED']) assert.equal(simulatePublishing(candidate, mode, { date: '2026-11-30', time: '12:00' }).classification, 'review');
  assert.throws(() => simulatePublishing(candidate, 'INVALID', { date: '2026-11-30' }));
});
test('fecha vencida se bloquea y año inferido se conserva como advertencia', () => {
  const x = simulatePublishing({ ...candidate, editorial_notes: 'año inferido; posible coincidencia' }, 'EXTENDED', { date: '2026-12-01', time: '20:00' });
  assert.equal(x.classification, 'blocked'); assert.equal(x.inferred, true); assert.equal(x.possibleDuplicate, true);
});
test('datos faltantes no reciben valores inventados y zona horaria es Santiago', () => {
  assert.ok(simulatePublishing({ ...candidate, venue: null }, 'HYBRID', { date: '2026-11-30' }).missing.includes('venue'));
  assert.deepEqual(santiagoNow(new Date('2027-01-01T02:00:00Z')), { date: '2026-12-31', time: '23:00' });
});
