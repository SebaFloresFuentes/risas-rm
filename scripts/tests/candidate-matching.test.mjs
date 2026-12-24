import test from 'node:test';
import assert from 'node:assert/strict';
import { compareCandidates } from '../lib/candidate-matching.mjs';

const a = { editorial_notes: 'Título original: MEY ZAMORA EN EL CLUB', event_date: '2026-12-11', event_time: '22:30', venue: 'Club de San Miguel' };
const b = { editorial_notes: 'Título original: MEY ZAMORA 11 DICIEMBRE', event_date: '2026-12-11', event_time: '22:30', venue: null };
test('detecta coincidencia probable con recinto ausente y año inferido', () => assert.equal(compareCandidates(a, b).reason, 'artist_date_time_missing_venue'));
test('el cambio de año inferido no oculta una posible coincidencia', () => assert.equal(compareCandidates(a, { ...b, event_date: '2027-12-11', dateStatus: 'inferred' }).status, 'possible'));
test('años explícitos distintos son funciones independientes', () => assert.equal(compareCandidates(a, { ...b, event_date: '2027-12-11' }).status, 'independent'));
test('una URL compartida no confirma una fecha inferida', () => assert.equal(compareCandidates({ ...a, url: 'https://example.com/a', dateStatus: 'inferred' }, { ...b, url: 'https://example.com/a' }).status, 'possible'));
test('tildes, mayúsculas y puntuación se normalizan sin inventar alias', () => assert.equal(compareCandidates({ ...a, comedian: 'MÉY-Zamora' }, { ...b, comedian: 'mey zamora' }).status, 'possible'));
test('no fusiona funciones del mismo artista a distintas horas', () => assert.equal(compareCandidates(a, { ...b, event_time: '20:00' }).status, 'independent'));
test('recintos contradictorios y alias requieren revisión, no fusión', () => {
  assert.equal(compareCandidates(a, { ...b, venue: 'Sala distinta' }).reason, 'venue_conflict');
  assert.equal(compareCandidates(a, { ...b, venue: 'Club San Miguel' }).reason, 'artist_date_time_venue');
});
