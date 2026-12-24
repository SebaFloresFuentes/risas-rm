import test from 'node:test';
import assert from 'node:assert/strict';
import { assessField, assessTemporal, compareObservation, corroborateField, resolveVenue } from '../lib/evidence-assessment.mjs';

test('fuente competente, inferencia y contradicción conservan niveles distintos', () => {
  const assertion = { value: 'Show', status: 'confirmed', provenance: 'listing' };
  assert.equal(assessField('Ticketplus', 'title', assertion, 'https://ticketplus.cl/events/1').level, 'E1');
  assert.equal(assessField('Ticketplus', 'title', assertion, 'https://example.com/1').level, 'E4');
  assert.equal(assessField('Desconocida', 'title', assertion).level, 'E4');
  assert.equal(assessField('Ticketplus', 'title', { ...assertion, status: 'inferred' }).level, 'E3');
  const o = source => ({ source, sourceUrl: source === 'Ticketplus' ? 'https://ticketplus.cl/x' : 'https://puntoticket.com/x', performance: { date: '2027-01-01', time: '20:00', dateStatus: 'confirmed', title: 'Show', venue: 'Sala' }, assertion });
  assert.equal(corroborateField('title', [o('Ticketplus'), o('PuntoTicket')]).level, 'E2');
  assert.equal(corroborateField('title', [o('Ticketplus'), { ...o('PuntoTicket'), assertion: { ...assertion, value: 'Otro' } }]).level, 'E4');
  assert.equal(corroborateField('title', [o('Ticketplus'), { ...o('PuntoTicket'), performance: { ...o('PuntoTicket').performance, venue: 'Otra' } }]).level, 'E4');
});
test('catálogo hereda únicamente recinto conocido y conserva contradicción', () => {
  assert.equal(resolveVenue('Club de San Miguel').inherited.commune, 'San Miguel');
  assert.equal(resolveVenue('Palermo Teatro Bar').inherited.commune, 'Providencia');
  assert.deepEqual(resolveVenue('Palermo Teatro Bar', 'Ñuñoa').conflicts, ['venue_commune_conflict']);
  assert.equal(resolveVenue('Otro teatro').inherited, null);
});
test('identidad de origen requiere ID de fuente y función exacta', () => {
  const c = { ticket_provider: 'Ticketealo', source_record_id: 'id', source_event_date: '2027-01-01', source_event_time: '20:00', source_url: 'https://example.com/x' };
  const o = { source: 'Ticketealo', source_record_id: 'id', normalized_date: '2027-01-01', normalized_time: '20:00', source_url: 'https://example.com/x' };
  assert.equal(compareObservation(c, o).relation, 'source_record');
  assert.equal(compareObservation(c, { ...o, normalized_time: '22:00' }).relation, 'independent');
  assert.equal(compareObservation(c, { ...o, source_record_id: null }).relation, 'ambiguous');
  assert.equal(compareObservation(c, { ...o, source: 'Comedy Pass' }).relation, 'different_source');
});
test('fecha inferida no se convierte en explícita al recibir apoyo', () => {
  const o = { source: 'Comedy Pass', source_url: 'https://comedypass.online/x', date_status: 'inferred', normalized_date: '2027-01-01', normalized_time: '20:00', evidence: { fields: { title: { value: 'Show' }, venue: { value: 'Sala' } } } };
  assert.equal(assessTemporal(o).state, 'inferred_unbacked');
  assert.equal(assessTemporal({ ...o, date_status: 'confirmed', source_url: 'https://example.com/x' }).state, 'untrusted_source');
  assert.deepEqual(assessTemporal(o, [{ ...o, source: 'Ticketplus', source_url: 'https://ticketplus.cl/x', date_status: 'confirmed' }]), { level: 'E3', state: 'inferred_supported' });
  assert.equal(assessTemporal(o, [{ ...o, source: 'Ticketplus', source_url: 'https://ticketplus.cl/x', date_status: 'confirmed', normalized_time: '22:00' }]).state, 'inferred_unbacked');
  assert.equal(assessTemporal({ ...o, evidence: { fields: { title: { value: 'Viernes 1 de enero' } } } }).state, 'inferred_weekday_supported');
  assert.equal(assessTemporal({ ...o, evidence: { fields: { title: { value: 'Sábado 1 de enero' } } } }).state, 'weekday_conflict');
});
