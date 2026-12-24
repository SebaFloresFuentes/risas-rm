import test from 'node:test';
import assert from 'node:assert/strict';
import { jsonLdProductId, wooCommercePrimaryProductId } from '../lib/source-product-id.mjs';

// Fragmentos sintéticos con la estructura observada en fichas públicas (2026-12-06).
const woo = (bodyId, cartId, related = '') => `<html><body class="product-template-default single postid-${bodyId} woocommerce"><form class="cart"><button type="submit" name="add-to-cart" value="${cartId}">Comprar</button></form>${related}</body></html>`;
const related = '<ul class="related"><li><a data-product_id="1215449" class="add_to_cart_button">X</a></li></ul>';
const ld = (nodes) => `<script type="application/ld+json">${JSON.stringify(nodes)}</script>`;
const url = 'https://ticketplus.cl/events/luis-slimming-comadre-lola-quilicura-29-de-diciembre-21-00-hrs';

test('Comedy Pass: producto principal cuando cuerpo y compra coinciden; ignora relacionados', () => {
  assert.equal(wooCommercePrimaryProductId(woo('1204384', '1204384', related)), '1204384');
  assert.equal(wooCommercePrimaryProductId(woo('1204384', '1208887')), null, 'discrepancia');
  assert.equal(wooCommercePrimaryProductId(`<body class="postid-1">${related}</body>`), null, 'sin botón principal no se usa un relacionado');
  assert.equal(wooCommercePrimaryProductId(''), null);
  const variable = `<body class="single postid-77"><form class="variations_form cart"><table class="variations"><select name="attribute_fecha"><option>12-12</option><option>19-12</option></select></table><input type="hidden" name="variation_id" value="0"><button name="add-to-cart" value="77">Comprar</button></form></body>`;
  assert.equal(wooCommercePrimaryProductId(variable), null, 'producto variable: el ID puede agrupar varias funciones');
});

test('Ticketplus: productID del Product de la propia ficha y una sola función', () => {
  const html = ld({ '@type': 'MusicEvent', url }) + ld({ '@type': 'Product', productID: '152fabc7-b85c-4bc1-8a9d-deda55f13b8b', url });
  assert.equal(jsonLdProductId(html, url), '152fabc7-b85c-4bc1-8a9d-deda55f13b8b');
  assert.equal(jsonLdProductId(html, url, { eventCount: 2 }), null, 'varias funciones en la ficha');
  assert.equal(jsonLdProductId(ld({ '@type': 'Product', productID: 'abc123', url: 'https://ticketplus.cl/events/otra' }), url), null, 'otra URL');
  assert.equal(jsonLdProductId(ld([{ '@type': 'Product', productID: 'aaa111', url }, { '@type': 'Product', productID: 'bbb222', url }]), url), null, 'ambiguo');
  assert.equal(jsonLdProductId('<div data-event-id="245836"></div>', url), null, 'listas de otros eventos no son ID');
});
