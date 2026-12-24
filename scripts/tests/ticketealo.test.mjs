import test from 'node:test';
import assert from 'node:assert/strict';
import { canReuseTicketealoCheckpoint, extractTicketealoCommercial, parseTicketealoCalendar, parseTicketealoDetail, ticketealoCheckpointKey } from '../lib/ticketealo.mjs';

const entry = { id: 'test', slug: 'show-comedia', title: 'SHOW DE COMEDIA 11 DE DICIEMBRE 22:30 HRS', date: '2026-12-12T01:30:00.000Z', price: 10000, presalePrice: null, place: { name: 'Sala', address: 'Providencia, Región Metropolitana' } };
const flight = value => `<script>self.__next_f.push(${JSON.stringify([1, `7:${JSON.stringify(value)}\n`])})</script>`;
const detail = (event, availability = 'InStock') => `${flight({ slug: event.slug, description: '<p>Espectáculo de stand up comedy.</p>' })}<script type="application/ld+json">${JSON.stringify({ '@type': 'Event', name: event.title, startDate: event.date, offers: { availability: `https://schema.org/${availability}` } })}</script>`;
test('checkpoint reutiliza resultados y reintenta errores o cambios de fecha', () => {
  const saved = { [ticketealoCheckpointKey(entry)]: { result: { comedy: true } } };
  assert.equal(canReuseTicketealoCheckpoint(saved, entry), true);
  assert.equal(canReuseTicketealoCheckpoint(saved, entry, true), false);
  assert.equal(canReuseTicketealoCheckpoint(saved, { ...entry, date: '2027-12-12T01:30:00.000Z' }), false);
  assert.equal(canReuseTicketealoCheckpoint({ [ticketealoCheckpointKey(entry)]: { error: 'timeout' } }, entry), false);
});
test('calendario extrae payload público y elimina URL repetida', () => {
  assert.equal(parseTicketealoCalendar(flight({ events: [entry, entry] })).length, 1);
  assert.throws(() => parseTicketealoCalendar('<html></html>'), /ausente/);
});
test('conserva funciones distintas aunque compartan título', () => {
  const values = parseTicketealoCalendar(flight({ events: [entry, { ...entry, slug: 'show-segunda-funcion' }] }));
  assert.equal(values.length, 2);
  const sameUrl = parseTicketealoCalendar(flight({ events: [entry, { ...entry, date: '2026-12-13T01:30:00.000Z' }] }));
  assert.equal(sameUrl.length, 2);
  const sharedUrl = parseTicketealoCalendar(flight({ events: [entry, { ...entry, id: 'otra-funcion' }] }));
  assert.equal(sharedUrl.length, 2);
});
test('interpreta hora de Santiago, identifica comedia y no confía en InStock', () => {
  const e = parseTicketealoDetail(detail(entry), entry);
  assert.equal(e.date, '2026-12-11'); assert.equal(e.time, '22:30');
  assert.equal(e.comedy, true); assert.equal(e.priceFrom, null);
  assert.equal(e.availabilityStatus, 'unknown');
});
test('cero, preventa y conflicto de hora no generan precios inventados', () => {
  const zero = { ...entry, price: 0 };
  assert.equal(parseTicketealoDetail(detail(zero), zero).priceFrom, null);
  const free = `<div><div><h4>${entry.title}</h4></div><p>Entrada liberada</p><label><input type="radio">General ($0)</label></div>`;
  assert.equal(parseTicketealoDetail(detail(zero) + free, zero).priceFrom, 0);
  const presale = { ...entry, presalePrice: 5000 };
  assert.equal(parseTicketealoDetail(detail(presale), presale).priceFrom, null);
  const conflict = { ...entry, title: 'COMEDIA 11 DE DICIEMBRE 22:00 HRS' };
  assert.ok(parseTicketealoDetail(detail(conflict), conflict).issues.includes('title_time_conflict'));
});
test('fecha de función diferente no confirma datos comerciales', () => {
  const other = { ...entry, date: '2026-12-12T00:30:00.000Z' };
  const e = parseTicketealoDetail(detail(other), entry);
  assert.equal(e.priceFrom, null); assert.equal(e.availabilityStatus, 'unknown');
});
test('estado visible de función completa prevalece sobre InStock genérico', () => {
  const card = `<div><div><h4>${entry.title}</h4></div><h4>Entradas Agotadas</h4><p>No hay más cupos disponibles para esta función.</p></div>`;
  assert.equal(parseTicketealoDetail(detail(entry) + card, entry).availabilityStatus, 'sold_out');
});
test('formulario específico habilitado confirma venta, no un botón genérico', () => {
  const card = `<div><div><h4>${entry.title}</h4></div><small>+ $750</small><p>Tipo de entrada</p><label><input type="radio">Normal ($10.000)</label><label><input type="radio">Preventa ($5.000)</label><form><input name="email"><input name="rut"><button>Pagar</button></form></div>`;
  assert.equal(parseTicketealoDetail(detail(entry) + card, entry).availabilityStatus, 'available');
  assert.equal(parseTicketealoDetail(detail(entry) + card, entry).serviceFee, 750);
  assert.equal(parseTicketealoDetail(detail(entry) + card, entry).priceFrom, 5000);
  assert.equal(parseTicketealoDetail(detail(entry) + '<button>Comprar</button>', entry).availabilityStatus, 'unknown');
  const disabled = card.replace('<button>', '<button disabled>');
  assert.equal(parseTicketealoDetail(detail(entry) + disabled, entry).availabilityStatus, 'unknown');
});
test('verificación comercial exige URL y fecha exactas de la función', () => {
  const card = `<div><div><h4>${entry.title}</h4></div><p>Tipo de entrada</p><label><input type="radio">Normal ($10.000)</label><form><input name="email"><input name="rut"><button>Pagar</button></form></div>`;
  const html = detail(entry) + flight(entry) + card;
  const expected = { date: '2026-12-11', time: '22:30' };
  assert.equal(extractTicketealoCommercial(html, 'https://ticketealo.cl/events/show-comedia', expected).availabilityStatus, 'available');
  assert.equal(extractTicketealoCommercial(html, 'https://ticketealo.cl/events/show-comedia', { ...expected, time: '20:00' }).availabilityStatus, 'unknown');
  assert.equal(extractTicketealoCommercial(html, 'https://otra.cl/events/show-comedia', expected).availabilityStatus, 'unknown');
});
test('últimas entradas requiere indicación explícita y estados contradictorios son unknown', () => {
  const checkout = '<p>Tipo de entrada</p><label><input type="radio">Normal ($10.000)</label><form><input name="email"><input name="rut"><button>Pagar</button></form>';
  const wrap = contents => `<div><div><h4>${entry.title}</h4></div>${contents}</div>`;
  assert.equal(parseTicketealoDetail(detail(entry) + wrap(`${checkout}<p>Últimas entradas</p>`), entry).availabilityStatus, 'limited');
  assert.equal(parseTicketealoDetail(detail(entry) + wrap(`${checkout}<p>Entradas agotadas. No hay más cupos disponibles para esta función.</p>`), entry).availabilityStatus, 'unknown');
  assert.equal(parseTicketealoDetail(detail(entry) + wrap(checkout) + '<aside>Entradas agotadas</aside>', entry).availabilityStatus, 'available');
});

// D5: reconfirmación de la función primaria contra el calendario oficial.
import { compareTicketealoListing, verifySourceObservation, TICKETEALO_CALENDAR } from '../lib/independent-source-verifier.mjs';
const club = { ...entry, id: 'evt-1', place: { name: 'Club de San Miguel', address: 'Gran Avenida 3820' } };
const obs = (over = {}) => ({ source: 'Ticketealo', source_url: `https://ticketealo.cl/events/${club.slug}`, source_record_id: 'evt-1', normalized_date: '2026-12-11', normalized_time: '22:30', date_status: 'confirmed', evidence: { fields: { title: { value: club.title }, venue: { value: 'Club de San Miguel' } } }, ...over });
test('Ticketéalo verifica solo con ID único, mismo slug y fecha/hora del calendario', () => {
  const r = compareTicketealoListing(obs(), flight({ events: [club] }), detail(club));
  assert.equal(r.result, 'verified'); assert.equal(r.attributes.commune, 'San Miguel');
  assert.equal(r.attributes.source_record_id, 'evt-1'); assert.equal(r.yearEvidence, 'explicit_year_from_source');
  // Dirección explícita con comuna y región, recinto fuera del catálogo.
  const sala = { ...club, place: { name: 'Sala Nueva', address: 'Av. Siempre Viva 1, Providencia, Región Metropolitana' } };
  const r2 = compareTicketealoListing(obs({ evidence: { fields: { title: { value: club.title } } } }), flight({ events: [sala] }), detail(sala));
  assert.equal(r2.result, 'verified'); assert.equal(r2.attributes.commune, 'Providencia');
});
test('Ticketéalo distingue «no encontrada», «no única» y slug ajeno', () => {
  assert.deepEqual(compareTicketealoListing(obs(), flight({ events: [{ ...club, id: 'otra' }] }), detail(club)).conflicts, ['performance_not_found_in_listing']);
  const twice = flight({ events: [club, { ...club, slug: 'show-copia' }] });
  assert.deepEqual(compareTicketealoListing(obs(), twice, detail(club)).conflicts, ['source_record_not_unique']);
  const moved = compareTicketealoListing(obs(), flight({ events: [{ ...club, slug: 'otro-show' }] }), detail(club));
  assert.equal(moved.result, 'mismatch'); assert.deepEqual(moved.conflicts, ['source_url_identity_conflict']);
  assert.deepEqual(compareTicketealoListing(obs({ source_record_id: null }), flight({ events: [club] }), detail(club)).conflicts, ['missing_source_identity_or_listing']);
  assert.deepEqual(compareTicketealoListing(obs(), '<html></html>', detail(club)).conflicts, ['listing_unavailable_or_ambiguous']);
});
test('Ticketéalo: otra función del mismo show no se confunde ni se fusiona', () => {
  // Misma ficha y título, otra fecha en el calendario: la ficha no confirma esta función.
  const second = { ...club, id: 'evt-2', date: '2026-12-13T01:30:00.000Z' };
  const r = compareTicketealoListing(obs({ source_record_id: 'evt-2' }), flight({ events: [club, second] }), detail(club));
  assert.equal(r.result, 'unavailable'); assert.deepEqual(r.conflicts, ['performance_not_confirmed_on_detail']);
  // La observación con otra hora se rechaza como conflicto, no se corrige.
  const late = compareTicketealoListing(obs({ normalized_time: '21:00' }), flight({ events: [club] }), detail(club));
  assert.equal(late.result, 'mismatch'); assert.ok(late.conflicts.includes('time_conflict'));
  const day = compareTicketealoListing(obs({ normalized_date: '2027-12-11' }), flight({ events: [club] }), detail(club));
  assert.ok(day.conflicts.includes('date_conflict'));
});
test('Ticketéalo no verifica sin comedia ni con geografía contradictoria o ausente', () => {
  const plain = `<script type="application/ld+json">${JSON.stringify({ '@type': 'Event', name: 'CONCIERTO', startDate: club.date })}</script>`;
  const concert = { ...club, title: 'CONCIERTO' };
  const r = compareTicketealoListing(obs({ evidence: { fields: { title: { value: 'CONCIERTO' } } } }), flight({ events: [concert] }), plain);
  assert.equal(r.result, 'mismatch'); assert.ok(r.conflicts.includes('category_unconfirmed'));
  const wrong = { ...club, place: { name: 'Club de San Miguel', address: 'Gran Avenida 3820, Providencia, Región Metropolitana' } };
  assert.ok(compareTicketealoListing(obs(), flight({ events: [wrong] }), detail(wrong)).conflicts.includes('geography_conflict'));
  const city = { ...club, place: { name: 'Sala Nueva', address: 'Calle 1, Santiago' } };
  assert.deepEqual(compareTicketealoListing(obs({ evidence: { fields: { title: { value: club.title } } } }), flight({ events: [city] }), detail(city)).conflicts, ['geography_unconfirmed']);
});
test('Ticketéalo: un error de red o una IP no pública conserva desconocido', async () => {
  // Sin red real: una IP no pública se rechaza antes de conectar.
  const down = await verifySourceObservation(obs(), { listingCache: new Map(), resolver: async () => [{ address: '127.0.0.1', family: 4 }] });
  assert.equal(down.result, 'unavailable'); assert.deepEqual(down.conflicts, ['source_unavailable_or_invalid']);
  assert.equal(TICKETEALO_CALENDAR, 'https://ticketealo.cl/calendario');
});
