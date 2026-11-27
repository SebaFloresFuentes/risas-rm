import test from 'node:test';
import assert from 'node:assert/strict';
import { parseClubShows } from '../lib/club-san-miguel.mjs';

test('cartelera conserva funciones, precio cero ambiguo y disponibilidad desconocida', () => {
  const base = { activo: true, titulo: 'Stand up', categoria: 'Stand Up', fechaHoraISO: '2026-12-04T20:00:00', hora: '20:00', precio: '$0', urlDestino: 'https://example.com/funcion' };
  const events = parseClubShows([{ ...base, _id: '1' }, { ...base, _id: '2', fechaHoraISO: '2026-12-04T22:00:00', hora: '22:00' }]);
  assert.equal(events.length, 2);
  assert.equal(events[0].priceFrom, null);
  assert.ok(events[0].issues.includes('zero_price_unverified'));
  assert.equal(events[0].availabilityStatus, 'unknown');
  assert.notEqual(events[0].time, events[1].time);
  assert.throws(() => parseClubShows({ error: true }));
});

test('discrepancia horaria se conserva para revisión', () => {
  const [event] = parseClubShows([{ activo: true, fechaHoraISO: '2026-12-04T22:30:00', hora: '22:30', urlDestino: 'https://ticketealo.cl/events/show-22-00-hrs' }]);
  assert.ok(event.issues.includes('ticket_url_time_conflict'));
});
