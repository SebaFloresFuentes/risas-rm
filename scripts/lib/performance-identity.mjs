// Identidad de una función cuando cambian su enlace o su fuente. Solo decide «misma» con evidencia
// suficiente; ante la duda devuelve «review». Nunca fusiona ni escribe.
import { eventIdentity, normalizeEventUrl, normalizeText, normalizeTime, normalizeDate } from './event-normalization.mjs';
import { venueKey } from './candidate-matching.mjs';

const verdict = (value, reason) => ({ verdict: value, reasons: [reason] });
const words = (value) => (normalizeText(value) || '').split(/[\s-]+/).filter(Boolean);
function without(list, other) {
  const rest = [...other];
  return list.filter((word) => { const i = rest.indexOf(word); if (i < 0) return true; rest.splice(i, 1); return false; });
}

/**
 * ¿La dirección nueva es un renombre de la guardada? Se admite reordenar palabras y añadir
 * las que ya figuran en el recinto, dirección o comuna guardados. Quitar una palabra o añadir
 * cualquier otra (números incluidos) exige revisión. Fecha y hora se comprueban aparte.
 */
export function redirectVerdict(stored, finalUrl, extraWords = new Set()) {
  const a = normalizeEventUrl(stored?.ticket_url), b = normalizeEventUrl(finalUrl);
  if (!a || !b) return verdict('review', 'invalid_url');
  if (a === b) return verdict('same', 'same_url');
  const from = new URL(a), to = new URL(b);
  if (from.hostname !== to.hostname) return verdict('different', 'other_host');
  const x = from.pathname.split('/').filter(Boolean), y = to.pathname.split('/').filter(Boolean);
  if (!x.length || x.length !== y.length || x.slice(0, -1).join('/') !== y.slice(0, -1).join('/') || from.search !== to.search) return verdict('different', 'other_page');
  const before = words(x.at(-1)), after = words(y.at(-1));
  const removed = without(before, after), added = without(after, before);
  if (removed.length) return verdict('review', `words_removed:${removed.join(',')}`);
  const venueWords = new Set(words(`${stored.venue ?? ''} ${stored.venue_address ?? ''} ${stored.comuna ?? ''}`));
  const unexplained = added.filter((word) => /\d/.test(word) || !(venueWords.has(word) || extraWords.has(word)));
  if (unexplained.length) return verdict('review', `words_added:${unexplained.join(',')}`);
  return verdict('same', added.length ? `renamed_with_venue_words:${added.join(',')}` : 'renamed_reordered');
}

/** Compara una función guardada con una observada: «same», «review» o «distinct». */
export function comparePerformances(stored, seen, extraWords) {
  const date = normalizeDate(stored.event_date), time = normalizeTime(stored.event_time);
  const otherDate = normalizeDate(seen.event_date), otherTime = normalizeTime(seen.event_time);
  if (!date || !otherDate || !time || !otherTime) return verdict('distinct', 'incomplete');
  if (date !== otherDate) return verdict('distinct', 'other_date');
  const venue = venueKey(stored.venue), sameVenue = Boolean(venue) && venue === venueKey(seen.venue);
  const artist = normalizeText(stored.comedian), sameArtist = Boolean(artist) && artist === normalizeText(seen.comedian);
  const url = redirectVerdict(stored, seen.ticket_url, extraWords);
  if (time !== otherTime) return url.verdict === 'same' || (sameArtist && sameVenue) ? verdict('review', 'time_conflict') : verdict('distinct', 'other_time');
  if (url.verdict === 'same') return url;
  if (sameVenue && sameArtist) return verdict('review', 'same_performance_other_link');
  if (sameVenue) return verdict('review', 'shared_slot');
  if (sameArtist) return verdict('review', 'venue_conflict');
  return verdict('distinct', 'no_match');
}

const venuePlace = (record) => `${venueKey(record.venue)}|${normalizeText(record.comuna) || ''}`;

/** Palabras de dirección conocidas por recinto y comuna: la fuente no siempre la informa en cada ficha. */
export function venueCatalogue(records) {
  const catalogue = new Map();
  for (const record of records) {
    if (!venueKey(record.venue)) continue;
    const known = catalogue.get(venuePlace(record)) ?? new Set();
    for (const word of words(`${record.venue} ${record.venue_address ?? ''} ${record.comuna ?? ''}`)) if (!/\d/.test(word)) known.add(word);
    catalogue.set(venuePlace(record), known);
  }
  return catalogue;
}

/**
 * Direcciones anteriores posibles de una ficha: la misma sin una palabra del recinto. Sirven para
 * preguntar a la base si el registro ya existe (también si sigue pendiente); no escriben nada.
 */
export function previousLinkVariants(candidate, catalogue, limit = 4) {
  const url = normalizeEventUrl(candidate?.ticket_url);
  if (!url) return [];
  const parsed = new URL(url);
  const parts = parsed.pathname.split('/');
  const slug = (parts.pop() || '').split('-');
  // Solo enlaces que llevan el día y la hora de esta función: en una ficha genérica, el enlace
  // anterior podría ser el de otra fecha.
  const day = String(Number(normalizeDate(candidate.event_date)?.slice(8, 10)));
  const time = String(normalizeTime(candidate.event_time) ?? '').slice(0, 5).replace(':', '');
  if (!time || !slug.includes(day) || !slug.includes(time)) return [];
  const known = new Set([...(catalogue.get(venuePlace(candidate)) ?? []), ...words(`${candidate.venue_address ?? ''}`)]);
  const variants = [];
  // De atrás hacia delante: las fichas suelen añadir la palabra al final.
  for (let i = slug.length - 1; i >= 0 && variants.length < limit; i -= 1) {
    const word = normalizeText(slug[i]);
    if (/\d/.test(word) || !known.has(word)) continue;
    variants.push(`${parsed.origin}${[...parts, slug.filter((_, j) => j !== i).join('-')].join('/')}${parsed.search}`);
  }
  return variants;
}

/** Resume la relación de un candidato con la cartelera publicada, con trazabilidad. */
export function matchPublished(published, candidate, catalogue = venueCatalogue(published)) {
  const found = published.map((event) => ({ event, ...comparePerformances(event, candidate, catalogue.get(venuePlace(event))) })).filter((m) => m.verdict !== 'distinct');
  const same = found.filter((m) => m.verdict === 'same');
  return {
    // Otra función del mismo artista a otra hora no vuelve dudosa una coincidencia exacta.
    existing: same.length === 1 && found.every((m) => m === same[0] || (m.reasons[0] === 'time_conflict' && normalizeTime(m.event.event_time) !== normalizeTime(candidate.event_time))) ? same[0].event : null,
    matches: found.map((m) => ({ eventId: m.event.id, verdict: m.verdict, reasons: m.reasons })),
  };
}

/**
 * Decisión para el plan de ingesta. Devuelve true si la función ya está publicada (se anota y se
 * omite); las dudas quedan escritas en las notas del candidato, que sigue su curso normal.
 */
export function planIdentity(candidate, published, catalogue, actions) {
  const { existing, matches } = matchPublished(published, candidate, catalogue);
  if (existing) {
    actions.push({ action: 'skip_existing_published', idempotencyKey: eventIdentity(existing), candidate, identity: matches });
    return true;
  }
  if (matches.length) {
    const note = matches.map((m) => `posible coincidencia con publicada ${m.eventId} (${m.reasons.join(',')})`).join('; ');
    if (!candidate.editorial_notes?.includes(note)) candidate.editorial_notes = [candidate.editorial_notes, note].filter(Boolean).join('; ');
  }
  return false;
}
