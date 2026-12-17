import * as cheerio from 'cheerio';
import { normalizeEventUrl, normalizeText } from './event-normalization.mjs';
import { COMEDYPASS_STORE_API_PATH } from './independent-source-fetch.mjs';

// Comedy Pass publishes its WooCommerce Store API on the same origin as the
// product pages. It is the SAME PROVIDER: it can establish that a specific
// product exists and is on sale, but it is never a second, independent source,
// never proves a location (categories are not geography) and never confirms
// availability of a dated performance (stock is evidence only).
export const COMEDYPASS_API_ORIGIN = 'https://comedypass.online';
export const COMEDYPASS_API_MAX_BYTES = 512_000;
export const COMEDYPASS_API_MAX_IDS = 20;
export const COMEDYPASS_API_MAX_REQUESTS = 2; // parent product, then its ticket options
const spanishMonths = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const ID = /^[1-9]\d{0,11}$/;

export function comedyPassApiUrl(ids) {
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > COMEDYPASS_API_MAX_IDS) throw new Error('Lista de productos inválida');
  const clean = ids.map(String);
  if (clean.some(id => !ID.test(id)) || new Set(clean).size !== clean.length) throw new Error('Identificador de producto inválido');
  return `${COMEDYPASS_API_ORIGIN}${COMEDYPASS_STORE_API_PATH}?include=${clean.join(',')}&per_page=${clean.length}`;
}

// The response must be a JSON array whose members are exactly requested IDs
// (a missing ID is simply absent; an unrequested ID is a protocol violation).
export function parseComedyPassApi(body, requestedIds) {
  let data;
  try { data = JSON.parse(body); } catch { throw new Error('Respuesta de la API no es JSON'); }
  if (!Array.isArray(data)) throw new Error('Respuesta de la API inválida');
  const wanted = new Set(requestedIds.map(String)), seen = new Set();
  // A repeated requested product is an explicit ambiguity (which copy is true?),
  // not a transient failure: it must block positive verification (blocking=true).
  const counts = new Map();
  for (const p of data) { const id = String(p?.id ?? ''); if (wanted.has(id)) counts.set(id, (counts.get(id) ?? 0) + 1); }
  if ([...counts.values()].some(n => n > 1)) throw Object.assign(new Error('Producto repetido en la respuesta de la API'), { blocking: true });
  if (data.length > requestedIds.length) throw new Error('Respuesta de la API inválida');
  for (const p of data) {
    const id = String(p?.id ?? '');
    if (!p || typeof p !== 'object' || !ID.test(id) || !wanted.has(id) || typeof p.slug !== 'string' || typeof p.permalink !== 'string' || typeof p.name !== 'string' || typeof p.type !== 'string') throw new Error('Producto de la API inválido');
    seen.add(id);
  }
  return data;
}

const text = value => cheerio.load(`<i>${String(value ?? '')}</i>`).root().text().replace(/\s+/g, ' ').trim();
const timesOf = value => [...text(value).toLowerCase().matchAll(/\b([01]?\d|2[0-3])[:.]([0-5]\d)\b/g)].map(m => `${m[1].padStart(2, '0')}:${m[2]}`);
const monthDay = value => [...text(value).toLowerCase().matchAll(/\b(\d{1,2})\s+(?:de\s+)?(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\b/g)].map(m => `${Number(m[1])}/${spanishMonths.indexOf(m[2]) + 1}`);

// status: open | closed (explicitly not on sale) | contradiction (identity or
// content conflict: the performance must not verify) | ambiguous (the product
// does not identify ONE dated performance or its ticket options are unclear:
// never overridable by the city listing) | unavailable (technical gap: no
// evidence either way).
export function evaluateComedyPassApi(observation, productHtml, api) {
  const out = (status, conflicts = [], extra = {}) => ({ status, conflicts, method: 'store_api', independence: 'same_provider', ...extra });
  // blocking = explicit ambiguity in the response (repeated product): never a
  // recoverable technical gap, so the city listing cannot rescue it.
  if (api?.blocking === true) return out('ambiguous', [api.error ?? 'store_api_ambiguous_response']);
  if (!api || api.error) return out('unavailable', [api?.error ?? 'store_api_unavailable']);
  const id = String(observation.source_record_id ?? '');
  if (!ID.test(id)) return out('unavailable', ['source_identifier_not_confirmed']);
  const $ = cheerio.load(productHtml);
  const title = $('h1.product_title').first().text().trim() || $('h1').first().text().trim();
  const canonical = normalizeEventUrl($('link[rel="canonical"]').first().attr('href'));
  const products = Array.isArray(api.products) ? api.products : [];
  const matches = products.filter(p => String(p.id) === id);
  if (matches.length === 0) return out('unavailable', ['product_not_found_in_store_api']);
  if (matches.length > 1) return out('contradiction', ['source_identity_conflict']);
  const product = matches[0];
  const slug = canonical ? canonical.replace(/\/+$/, '').split('/').pop() : null;
  if (!canonical || !slug || product.slug !== slug || normalizeEventUrl(product.permalink) !== canonical) return out('contradiction', ['source_identity_conflict']);
  if (!title || normalizeText(text(product.name)) !== normalizeText(title)) return out('contradiction', ['store_api_title_conflict']);
  // Password-protected = explicitly not public: a blocking state (not a technical
  // gap, and NOT evidence of sold_out).
  if (product.is_password_protected === true) return out('ambiguous', ['product_not_public']);
  const open = p => p.type === 'simple' && p.is_in_stock === true && p.is_purchasable === true && p.is_on_backorder !== true;
  if (product.type === 'simple') return open(product) ? out('open', [], { productId: id, variants: 0 }) : out('closed', ['product_not_on_sale']);
  if (product.type !== 'grouped') return out('ambiguous', ['unsupported_product_type']);
  // Grouped product = one dated performance whose children are its ticket
  // options. Only children linked from THIS product count, all must be present
  // and none may state another day/month.
  const childIds = Array.isArray(product.grouped_products) ? product.grouped_products.map(String) : [];
  if (!childIds.length || childIds.length > 10 || new Set(childIds).size !== childIds.length || childIds.some(x => !ID.test(x) || x === id)) return out('ambiguous', ['variants_incomplete']);
  const children = childIds.map(cid => products.filter(p => String(p.id) === cid));
  if (children.some(c => c.length !== 1 || c[0].type !== 'simple')) return out('ambiguous', ['variants_incomplete']);
  const options = children.map(c => c[0]);
  if (options.some(c => c.is_password_protected === true)) return out('ambiguous', ['product_not_public']);
  // The function (day/month AND time) is the parent's own title; an option may
  // not name another date or another time.
  const [parentDay] = monthDay(title), [parentTime] = timesOf(title);
  if (!parentDay || !parentTime) return out('ambiguous', ['function_not_identified']);
  if (options.some(c => monthDay(c.name).some(x => x !== parentDay) || timesOf(c.name).some(x => x !== parentTime))) return out('contradiction', ['variant_function_conflict']);
  if (!options.some(open)) return out('closed', ['product_not_on_sale']);
  return out('open', [], { productId: id, variants: options.length, openVariants: options.filter(open).length });
}
