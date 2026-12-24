import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePalermoEvent, parsePalermoPage } from '../lib/palermo.mjs';
import { discoveryObservationKey } from '../lib/discovery-observation-key.mjs';

const fixture = { documentId: 'source-1', slug: 'show-2026', name: 'Show', date: '2026-12-03', time: '19:30:00', category: 'standup', price: 0, ticketsAvailable: true, local: { name: 'Palermo Teatro Bar', address: 'José Manuel Infante 1414, Providencia, Región Metropolitana' }, ticketing: [{ url: 'https://example.com/show', price: 0 }] };
function html(value) {
  const serialized = `b:${JSON.stringify(['$', 'component', null, value])}\n`;
  const midpoint = Math.floor(serialized.length / 2);
  return [serialized.slice(0, midpoint), serialized.slice(midpoint)].map(chunk => `<script>self.__next_f.push(${JSON.stringify([1, chunk])})</script>`).join('');
}
test('Palermo reconstruye Flight fragmentado y valida paginación', () => {
  assert.deepEqual(parsePalermoPage(html({ events: [fixture], currentPage: 2, totalPages: 3 })), { events: [fixture], currentPage: 2, totalPages: 3 });
  assert.throws(() => parsePalermoPage(html({ events: [], currentPage: 3, totalPages: 2 })));
  assert.throws(() => parsePalermoPage('<html>error</html>'));
});
test('Palermo conserva función, ubicación e identidad sin confirmar stock ni precio genérico', () => {
  const e = normalizePalermoEvent(fixture, '2026-11-29T00:00:00Z');
  assert.equal(e.date, '2026-12-03'); assert.equal(e.time, '19:30');
  assert.equal(e.sourceId, 'source-1'); assert.match(e.address, /Providencia/);
  assert.equal(e.priceFrom, null); assert.equal(e.availabilityStatus, 'unknown');
  assert.equal(e.evidence.listingPrice, 0); assert.equal(e.comedy, true);
  assert.equal(normalizePalermoEvent({ ...fixture, category: 'otro' }).comedy, false);
  assert.ok(normalizePalermoEvent({ ...fixture, name: 'Show 19:30 y 22:00' }).issues.includes('multiple_title_times_review'));
  assert.throws(() => normalizePalermoEvent({ ...fixture, slug: '../outside' }));
});
test('funciones con URL compartida se distinguen por identidad y hora', () => {
  const a = normalizePalermoEvent(fixture);
  const b = normalizePalermoEvent({ ...fixture, documentId: 'source-2', time: '22:00:00' });
  assert.notEqual(discoveryObservationKey(a), discoveryObservationKey(b));
  assert.equal(discoveryObservationKey(a), discoveryObservationKey(normalizePalermoEvent(fixture)));
});
