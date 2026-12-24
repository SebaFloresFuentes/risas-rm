import test from 'node:test';
import assert from 'node:assert/strict';
import { sourceRecordIdentity } from '../lib/source-record-identity.mjs';
import { classifySourceBeforeIngest } from '../lib/source-history-gate.mjs';
import { discoveryObservationKey } from '../lib/discovery-observation-key.mjs';

const original = { source: 'Ticketéalo', sourceId: 'fuente-1', url: 'https://ticketealo.cl/events/compartido', date: '2026-12-11', time: '22:30', name: 'Título anterior', priceFrom: 5000 };
test('registro estable frente a cambios de precio, título y disponibilidad', () => {
  assert.deepEqual(sourceRecordIdentity(original), sourceRecordIdentity({ ...original, name: 'Título corregido', priceFrom: 10000, availabilityStatus: 'sold_out' }));
});
test('misma URL y horario con identificadores distintos son registros diferentes', () => {
  assert.notEqual(sourceRecordIdentity(original).originKey, sourceRecordIdentity({ ...original, sourceId: 'fuente-2' }).originKey);
  assert.equal(sourceRecordIdentity(original).performanceKey, sourceRecordIdentity({ ...original, sourceId: 'fuente-2' }).performanceKey);
});
test('el mismo registro puede describir funciones distintas sin cambiar identidad de origen', () => {
  const next = { ...original, date: '2027-12-11' };
  assert.equal(sourceRecordIdentity(original).originKey, sourceRecordIdentity(next).originKey);
  assert.notEqual(sourceRecordIdentity(original).performanceKey, sourceRecordIdentity(next).performanceKey);
});
test('la URL sin identificador es alternativa débil y conserva revisión', () => {
  const record = sourceRecordIdentity({ ...original, sourceId: null });
  assert.equal(record.kind, 'url_fallback');
  assert.equal(record.needsReview, true);
  assert.equal(sourceRecordIdentity({ ...original, sourceId: null, url: null }), null);
});
test('fuentes diferentes no comparten identidad de registro', () => {
  assert.notEqual(sourceRecordIdentity(original).originKey, sourceRecordIdentity({ ...original, source: 'Comedy Pass' }).originKey);
});
test('un fallo histórico o respuesta no reconocida impide la ingesta', async () => {
  await assert.rejects(classifySourceBeforeIngest(original, async () => { throw new Error('timeout'); }), /timeout/);
  await assert.rejects(classifySourceBeforeIngest(original, async () => ({ status: 'unexpected' })), /no reconocida/);
  assert.equal(await classifySourceBeforeIngest(original, async () => ({ status: 'shared_url' })), 'shared_url');
});
test('el feed conserva anuncios diferentes con URL compartida e IDs ausentes', () => {
  const a = { source: 'Ticketplus', url: 'https://example.com/compartido', date: '2028-12-11', time: '20:00', name: 'Una función' };
  assert.notEqual(discoveryObservationKey(a), discoveryObservationKey({ ...a, name: 'Otra función' }));
  assert.notEqual(discoveryObservationKey({ ...a, source: 'Ticketealo', sourceId: 'a' }), discoveryObservationKey({ ...a, source: 'Ticketealo', sourceId: 'b' }));
});
