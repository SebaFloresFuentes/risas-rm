// D4 (etapa D): identificación de recintos con el catálogo editorial.
//
// Un recinto del catálogo puede aportar comuna y región con procedencia. Una
// comuna explícita distinta en la fuente sigue siendo conflicto (no se elige
// ninguna). «Santiago» como ciudad no contradice a un recinto de otra comuna.
// El catálogo (data/venue-catalogue.json) crece por commits revisados que
// cumplen la política de verificación (verifyCatalogueEntry); este módulo
// nunca lo amplía.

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

/** Claves de dirección del recinto: la principal y sus variantes documentadas. */
function entryAddressKeys(entry) {
  return [entry?.address, ...(entry?.addressVariants ?? []).map(v => v.address)].map(addressKey).filter(Boolean);
}

/** Nombre de la calle del recinto («independencia» en «Independencia 43»). */
function entryStreets(entry) {
  return entryAddressKeys(entry).map(key => key.split('|')[0]);
}

/**
 * @param {{ venue?: string|null, address?: string|null }} observed
 * @param {ReadonlyArray<any>} catalogue
 * @returns {{ entry: any|null, matchedBy: 'alias'|'address'|null, conflicts: string[] }}
 */
export function matchCatalogueVenue(observed, catalogue) {
  const name = aliasKey(observed?.venue);
  const key = addressKey(observed?.address);
  const byAlias = name ? catalogue.filter(v => (v.aliases ?? [v.name]).some(a => aliasKey(a) === name)) : [];
  const byAddress = key ? catalogue.filter(v => entryAddressKeys(v).includes(key)) : [];
  if (byAlias.length > 1 || byAddress.length > 1) return { entry: null, matchedBy: null, conflicts: ['venue_catalogue_ambiguous'] };
  const [alias] = byAlias;
  const [address] = byAddress;
  if (alias && address && alias.id !== address.id) return { entry: null, matchedBy: null, conflicts: ['venue_address_mismatch'] };
  if (alias) {
    // Mismo nombre con otra dirección numerada: puede ser otra sede.
    if (key && entryAddressKeys(alias).length && !entryAddressKeys(alias).includes(key)) return { entry: null, matchedBy: null, conflicts: ['venue_address_mismatch'] };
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
  // Una «comuna» que es en realidad la calle del recinto (Independencia 43,
  // Puente Alto) no contradice, pero solo si la misma dirección nombra también
  // la comuna del recinto; cualquier otra comuna distinta sí contradice.
  const named = [observed.commune, ...(observed.mentionedCommunes ?? [])].filter(Boolean);
  const ownCommune = named.some(c => normalizeText(c) === normalizeText(entry.commune));
  const streets = new Set(ownCommune ? entryStreets(entry) : []);
  const other = named.filter(c => !streets.has(normalizeText(c)))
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
    for (const key of entryAddressKeys(entry)) {
      if (addresses.has(key) && addresses.get(key) !== entry.id) errors.push(`dirección compartida: ${addresses.get(key)} y ${entry.id}`);
      addresses.set(key, entry.id);
    }
  }
  return errors;
}

/** Catálogo efectivo si se aprobara la propuesta: las actualizaciones reemplazan su entrada. */
export function catalogueWithProposal(verified, proposal) {
  const applicable = (proposal?.entries ?? []).filter(e => ['add', 'update'].includes(e.change) && e.commune);
  const updated = new Set(applicable.filter(e => e.change === 'update').map(e => e.id));
  return [...verified.filter(v => !updated.has(v.id)), ...applicable.map(e => ({ ...e, verified: false, proposed: true }))];
}

const OFFICIAL_KINDS = new Set(['official_site', 'official_social']);
const SOURCE_KINDS = new Set([...OFFICIAL_KINDS, 'reference', 'ticketing']);
const BASES = new Set(['official_address', 'official_location_plus_reference', 'independent_references', 'inherited_editorial']);

/**
 * Política de verificación de una entrada del catálogo (ver
 * data/venue-catalogue.json, «policy»). Devuelve los incumplimientos; una
 * entrada sin errores puede incorporarse sin aprobación individual.
 * Las boleterías nunca bastan por sí solas y ninguna fuente puede
 * contradecir la comuna.
 */
export function verifyCatalogueEntry(entry) {
  const errors = [];
  const id = entry?.id ?? '?';
  const sources = entry?.sources ?? [];
  if (!BASES.has(entry?.basis)) errors.push(`${id}: base de verificación desconocida`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(entry?.verifiedAt ?? '')) errors.push(`${id}: falta fecha de verificación`);
  if (!entry?.commune || !entry?.region) errors.push(`${id}: falta comuna o región`);
  for (const s of sources) {
    if (!SOURCE_KINDS.has(s?.kind)) errors.push(`${id}: tipo de fuente desconocido ${s?.kind}`);
    try { if (new URL(s.url).protocol !== 'https:') throw new Error(); } catch { errors.push(`${id}: URL de fuente inválida`); }
    if (s?.states?.commune && normalizeText(s.states.commune) !== normalizeText(entry.commune)) errors.push(`${id}: ${s.kind} contradice la comuna`);
  }
  const keys = new Set(entryAddressKeys(entry));
  const withAddress = s => s?.states?.address && s?.states?.commune && keys.has(addressKey(s.states.address));
  const nonTicketing = sources.filter(s => s?.kind !== 'ticketing');
  const official = sources.filter(s => OFFICIAL_KINDS.has(s?.kind));
  const references = sources.filter(s => s?.kind === 'reference');
  const mainKey = addressKey(entry?.address);
  if (entry?.address && !mainKey) errors.push(`${id}: dirección sin calle y número`);
  for (const v of entry?.addressVariants ?? []) if (!v?.reason) errors.push(`${id}: variante de dirección sin motivo`);
  const sameMain = s => withAddress(s) && addressKey(s.states.address) === mainKey;
  switch (entry?.basis) {
    case 'official_address':
      if (!official.some(sameMain)) errors.push(`${id}: ninguna fuente oficial publica la dirección y la comuna`);
      break;
    case 'official_location_plus_reference':
      if (!official.length) errors.push(`${id}: falta una fuente oficial`);
      if (!references.some(withAddress)) errors.push(`${id}: falta una referencia independiente con dirección y comuna`);
      break;
    case 'independent_references': {
      const hosts = new Set(nonTicketing.filter(sameMain).map(s => new URL(s.url).hostname.replace(/^www\./, '')));
      if (hosts.size < 2) errors.push(`${id}: faltan dos referencias independientes coincidentes`);
      break;
    }
    case 'inherited_editorial':
      if (!entry?.inheritedFrom) errors.push(`${id}: entrada heredada sin origen`);
      if (!official.length) errors.push(`${id}: entrada heredada sin fuente oficial`);
      break;
  }
  if (!nonTicketing.length) errors.push(`${id}: solo boleterías`);
  return errors;
}

/** Valida el catálogo completo: forma, política por entrada y pendientes fuera. */
export function validateCatalogueFile(file, geography) {
  const errors = validateVenueCatalogue(file?.entries ?? [], geography);
  for (const entry of file?.entries ?? []) errors.push(...verifyCatalogueEntry(entry));
  const ids = new Set((file?.entries ?? []).map(e => e.id));
  for (const p of file?.pending ?? []) {
    if (ids.has(p.id)) errors.push(`${p.id}: está a la vez verificado y pendiente`);
    if (!p.reason) errors.push(`${p.id}: pendiente sin motivo`);
  }
  return errors;
}
