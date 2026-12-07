// Portadas de locales para la página /locales.
//
// Cada local del catálogo `data/venue-artwork.json` tiene un `id` estable
// (slug). Un local de la cartelera se asocia a una entrada solo si su nombre
// coincide exactamente (normalizado) con un alias y, cuando la entrada
// declara comuna, también la comuna. Si hay más de una entrada posible, no se
// resuelve. Las entradas sin `image` siguen sirviendo como identidad estable:
// la página muestra entonces la portada generada, que nunca pretende ser la
// fachada real del local.
import { CARICATURE_ID_PATTERN as ID_PATTERN, normalizeComedianName as normalizeName } from "./comedian-caricatures.mjs";

export { ID_PATTERN as VENUE_ID_PATTERN, normalizeName as normalizeVenueName };

/**
 * @param {{ venues: Array<{ id: string, name: string, aliases?: string[], comuna?: string | null, image?: { src: string, width: number, height: number } | null }> }} manifest
 */
export function buildVenueIndex(manifest) {
  const byAlias = new Map();
  for (const entry of manifest?.venues ?? []) {
    if (!entry || !ID_PATTERN.test(entry.id)) continue;
    const keys = new Set([entry.name, ...(entry.aliases ?? [])].map(normalizeName).filter(Boolean));
    for (const key of keys) {
      const list = byAlias.get(key) ?? [];
      list.push(entry);
      byAlias.set(key, list);
    }
  }
  return { byAlias };
}

/**
 * @param {ReturnType<typeof buildVenueIndex>} index
 * @param {{ name?: string | null, comuna?: string | null }} venue
 */
export function resolveVenue(index, venue) {
  const candidates = index.byAlias.get(normalizeName(venue?.name)) ?? [];
  const comuna = normalizeName(venue?.comuna);
  const matches = candidates.filter((entry) => !entry.comuna || normalizeName(entry.comuna) === comuna);
  return matches.length === 1 ? matches[0] : null;
}

export const VENUE_PALETTE_COUNT = 4;

/**
 * Variante visual determinista (paleta y lado del micrófono) a partir de una
 * clave estable: el id del catálogo o, si no existe, nombre + comuna. Los
 * locales catalogados reciben la paleta por su posición en el catálogo, para
 * que locales vecinos no repitan color.
 * @param {string} key
 * @param {number | null} [catalogPosition]
 */
export function venueArtworkVariant(key, catalogPosition = null) {
  let hash = 2166136261;
  for (const char of normalizeName(key)) {
    hash ^= char.codePointAt(0);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  const palette = Number.isSafeInteger(catalogPosition) && catalogPosition >= 0
    ? catalogPosition % VENUE_PALETTE_COUNT
    : hash % VENUE_PALETTE_COUNT;
  return { palette, micOnLeft: ((hash >>> 8) & 1) === 1 };
}
