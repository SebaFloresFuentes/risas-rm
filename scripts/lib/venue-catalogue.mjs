// D4 (etapa D): identificación de recintos con el catálogo editorial.
//
// Un recinto del catálogo puede aportar comuna y región con procedencia. Una
// comuna explícita distinta en la fuente sigue siendo conflicto (no se elige
// ninguna). «Santiago» como ciudad no contradice a un recinto de otra comuna.
// El catálogo solo crece por decisión editorial: este módulo nunca lo amplía.

import { normalizeText } from './event-normalization.mjs';

const STREET_PREFIX = /^(?:avenida|av|calle|pasaje|psje|el|la)\s+/;

/** Clave «calle|número» de la primera parte de una dirección, o null. */
export function addressKey(address) {
  const first = String(address ?? '').split(/[,;]/)[0];
  let text = normalizeText(first.replace(/#|n[°º]|\bnro\.?|\bnum\.?/gi, ' '));
  if (!text) return null;
  while (STREET_PREFIX.test(text)) text = text.replace(STREET_PREFIX, '');
  const match = text.match(/^([a-z][a-z ]*?)\s+(\d{1,5})(?:\s|$)/);
  return match ? `${match[1].trim()}|${match[2]}` : null;
}

const aliasKey = value => normalizeText(value);

/**
 * @param {{ venue?: string|null, address?: string|null }} observed
 * @param {ReadonlyArray<any>} catalogue
 * @returns {{ entry: any|null, matchedBy: 'alias'|'address'|null, conflicts: string[] }}
 */
export function matchCatalogueVenue(observed, catalogue) {
  const name = aliasKey(observed?.venue);
  const key = addressKey(observed?.address);
  const byAlias = name ? catalogue.filter(v => (v.aliases ?? [v.name]).some(a => aliasKey(a) === name)) : [];
  const byAddress = key ? catalogue.filter(v => v.address && addressKey(v.address) === key) : [];
  if (byAlias.length > 1 || byAddress.length > 1) return { entry: null, matchedBy: null, conflicts: ['venue_catalogue_ambiguous'] };
  const [alias] = byAlias;
  const [address] = byAddress;
  if (alias && address && alias.id !== address.id) return { entry: null, matchedBy: null, conflicts: ['venue_address_mismatch'] };
  if (alias) {
    // Mismo nombre con otra dirección numerada: puede ser otra sede.
    if (key && alias.address && addressKey(alias.address) && addressKey(alias.address) !== key) return { entry: null, matchedBy: null, conflicts: ['venue_address_mismatch'] };
    return { entry: alias, matchedBy: 'alias', conflicts: [] };
  }
  // Sin nombre de recinto, una dirección numerada idéntica lo identifica; con
  // otro nombre distinto, no se asume que sea el mismo recinto.
  if (address && !name) return { entry: address, matchedBy: 'address', conflicts: [] };
  return { entry: null, matchedBy: null, conflicts: [] };
}

/**
 * Aplica el catálogo a un evento ya normalizado.
 * `mentionedCommunes`: comunas nombradas en la dirección o el recinto (sin
 * «Santiago» como ciudad). Si alguna difiere del recinto, hay conflicto.
 * @param {{ venue: string|null, address: string|null, commune: string|null, mentionedCommunes?: string[] }} observed
 */
export function applyVenueCatalogue(observed, catalogue) {
  const { entry, matchedBy, conflicts } = matchCatalogueVenue(observed, catalogue);
  if (!entry) return { venue: observed.venue ?? null, commune: observed.commune ?? null, region: null, provenance: null, conflicts };
  const provenance = `venue_catalogue:${entry.id}:${matchedBy}`;
  const other = [observed.commune, ...(observed.mentionedCommunes ?? [])].filter(Boolean)
    .some(c => normalizeText(c) !== normalizeText(entry.commune));
  if (other) {
    // Comuna explícita contradictoria: queda sin confirmar para revisión.
    return { venue: entry.name, commune: null, region: null, provenance, conflicts: ['venue_commune_conflict'] };
  }
  return { venue: entry.name, commune: entry.commune, region: entry.region, provenance, conflicts: [] };
}

/**
 * Comunas nombradas como componente completo de una dirección («Calle 1,
 * Providencia, Santiago»). «Santiago» se trata como ciudad salvo «Santiago
 * Centro»; así no contradice a un recinto de otra comuna.
 */
export function communesMentioned(address, geography) {
  const terms = new Map();
  for (const name of Object.values(geography?.provinces ?? {}).flat()) terms.set(normalizeText(name), name);
  for (const [alias, name] of Object.entries(geography?.aliases ?? {})) terms.set(normalizeText(alias), name);
  const found = new Set();
  for (const part of String(address ?? '').split(/[,;.]/).map(normalizeText).filter(Boolean)) {
    if (part === 'santiago centro' || part === 'stgo centro') { found.add('Santiago'); continue; }
    const name = terms.get(part);
    if (name && name !== 'Santiago') found.add(name);
  }
  return [...found];
}

/**
 * Comprueba la forma de un catálogo (verificado más propuesta): ids y alias
 * únicos, comunas del catálogo de la RM y direcciones con calle y número.
 */
export function validateVenueCatalogue(entries, geography) {
  const errors = [];
  const communes = new Set(Object.values(geography?.provinces ?? {}).flat());
  const ids = new Set();
  const aliases = new Map();
  const addresses = new Map();
  for (const entry of entries) {
    if (!entry?.id || ids.has(entry.id)) errors.push(`id inválido o repetido: ${entry?.id}`);
    ids.add(entry?.id);
    if (entry.commune != null && !communes.has(entry.commune)) errors.push(`${entry.id}: comuna fuera del catálogo de la RM`);
    if (entry.address != null && !addressKey(entry.address)) errors.push(`${entry.id}: dirección sin calle y número`);
    for (const alias of entry.aliases ?? []) {
      const key = aliasKey(alias);
      if (aliases.has(key) && aliases.get(key) !== entry.id) errors.push(`alias compartido «${alias}»: ${aliases.get(key)} y ${entry.id}`);
      aliases.set(key, entry.id);
    }
    const key = addressKey(entry.address);
    if (key && addresses.has(key) && addresses.get(key) !== entry.id) errors.push(`dirección compartida: ${addresses.get(key)} y ${entry.id}`);
    if (key) addresses.set(key, entry.id);
  }
  return errors;
}

/** Catálogo efectivo si se aprobara la propuesta: las actualizaciones reemplazan su entrada. */
export function catalogueWithProposal(verified, proposal) {
  const applicable = (proposal?.entries ?? []).filter(e => ['add', 'update'].includes(e.change) && e.commune);
  const updated = new Set(applicable.filter(e => e.change === 'update').map(e => e.id));
  return [...verified.filter(v => !updated.has(v.id)), ...applicable.map(e => ({ ...e, verified: false, proposed: true }))];
}
