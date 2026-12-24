import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyComedyPassListedPerformance, COMEDYPASS_CITY_LISTING } from '../lib/independent-source-verifier.mjs';
import { structuredEvidence } from '../lib/structured-evidence.mjs';

// Estructura reducida de las páginas reales de Comedy Pass (2026-12-07):
// ficha WooCommerce con h1, canónica, JSON-LD WebPage y descripción breve;
// cartelera /santiago/ con enlaces a.woocommerce-loop-product__link.
const url = 'https://comedypass.online/tienda/qa-comica-17-de-diciembre-1930-hrs-palermo-teatro-bar/';
const title = 'QA CÓMICA 17 DE DICIEMBRE 19:30 HRS. PALERMO TEATRO BAR';
const now = new Date('2026-12-07T23:00:00Z');
const product = ({ h1 = title, desc = 'Una divertida jornada de comedia. La cita es el 17 de diciembre a las 19:30 hrs. en Palermo teatro bar ubicado en Jose Manuel Infante #1414 , Providencia,Santiago.', published = '2026-06-30T23:30:51+00:00' } = {}) =>
  `<html><head><link rel="canonical" href="${url}"><script type="application/ld+json">${JSON.stringify({ '@graph': [{ '@type': 'WebPage', '@id': url, url, ...(published ? { datePublished: published } : {}) }] })}</script></head>
  <body class="single-product postid-1145377"><h1 class="product_title">${h1}</h1><div class="woocommerce-product-details__short-description"><p>${desc}</p></div>
  <section class="related"><h2>Productos relacionados</h2><a class="woocommerce-loop-product__link" href="https://comedypass.online/tienda/otro/"><h2>OTRO 18 DE DICIEMBRE 20:00 HRS.</h2></a></section><button>Comprar</button></body></html>`;
const listing = (items = [[url, title]]) => `<h1 class="elementor-heading-title">Santiago</h1><ul class="products">${items.map(([h, t]) => `<li class="product"><a href="${h}" class="woocommerce-LoopProduct-link woocommerce-loop-product__link"><h2>${t}</h2></a></li>`).join('')}</ul>`;
const obs = (over = {}) => ({ source: 'Comedy Pass', source_url: url, normalized_date: '2026-12-17', normalized_time: '19:30', date_status: 'inferred', source_record_id: null, evidence: { fields: { title: { value: title }, venue: { value: 'Palermo Teatro Bar' } } }, ...over });
const run = (o = obs(), p = product(), l = listing(), at = now) => verifyComedyPassListedPerformance(o, p, l, at);

test('Comedy Pass: función anunciada en la cartelera, año por próxima ocurrencia y sin año explícito', () => {
  const r = run();
  assert.equal(r.result, 'verified');
  assert.deepEqual({ ...r.attributes, evidence_excerpt: undefined }, { title, event_date: '2026-12-17', event_time: '19:30', venue: 'Palermo Teatro Bar', category: 'comedia', commune: 'Providencia', region: 'rm', source_record_id: '1145377', evidence_excerpt: undefined });
  assert.match(r.attributes.evidence_excerpt, /^active_upcoming_calendar: .*sin año; año por próxima ocurrencia/);
  assert.equal(r.yearEvidence, undefined); // nunca atestigua un año explícito
  assert.equal(r.ticketUrl, url.replace(/\/$/, ''));
  // Sin precio, sin disponibilidad, sin día de la semana, a más de 180 días y sin segunda ticketera.
  const far = run(obs({ normalized_date: '2027-07-30', normalized_time: '20:00', evidence: { fields: { title: { value: 'QA CÓMICA 30 DE JULIO 20:00 HRS. PALERMO TEATRO BAR' }, venue: { value: 'Palermo Teatro Bar' } } } }),
    product({ h1: 'QA CÓMICA 30 DE JULIO 20:00 HRS. PALERMO TEATRO BAR', desc: 'Comedia en Palermo teatro bar ubicado en Jose Manuel Infante 1414, Providencia.', published: '2026-11-20T12:00:00Z' }),
    listing([[url, 'QA CÓMICA 30 DE JULIO 20:00 HRS. PALERMO TEATRO BAR']]));
  assert.equal(far.result, 'verified');
  assert.equal(far.attributes.event_date, '2027-07-30');
});

test('Comedy Pass: cartelera, botón genérico, relacionados y tienda no bastan', () => {
  assert.deepEqual(run(obs(), product(), listing([])).conflicts, ['active_listing_unavailable']);
  assert.deepEqual(run(obs(), product(), listing([['https://comedypass.online/tienda/otro/', 'OTRO']])).conflicts, ['not_in_active_city_listing']);
  assert.deepEqual(run(obs(), product(), listing([[url, 'OTRO TÍTULO']])).conflicts, ['not_in_active_city_listing']);
  assert.deepEqual(run(obs(), product(), listing([[url, title], [url, title]])).conflicts, ['not_in_active_city_listing']);
  assert.deepEqual(run(obs(), product(), listing().replace('Santiago', 'Tienda')).conflicts, ['active_listing_unavailable']);
});

test('Comedy Pass: página histórica, año distinto y contradicciones de la descripción', () => {
  assert.deepEqual(run(obs(), product({ published: '2025-06-30T00:00:00Z' })).conflicts, ['historical_product_page']);
  assert.deepEqual(run(obs(), product({ published: '2027-01-01T00:00:00Z' })).conflicts, ['product_publication_date_invalid']);
  assert.equal(run(obs(), product({ published: null })).result, 'verified');
  const wrongYear = run(obs({ normalized_date: '2027-12-17' }));
  assert.equal(wrongYear.result, 'mismatch'); assert.deepEqual(wrongYear.conflicts, ['date_conflict']);
  assert.deepEqual(run(obs(), product({ desc: 'Comedia. La cita es el 18 de diciembre a las 19:30 hrs.' })).conflicts, ['description_date_conflict']);
  assert.deepEqual(run(obs(), product({ desc: 'Comedia. La cita es el 17 de diciembre a las 21:00 hrs.' })).conflicts, ['description_time_conflict']);
  assert.deepEqual(run(obs(), product({ desc: 'Comedia. La cita es el 17 de diciembre de 2025 a las 19:30 hrs. Providencia.' })).conflicts, ['description_year_conflict']);
});

test('Comedy Pass: categoría, recinto y geografía', () => {
  assert.deepEqual(run(obs(), product({ desc: 'La cita es el 17 de diciembre a las 19:30 hrs.' })).conflicts, ['category_unconfirmed']);
  const otherVenue = obs({ evidence: { fields: { title: { value: title }, venue: { value: 'Club San Miguel' } } } });
  assert.deepEqual(run(otherVenue).conflicts, ['venue_conflict']);
  assert.deepEqual(run(obs(), product({ desc: 'Comedia en Palermo ubicado en Calle 1, Ñuñoa.' })).conflicts, ['geography_conflict']);
  const t = 'QA 20 DE DICIEMBRE 20:00 HRS. BAR NUEVO - SANTIAGO';
  const o = obs({ normalized_date: '2026-12-20', normalized_time: '20:00', evidence: { fields: { title: { value: t }, venue: { value: 'Bar Nuevo' } } } });
  // Santiago solo es la ciudad: sin comuna explícita queda sin confirmar.
  assert.deepEqual(run(o, product({ h1: t, desc: 'Stand up en Bar Nuevo ubicado en Calle 1, Santiago.' }), listing([[url, t]])).conflicts, ['geography_unconfirmed']);
  const ok = run(o, product({ h1: t, desc: 'Stand up en Bar Nuevo ubicado en Rancagua 395, Providencia.' }), listing([[url, t]]));
  assert.equal(ok.result, 'verified'); assert.equal(ok.attributes.commune, 'Providencia');
  assert.deepEqual(run(o, product({ h1: t, desc: 'Stand up ubicado en Rancagua 395, Providencia, Ñuñoa.' }), listing([[url, t]])).conflicts, ['geography_conflict']);
});

test('Observación: la cartelera de Santiago solo genera evidencia de función anunciada para Comedy Pass con año inferido', () => {
  const event = { source: 'Comedy Pass', sourceUrl: url, url, name: title, date: '2026-12-17', time: '19:30', dateStatus: 'inferred', venue: 'Palermo Teatro Bar',
    sourceEvidence: { originalDate: { day: 17, month: 12 }, originalTime: '19:30', activeCityListing: COMEDYPASS_CITY_LISTING } };
  const active = structuredEvidence(event, 'run', '2026-12-07T23:00:00Z').evidence.fields.active_upcoming_listing;
  assert.deepEqual({ value: active.value, status: active.status, method: active.method }, { value: 'specific_upcoming_performance', status: 'confirmed', method: 'official_active_calendar' });
  assert.ok(active.evidence.length >= 8 && active.provenance);
  assert.equal(structuredEvidence({ ...event, sourceEvidence: { ...event.sourceEvidence, activeCityListing: null } }, 'run', 'x').evidence.fields.active_upcoming_listing, undefined);
  assert.equal(structuredEvidence({ ...event, sourceEvidence: { ...event.sourceEvidence, activeCityListing: 'https://comedypass.online/tienda/' } }, 'run', 'x').evidence.fields.active_upcoming_listing, undefined);
  assert.equal(structuredEvidence({ ...event, dateStatus: 'confirmed' }, 'run', 'x').evidence.fields.active_upcoming_listing, undefined);
});
