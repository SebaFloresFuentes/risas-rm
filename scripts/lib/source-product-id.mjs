// D5 (etapa D): identificadores de ficha que publican las fuentes en el HTML ya
// descargado. Se registran como evidencia (`sourceProductId`); todavía no
// cambian la identidad de ingesta: las candidatas existentes usan la clave por
// URL y cambiarla exige un plan de transición aparte (véase STATUS.md).
// Nunca se usan productos relacionados, listas de otros eventos ni etiquetas
// fijas del proveedor.
import { load } from 'cheerio';
import { normalizeEventUrl } from './event-normalization.mjs';

/**
 * WooCommerce (Comedy Pass): ID del producto principal solo si la clase
 * `postid-N` del cuerpo y el botón principal de compra coinciden. Un producto
 * variable (selector de variantes) puede agrupar varias funciones bajo el mismo
 * ID: entonces no identifica una función y se devuelve null.
 */
export function wooCommercePrimaryProductId(html) {
  const $ = load(String(html ?? ''));
  if ($('form.variations_form, form.cart [name="variation_id"], form.cart table.variations').length) return null;
  const bodyIds = [...new Set((($('body').attr('class') ?? '').match(/\bpostid-(\d{1,12})\b/g) ?? []).map(x => x.slice(7)))];
  const cartIds = [...new Set($('form.cart [name="add-to-cart"], form.cart button[name="add-to-cart"]').map((_, el) => $(el).attr('value')).get().filter(v => /^\d{1,12}$/.test(v ?? '')))];
  if (bodyIds.length !== 1 || cartIds.length !== 1 || bodyIds[0] !== cartIds[0]) return null;
  return bodyIds[0];
}

/**
 * Ticketplus: `productID` del único Product JSON-LD cuya URL es la de la
 * ficha, y solo si la página describe una única función.
 */
export function jsonLdProductId(html, pageUrl, { eventCount = 1 } = {}) {
  if (eventCount !== 1) return null;
  const $ = load(String(html ?? ''));
  const page = normalizeEventUrl(pageUrl);
  const ids = new Set();
  $('script[type="application/ld+json"]').each((_, el) => {
    let json;
    try { json = JSON.parse($(el).html() ?? ''); } catch { return; }
    for (const node of [].concat(json?.['@graph'] ?? json)) {
      const types = [].concat(node?.['@type'] ?? []);
      const id = typeof node?.productID === 'string' ? node.productID.trim() : '';
      if (types.includes('Product') && /^[A-Za-z0-9-]{6,64}$/.test(id) && page && normalizeEventUrl(node.url) === page) ids.add(id);
    }
  });
  return ids.size === 1 ? [...ids][0] : null;
}
