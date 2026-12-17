import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyComedyPassListedPerformance, verifySourceObservation, loadComedyPassApi, COMEDYPASS_CITY_LISTING } from '../lib/independent-source-verifier.mjs';
import { allowedSourceUrl } from '../lib/independent-source-fetch.mjs';
import { comedyPassApiUrl, parseComedyPassApi, evaluateComedyPassApi } from '../lib/comedypass-store-api.mjs';

const slug = 'qa-comica-17-de-diciembre-1930-hrs-palermo-teatro-bar';
const url = `https://comedypass.online/tienda/${slug}/`;
const title = 'QA CÓMICA 17 DE DICIEMBRE 19:30 HRS. PALERMO TEATRO BAR';
const now = new Date('2026-12-07T23:00:00Z');
const ID = '1145377';
const product = ({ h1 = title, desc = 'Una divertida jornada de comedia. La cita es el 17 de diciembre a las 19:30 hrs. en Palermo teatro bar ubicado en Jose Manuel Infante #1414 , Providencia,Santiago.', published = '2026-06-30T23:30:51+00:00' } = {}) =>
  `<html><head><link rel="canonical" href="${url}"><script type="application/ld+json">${JSON.stringify({ '@graph': [{ '@type': 'WebPage', '@id': url, url, ...(published ? { datePublished: published } : {}) }] })}</script></head>
  <body class="single-product postid-${ID}"><h1 class="product_title">${h1}</h1><div class="woocommerce-product-details__short-description"><p>${desc}</p></div><form class="cart"><button type="submit" name="add-to-cart" value="${ID}">Comprar</button></form></body></html>`;
const listing = (items = [[url, title]]) => `<h1>Santiago</h1><ul class="products">${items.map(([h, t]) => `<li><a href="${h}" class="woocommerce-LoopProduct-link woocommerce-loop-product__link"><h2>${t}</h2></a></li>`).join('')}</ul>`;
const obs = (over = {}) => ({ source: 'Comedy Pass', source_url: url, normalized_date: '2026-12-17', normalized_time: '19:30', date_status: 'inferred', source_record_id: ID, evidence: { fields: { title: { value: title }, venue: { value: 'Palermo Teatro Bar' } } }, ...over });
const item = (over = {}) => ({ id: Number(ID), slug, permalink: url, name: title, type: 'simple', is_in_stock: true, is_purchasable: true, is_on_backorder: false, is_password_protected: false, grouped_products: [], categories: [{ slug: 'santiago' }], ...over });
const api = (...products) => ({ products });
const run = ({ o = obs(), p = product(), l = null, a = api(item()) } = {}) => verifyComedyPassListedPerformance(o, p, l, now, a);
const grouped = (children, over = {}) => api(item({ type: 'grouped', is_purchasable: false, grouped_products: children.map(c => c.id), ...over }), ...children);
const child = (id, over = {}) => ({ id, slug: `entrada-${id}`, permalink: `https://comedypass.online/tienda/entrada-${id}/`, name: 'GENERAL', type: 'simple', is_in_stock: true, is_purchasable: true, is_on_backorder: false, grouped_products: [], categories: [], ...over });

// ---- positivas ----
test('API: una función fuera de la página 1 de la cartelera se verifica por la API del mismo proveedor', () => {
  const r = run();
  assert.equal(r.result, 'verified');
  assert.equal(r.vigencyMethod, 'store_api');
  assert.equal(r.independence, 'same_provider');
  assert.match(r.attributes.evidence_excerpt, /^active_upcoming_store_api: .*same_provider.*sin año; año por próxima ocurrencia/);
  assert.equal(r.yearEvidence, undefined);
  assert.equal(r.attributes.source_record_id, ID);
  // La API nunca aporta precio, disponibilidad ni año.
  assert.deepEqual(Object.keys(r.attributes).filter(k => /avail|stock|price|year/i.test(k)), []);
});
test('API: producto agrupado con una opción de entrada abierta de la misma función', () => {
  const r = run({ a: grouped([child(11), child(12, { is_in_stock: false })]) });
  assert.equal(r.result, 'verified');
  const ev = evaluateComedyPassApi(obs(), product(), grouped([child(11), child(12, { is_in_stock: false })]));
  assert.deepEqual({ s: ev.status, v: ev.variants, o: ev.openVariants }, { s: 'open', v: 2, o: 1 });
});
test('Regresión: sin API la cartelera sigue decidiendo igual que antes', () => {
  assert.equal(verifyComedyPassListedPerformance(obs(), product(), listing(), now).result, 'verified');
  assert.deepEqual(verifyComedyPassListedPerformance(obs(), product(), listing([]), now).conflicts, ['active_listing_unavailable']);
  assert.deepEqual(verifyComedyPassListedPerformance(obs(), product(), listing([['https://comedypass.online/tienda/otro/', 'OTRO']]), now).conflicts, ['not_in_active_city_listing']);
});
test('listing OR api: la cartelera resuelve un fallo técnico de la API, nunca una contradicción', () => {
  const l = listing();
  assert.equal(run({ l, a: { error: 'store_api_unavailable' } }).vigencyMethod, 'city_listing');
  assert.equal(run({ l, a: api() }).result, 'verified'); // producto no devuelto: hueco técnico
  assert.deepEqual(run({ a: { error: 'store_api_unavailable' } }).conflicts, ['active_listing_unavailable', 'store_api_unavailable']);
  assert.deepEqual(run({ l: listing([]), a: api() }).conflicts, ['active_listing_unavailable', 'product_not_found_in_store_api']);
  assert.deepEqual(run({ l: listing([['https://comedypass.online/tienda/otro/', 'OTRO']]), a: api() }).conflicts, ['not_in_active_city_listing', 'product_not_found_in_store_api']);
});

// ---- negativas: identidad y contenido ----
test('API: ID de origen y slug deben coincidir de forma inequívoca; una contradicción prevalece sobre la cartelera', () => {
  const l = listing();
  assert.deepEqual(run({ l, a: api(item({ slug: 'otro-slug' })) }).conflicts, ['source_identity_conflict']);
  assert.equal(run({ l, a: api(item({ slug: 'otro-slug' })) }).result, 'mismatch');
  assert.deepEqual(run({ l, a: api(item({ permalink: 'https://comedypass.online/tienda/otro/' })) }).conflicts, ['source_identity_conflict']);
  assert.deepEqual(run({ l, a: api(item(), item()) }).conflicts, ['source_identity_conflict']);
  assert.deepEqual(run({ l, a: api(item({ name: 'OTRO TÍTULO 17 DE DICIEMBRE 19:30 HRS.' })) }).conflicts, ['store_api_title_conflict']);
  // Otro ID en la API: el producto de la observación no aparece.
  assert.deepEqual(run({ a: api(item({ id: 999 })) }).conflicts.slice(1), ['product_not_found_in_store_api']);
});
test('API: sin ID de origen no hay identidad (nunca solo por slug)', () => {
  const o = obs({ source_record_id: null });
  assert.deepEqual(evaluateComedyPassApi(o, product(), api(item())).conflicts, ['source_identifier_not_confirmed']);
  assert.equal(run({ o }).result, 'unavailable');
  assert.deepEqual(evaluateComedyPassApi(obs({ source_record_id: '12ab' }), product(), api(item())).conflicts, ['source_identifier_not_confirmed']);
});
test('API: agotado, reserva o no público no confirman la vigencia aunque esté en la cartelera', () => {
  const l = listing();
  for (const over of [{ is_in_stock: false }, { is_purchasable: false }, { is_on_backorder: true }]) {
    const r = run({ l, a: api(item(over)) });
    assert.deepEqual([r.result, r.conflicts], ['unavailable', ['product_not_on_sale']]);
  }
  assert.deepEqual(run({ l: listing(), a: api(item({ type: 'variable' })) }).conflicts, ['unsupported_product_type']);
});
test('Producto protegido por contraseña: bloqueo explícito, no es hueco técnico, no es sold_out y la cartelera no lo rescata', async () => {
  const l = listing();
  // simple, con y sin cartelera
  for (const listingHtml of [l, null]) {
    const r = run({ l: listingHtml, a: api(item({ is_password_protected: true })) });
    assert.deepEqual([r.result, r.conflicts], ['unavailable', ['product_not_public']]);
  }
  assert.equal(evaluateComedyPassApi(obs(), product(), api(item({ is_password_protected: true }))).status, 'ambiguous');
  // protegido Y agotado: sigue siendo bloqueo por no público (el stock no lo reinterpreta)
  assert.deepEqual(run({ l, a: api(item({ is_password_protected: true, is_in_stock: false })) }).conflicts, ['product_not_public']);
  // opción de un agrupado protegida
  const r = run({ l, a: grouped([child(11, { is_password_protected: true }), child(12)]) });
  assert.deepEqual([r.result, r.conflicts], ['unavailable', ['product_not_public']]);
  // nunca se interpreta como agotado
  for (const a of [api(item({ is_password_protected: true })), grouped([child(11, { is_password_protected: true })])]) assert.ok(!run({ l, a }).conflicts.includes('product_not_on_sale'));
  // flujo completo: API primero, cartelera NO consultada (no hay ruta de rescate)
  const parent = item({ is_password_protected: true });
  const seen = [];
  const f = fake(t => t === url ? { type: 'text/html', body: product() } : t === COMEDYPASS_CITY_LISTING ? { type: 'text/html', body: listing() } : { body: JSON.stringify([parent]) }, seen);
  const out = await verifySourceObservation(obs(), { fetchOfficial: f, now });
  assert.deepEqual([out.result, out.conflicts], ['unavailable', ['product_not_public']]);
  assert.ok(!seen.some(s => s.target === COMEDYPASS_CITY_LISTING));
  assert.notEqual(out.result, 'verified');
});
test('Producto repetido en la respuesta de la API: bloqueo explícito distinto del fallo técnico; la cartelera no lo rescata', async () => {
  const dup = [item(), item()];
  assert.throws(() => parseComedyPassApi(JSON.stringify(dup), [ID]), e => e.blocking === true);
  // un ID no pedido o un JSON roto siguen siendo fallos técnicos recuperables (sin blocking)
  for (const body of [JSON.stringify([item({ id: 5 })]), 'no json', '{}']) assert.throws(() => parseComedyPassApi(body, [ID]), e => e.blocking !== true);
  assert.equal(evaluateComedyPassApi(obs(), product(), { error: 'store_api_duplicate_product', blocking: true }).status, 'ambiguous');
  assert.equal(evaluateComedyPassApi(obs(), product(), { error: 'store_api_unavailable' }).status, 'unavailable');
  const route = (parentBody, childrenBody) => t => t === url ? { type: 'text/html', body: product() } : t === COMEDYPASS_CITY_LISTING ? { type: 'text/html', body: listing() } : t.includes(`include=${ID}&`) ? { body: parentBody } : { body: childrenBody };
  const grp = item({ type: 'grouped', is_purchasable: false, grouped_products: [11, 12] });
  const cases = [
    ['padre repetido', JSON.stringify([item(), item()]), '[]', 1],
    ['opción repetida (respuesta de opciones)', JSON.stringify([grp]), JSON.stringify([child(11), child(11)]), 2],
    ['opción repetida y otra distinta', JSON.stringify([grp]), JSON.stringify([child(11), child(12), child(12)]), 2],
  ];
  for (const [name, p, c, calls] of cases) {
    const seen = [];
    const loaded = await loadComedyPassApi(obs(), { fetchOfficial: fake(route(p, c), seen) });
    assert.deepEqual(loaded, { error: 'store_api_duplicate_product', blocking: true }, name);
    assert.equal(seen.length, calls, name);
    const seen2 = [];
    const out = await verifySourceObservation(obs(), { fetchOfficial: fake(route(p, c), seen2), now });
    assert.deepEqual([out.result, out.conflicts], ['unavailable', ['store_api_duplicate_product']], name);
    assert.ok(!seen2.some(s => s.target === COMEDYPASS_CITY_LISTING), name + ': sin ruta de rescate por cartelera');
    assert.ok(seen2.length <= 3);
  }
  // Un fallo técnico equivalente sí lo resuelve la cartelera (se conserva el comportamiento)
  const out = await verifySourceObservation(obs(), { fetchOfficial: fake(t => t === url ? { type: 'text/html', body: product() } : t === COMEDYPASS_CITY_LISTING ? { type: 'text/html', body: listing() } : new Error('HTTP 503'), []), now });
  assert.equal(out.result, 'verified');
});
test('API agrupada: la función (fecha y hora) la fija el padre; opciones ambiguas o de otra función no se aceptan ni con la cartelera', () => {
  const l = listing();
  const amb = (a, code) => { const r = run({ l, a }); assert.deepEqual([r.result, r.conflicts], ['unavailable', [code]], code); };
  amb(api(item({ type: 'grouped', is_purchasable: false, grouped_products: [11, 12] }), child(11)), 'variants_incomplete'); // falta una opción
  amb(api(item({ type: 'grouped', grouped_products: [] })), 'variants_incomplete');
  amb(api(item({ type: 'grouped', grouped_products: [11, 11] }), child(11)), 'variants_incomplete'); // repetida
  amb(api(item({ type: 'grouped', grouped_products: Array.from({ length: 11 }, (_, i) => 100 + i) }), ...Array.from({ length: 11 }, (_, i) => child(100 + i))), 'variants_incomplete');
  amb(api(item({ type: 'grouped', grouped_products: [Number(ID)] })), 'variants_incomplete'); // el propio producto
  amb(api(item({ type: 'grouped', grouped_products: [11] }), child(11, { type: 'grouped' })), 'variants_incomplete');
  amb(api(item({ type: 'grouped', grouped_products: [11] }), child(11), child(11)), 'variants_incomplete'); // opción duplicada en la respuesta
  amb(api(item({ type: 'variable' })), 'unsupported_product_type');
  assert.deepEqual(run({ a: grouped([child(11, { is_in_stock: false }), child(12, { is_purchasable: false })]) }).conflicts, ['product_not_on_sale']);
  for (const name of ['ENTRADA 18 DE DICIEMBRE', 'ENTRADA 17 DE DICIEMBRE 21:00 HRS', 'VIP 20:15']) {
    const r = run({ l, a: grouped([child(11, { name })]) });
    assert.deepEqual([r.result, r.conflicts], ['mismatch', ['variant_function_conflict']], name);
  }
  // Nombres de tipo de entrada con precios no se leen como hora; la misma fecha y hora no contradicen.
  assert.equal(run({ a: grouped([child(11, { name: 'ENTRADAS 2 x $8.000' }), child(12, { name: 'GENERAL 17 DE DICIEMBRE 19:30' })]) }).result, 'verified');
  // El padre debe fijar un único día/mes y hora: con otro título la identidad se rechaza antes de mirar opciones.
  assert.deepEqual(evaluateComedyPassApi(obs(), product({ h1: 'QA CÓMICA PALERMO TEATRO BAR' }), grouped([child(11)])).conflicts, ['store_api_title_conflict']);
});
test('Categorías y stock no confirman ubicación, fecha ni año', () => {
  const t = 'QA 20 DE DICIEMBRE 20:00 HRS. BAR NUEVO - SANTIAGO';
  const o = obs({ normalized_date: '2026-12-20', normalized_time: '20:00', evidence: { fields: { title: { value: t }, venue: { value: 'Bar Nuevo' } } } });
  const p = product({ h1: t, desc: 'Stand up en Bar Nuevo ubicado en Calle 1, Santiago.' });
  const a = api(item({ name: t, categories: [{ slug: 'santiago' }, { slug: 'comedy-restobar' }] }));
  assert.deepEqual(verifyComedyPassListedPerformance(o, p, null, now, a).conflicts, ['geography_unconfirmed']);
  assert.deepEqual(run({ o: obs({ normalized_date: '2027-12-17' }) }).conflicts, ['date_conflict']);
  assert.equal(evaluateComedyPassApi(obs(), product(), api(item({ categories: [] }))).status, 'open'); // la categoría no es requisito ni prueba
});
test('Regresión: guardia histórica, descripción y canonical se conservan con la API', () => {
  assert.deepEqual(run({ p: product({ published: '2025-06-30T00:00:00Z' }) }).conflicts, ['historical_product_page']);
  assert.deepEqual(run({ p: product({ desc: 'Comedia. La cita es el 18 de diciembre a las 19:30 hrs.' }) }).conflicts, ['description_date_conflict']);
  assert.equal(run({ o: obs({ source_url: url + 'otra' }) }).result, 'unavailable'); // canonical distinto de la observación
  // El ID del HTML (postid + botón de compra) debe coincidir con el de la observación (D5).
  const d5 = run({ o: obs({ source_record_id: '1' }), a: api(item({ id: 1 })) });
  assert.equal(d5.result, 'unavailable'); assert.equal(d5.conflicts[0], 'source_identifier_not_confirmed');
});

// ---- seguridad: endpoints, parámetros, tamaño, redirecciones, respuestas ----
test('Lista cerrada: solo la ruta exacta de la API con IDs numéricos', () => {
  const ok = allowedSourceUrl('Comedy Pass', 'https://comedypass.online/wp-json/wc/store/v1/products?include=1,2,3&per_page=3');
  assert.equal(ok.pathname, '/wp-json/wc/store/v1/products');
  assert.equal(allowedSourceUrl('Comedy Pass', COMEDYPASS_CITY_LISTING).pathname, '/santiago/');
  const bad = [
    'http://comedypass.online/wp-json/wc/store/v1/products?include=1&per_page=1',
    'https://www.comedypass.online.evil.com/wp-json/wc/store/v1/products?include=1&per_page=1',
    'https://user@comedypass.online/wp-json/wc/store/v1/products?include=1&per_page=1',
    'https://comedypass.online:8443/wp-json/wc/store/v1/products?include=1&per_page=1',
    'https://comedypass.online/wp-json/wc/store/v1/products?include=1&per_page=1#x',
    'https://comedypass.online/wp-json/wc/store/v1/products',
    'https://comedypass.online/wp-json/wc/store/v1/products?per_page=100',
    'https://comedypass.online/wp-json/wc/store/v1/products?include=1&per_page=1&orderby=id',
    'https://comedypass.online/wp-json/wc/store/v1/products?include=a&per_page=1',
    'https://comedypass.online/wp-json/wc/store/v1/products?include=1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21&per_page=20',
    'https://comedypass.online/wp-json/wc/store/v1/products?include=1&per_page=21',
    'https://comedypass.online/wp-json/wc/store/v1/products/123',
    'https://comedypass.online/wp-json/wc/store/v1/products/?include=1&per_page=1',
    'https://comedypass.online/WP-JSON/wc/store/v1/products/123',
    'https://comedypass.online/wp-json/wp/v2/users?include=1&per_page=1',
    'https://comedypass.online/wp-json/wc/store/v1/cart',
    'https://comedypass.online/wp-admin/admin-ajax.php',
    'https://comedypass.online/tienda/x/?include=1&per_page=1',
  ];
  for (const u of bad) assert.throws(() => allowedSourceUrl('Comedy Pass', u), /Destino|URL/, u);
  // La API de Comedy Pass no está permitida para otra fuente.
  for (const s of ['Ticketplus', 'PuntoTicket', 'Club San Miguel', 'Ticketealo', 'Palermo Teatro Bar']) assert.throws(() => allowedSourceUrl(s, ok.href), /Destino/);
});
test('Constructor y analizador de la API rechazan entradas fuera de contrato', () => {
  assert.equal(comedyPassApiUrl([1, 2]), 'https://comedypass.online/wp-json/wc/store/v1/products?include=1,2&per_page=2');
  for (const ids of [[], ['0'], ['01'], ['1', '1'], ['x'], Array.from({ length: 21 }, (_, i) => String(i + 1)), 'x', null]) assert.throws(() => comedyPassApiUrl(ids));
  const good = JSON.stringify([item()]);
  assert.equal(parseComedyPassApi(good, [ID]).length, 1);
  assert.deepEqual(parseComedyPassApi('[]', [ID]), []); // ID inexistente: ausente
  for (const body of ['no json', '{}', JSON.stringify([item(), item({ id: 5 })]), JSON.stringify([item({ id: 5 })]), JSON.stringify([item(), item()]), JSON.stringify([{ id: Number(ID) }]), JSON.stringify([item({ slug: 1 })])]) assert.throws(() => parseComedyPassApi(body, [ID]), /API|Producto/);
});
const fake = (routes, seen) => async (_source, target, opts) => {
  seen.push({ target, opts });
  const r = routes(target);
  if (r instanceof Error) throw r;
  return { status: 200, type: 'application/json', fetchedUrl: target, ...r };
};
test('Lectura de la API: ≤ 2 peticiones, 512 KB, sin redirecciones, solo JSON, errores como hueco técnico', async () => {
  const seen = [];
  const kids = [child(11), child(12)];
  const parent = item({ type: 'grouped', is_purchasable: false, grouped_products: [11, 12] });
  const routes = t => t.includes('include=1145377&') ? { body: JSON.stringify([parent]) } : t.includes('include=11,12&') ? { body: JSON.stringify(kids) } : new Error('inesperada');
  const r = await loadComedyPassApi(obs(), { fetchOfficial: fake(routes, seen) });
  assert.equal(r.products.length, 3);
  assert.equal(seen.length, 2);
  for (const s of seen) { assert.equal(s.opts.maxBytes, 512000); assert.equal(s.opts.maxRedirects, 0); assert.doesNotThrow(() => allowedSourceUrl('Comedy Pass', s.target)); }
  // Producto simple: una sola petición.
  seen.length = 0;
  assert.equal((await loadComedyPassApi(obs(), { fetchOfficial: fake(() => ({ body: JSON.stringify([item()]) }), seen) })).products.length, 1);
  assert.equal(seen.length, 1);
  // Errores, tipo de contenido, JSON inválido, hijos excesivos: hueco técnico, sin excepción.
  for (const bad of [() => new Error('HTTP 500'), () => ({ body: '[]', type: 'text/html' }), () => ({ body: '<html>' }), () => ({ body: JSON.stringify([item({ id: 7 })]) })]) assert.deepEqual(await loadComedyPassApi(obs(), { fetchOfficial: fake(bad, []) }), { error: 'store_api_unavailable' });
  const many = item({ type: 'grouped', grouped_products: Array.from({ length: 11 }, (_, i) => 100 + i) });
  const seen2 = [];
  assert.equal((await loadComedyPassApi(obs(), { fetchOfficial: fake(() => ({ body: JSON.stringify([many]) }), seen2) })).products.length, 1);
  assert.equal(seen2.length, 1); // no pide hijos en exceso
  assert.deepEqual(await loadComedyPassApi(obs({ source_record_id: null }), { fetchOfficial: fake(() => new Error('no debe llamarse'), []) }), { error: 'source_identifier_not_confirmed' });
});
test('Límites ante errores y reintentos: nunca más de 2 lecturas de API por par, ni redirecciones, ni destinos fuera de lista', async () => {
  const parent = item({ type: 'grouped', is_purchasable: false, grouped_products: [11] });
  const scenarios = [
    [t => t.includes('include=1145377&') ? { body: JSON.stringify([parent]) } : new Error('HTTP 429'), 2],       // falla la 2.ª lectura
    [() => new Error('HTTP 503'), 1],                                                                          // falla la 1.ª: sin reintento
    [() => new Error('Redirección no permitida'), 1],
    [t => t.includes('include=1145377&') ? { body: JSON.stringify([parent]) } : { body: 'no json' }, 2],
    [t => t.includes('include=1145377&') ? { body: JSON.stringify([parent]) } : { body: JSON.stringify([child(99)]) }, 2], // opción no pedida
  ];
  for (const [route, calls] of scenarios) {
    const seen = [];
    assert.deepEqual(await loadComedyPassApi(obs(), { fetchOfficial: fake(route, seen) }), { error: 'store_api_unavailable' });
    assert.equal(seen.length, calls);
    for (const s of seen) { assert.doesNotThrow(() => allowedSourceUrl('Comedy Pass', s.target)); assert.equal(s.opts.maxRedirects, 0); assert.equal(s.opts.maxBytes, 512000); }
  }
  // Flujo completo ante error de API: ficha + ≤ 2 API + cartelera = ≤ 4 peticiones.
  const seen = [];
  const f = fake(t => t === url ? { type: 'text/html', body: product() } : t === COMEDYPASS_CITY_LISTING ? { type: 'text/html', body: listing() } : t.includes('include=1145377&') ? { body: JSON.stringify([parent]) } : new Error('HTTP 500'), seen);
  const r = await verifySourceObservation(obs(), { fetchOfficial: f, now });
  assert.equal(r.result, 'verified'); assert.equal(r.vigencyMethod, 'city_listing'); assert.ok(seen.length <= 4);
  // Una API que contradice no se rescata con la cartelera ni con una segunda lectura.
  const seen2 = [];
  const g = fake(t => t === url ? { type: 'text/html', body: product() } : t === COMEDYPASS_CITY_LISTING ? { type: 'text/html', body: listing() } : { body: JSON.stringify([item({ slug: 'otro' })]) }, seen2);
  const r2 = await verifySourceObservation(obs(), { fetchOfficial: g, now });
  assert.deepEqual([r2.result, r2.conflicts], ['mismatch', ['source_identity_conflict']]);
  assert.equal(seen2.length, 2); // ficha + 1 lectura de API; la cartelera ni se consulta
});
test('Flujo completo: la API se consulta primero y la cartelera solo si la API no decide', async () => {
  const mk = (apiRoute, listingBody = listing([])) => {
    const seen = [];
    const f = fake(t => t === url ? { type: 'text/html', body: product() } : t === COMEDYPASS_CITY_LISTING ? { type: 'text/html', body: listingBody } : apiRoute(t), seen);
    return { seen, f };
  };
  let m = mk(() => ({ body: JSON.stringify([item()]) }));
  let r = await verifySourceObservation(obs(), { fetchOfficial: m.f, now });
  assert.equal(r.result, 'verified'); assert.equal(r.vigencyMethod, 'store_api');
  assert.deepEqual(m.seen.map(s => new URL(s.target).pathname), [`/tienda/${slug}/`, '/wp-json/wc/store/v1/products']); // sin cartelera
  m = mk(() => new Error('HTTP 503'), listing());
  r = await verifySourceObservation(obs(), { fetchOfficial: m.f, now });
  assert.equal(r.result, 'verified'); assert.equal(r.vigencyMethod, 'city_listing'); assert.equal(m.seen.length, 3);
  m = mk(() => ({ body: JSON.stringify([item({ is_in_stock: false })]) }), listing());
  r = await verifySourceObservation(obs(), { fetchOfficial: m.f, now });
  assert.deepEqual([r.result, r.conflicts], ['unavailable', ['product_not_on_sale']]); assert.equal(m.seen.length, 2);
  m = mk(() => new Error('HTTP 503'), listing([]));
  r = await verifySourceObservation(obs(), { fetchOfficial: m.f, now });
  assert.deepEqual([r.result, r.conflicts], ['unavailable', ['active_listing_unavailable', 'store_api_unavailable']]);
  // Fecha explícitamente distinta: la API abierta no la corrige.
  m = mk(() => ({ body: JSON.stringify([item()]) }));
  r = await verifySourceObservation(obs({ normalized_date: '2027-12-17' }), { fetchOfficial: m.f, now });
  assert.equal(r.result, 'mismatch');
});
