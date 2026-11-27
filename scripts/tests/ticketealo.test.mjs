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
