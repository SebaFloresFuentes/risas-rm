import test from 'node:test';
import assert from 'node:assert/strict';
import { VENUES } from '../lib/evidence-assessment.mjs';
import { applyCorroboration, corroboratePerformers, crossSourceCorroborationEnabled } from '../lib/cross-source-corroboration.mjs';

const ctx = { venues: VENUES, venueTerms: VENUES.flatMap(v => v.aliases) };
// Observaciones reales de la ejecución de staging 47689599137 (títulos públicos).
const club = { source: 'Club San Miguel', name: 'MEY ZAMORA EN EL CLUB', date: '2026-12-11', time: '22:30', venue: 'Club San Miguel', address: 'San Miguel, Región Metropolitana', url: 'https://ticketealo.cl/events/mey-zamora-en-el-club-san-miguel-11-de-diciembre-22-30-hrs', listingUrl: 'https://www.elclubsanmiguel.com/shows/' };
const clubOther = { ...club, name: 'DON CARTER EN EL CLUB', url: 'https://ticketealo.cl/events/don-carter-en-el-club-san-miguel-11-de-diciembre-22-30-hrs' };
const ticketealo = { source: 'Ticketealo', name: 'MEY ZAMORA EN EL CLUB SAN MIGUEL 11 DE DICIEMBRE 22:30 HRS', date: '2026-12-11', time: '22:30', dateStatus: 'confirmed', venue: 'CLUB DE SAN MIGUEL', address: 'LLANO SUBERCASEAUX 3597, San Miguel, Región Metropolitana', url: club.url, sourceUrl: club.url };
const comedyPass = { source: 'Comedy Pass', name: 'MEY ZAMORA 11 DICIEMBRE 22:30 HRS. CLUB SAN MIGUEL', date: '2026-12-11', time: '22:30', dateStatus: 'inferred', venue: null, address: 'Llano Subercaseaux #3597, San Miguel.', url: 'https://comedypass.online/tienda/mey-zamora-11-diciembre-2230-hrs-club-san-miguel/' };
const inferred = { status: 'inferred', names: ['Mey Zamora'], provenance: 'title_names_before_date', show: null };

test('Mey Zamora: dos fuentes independientes con fecha explícita y la misma ficha, pese a la función simultánea', () => {
  const r = corroboratePerformers([club, clubOther, ticketealo, comedyPass], ctx);
  const mey = r.evaluations.find(e => e.names.includes('Mey Zamora'));
  assert.equal(mey.status, 'confirmed');
  assert.equal(mey.simultaneous, true);
  assert.deepEqual(mey.counted.map(c => c.source).sort(), ['Club San Miguel', 'Ticketealo']);
  assert.deepEqual(mey.supporting.map(s => [s.source, s.dateExplicit]), [['Comedy Pass', false]], 'el año inferido apoya, no cuenta');
  assert.equal(r.evaluations.find(e => e.names.includes('Don Carter')).status, 'not_corroborated');
  const up = applyCorroboration(inferred, comedyPass, { ...r, venues: VENUES });
  assert.equal(up.status, 'confirmed');
  assert.equal(up.provenance, 'cross_source_title_corroboration:Club San Miguel, Ticketealo');
  assert.equal(comedyPass.dateStatus, 'inferred', 'la fecha sigue inferida');
  assert.equal(applyCorroboration({ ...inferred, names: ['Don Carter'] }, clubOther, { ...r, venues: VENUES }).status, 'inferred');
});

test('no basta con títulos o URL coincidentes', () => {
  // Una sola fuente, aunque repita la ficha.
  assert.equal(corroboratePerformers([club, { ...club }], ctx).evaluations[0].status, 'not_corroborated');
  // Dos fuentes, pero una con año inferido.
  assert.equal(corroboratePerformers([club, comedyPass], ctx).evaluations[0].status, 'not_corroborated');
  // Misma URL y nombre, pero otra hora: otra función; además, contradicción de hora.
  const r = corroboratePerformers([club, { ...ticketealo, time: '20:00' }], ctx);
  assert.ok(r.evaluations.every(e => e.status === 'not_corroborated'));
  assert.ok(r.evaluations.some(e => e.reasons.includes('conflicting_time_for_same_listing')));
  // Recinto no verificado: sin identidad de función.
  assert.equal(corroboratePerformers([{ ...club, venue: 'Bar X', address: null }, { ...ticketealo, venue: 'Bar X', address: null }], ctx).evaluations.length, 0);
  // Publicador no oficial para la fuente.
  assert.equal(corroboratePerformers([club, { ...ticketealo, url: 'https://otra.cl/x', sourceUrl: 'https://otra.cl/x' }], ctx).evaluations[0].status, 'not_corroborated');
});

test('contradicciones y nombres ambiguos bloquean', () => {
  const other = { ...ticketealo, name: 'PEDRO PEREZ EN EL CLUB SAN MIGUEL 11 DE DICIEMBRE 22:30 HRS' };
  assert.deepEqual(corroboratePerformers([club, other], ctx).evaluations[0].reasons.includes('conflicting_title_names'), true);
  const structured = { ...ticketealo, sourceEvidence: { artists: ['Otra Persona'] } };
  assert.ok(corroboratePerformers([club, structured], ctx).evaluations[0].reasons.includes('conflicting_structured_performers'));
  const single = n => ({ ...n, name: n.name.replace('MEY ZAMORA', 'MEY') });
  assert.ok(corroboratePerformers([single(club), single(ticketealo)], ctx).evaluations[0].reasons.includes('single_word_name'));
  // Elenco parcial: «A y B» frente a «A» es otro elenco.
  const duo = { ...ticketealo, name: 'MEY ZAMORA Y PEDRO PEREZ EN EL CLUB SAN MIGUEL 11 DE DICIEMBRE 22:30 HRS' };
  assert.equal(corroboratePerformers([club, duo], ctx).evaluations[0].status, 'not_corroborated');
});

test('apagada por defecto', () => {
  assert.equal(crossSourceCorroborationEnabled({}), false);
  assert.equal(crossSourceCorroborationEnabled({ RADARRISAS_CROSS_SOURCE_CORROBORATION: 'true' }), true);
});
