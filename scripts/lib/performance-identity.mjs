// Identidad de una función cuando cambian su enlace o su fuente. Solo decide «misma» con evidencia
// suficiente; ante la duda devuelve «review». Nunca fusiona ni escribe.
import { normalizeEventUrl, normalizeText, normalizeTime, normalizeDate } from './event-normalization.mjs';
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
export function redirectVerdict(stored, finalUrl) {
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
  const unexplained = added.filter((word) => /\d/.test(word) || !venueWords.has(word));
  if (unexplained.length) return verdict('review', `words_added:${unexplained.join(',')}`);
  return verdict('same', added.length ? `renamed_with_venue_words:${added.join(',')}` : 'renamed_reordered');
}

/** Compara una función guardada con una observada: «same», «review» o «distinct». */
export function comparePerformances(stored, seen) {
  const date = normalizeDate(stored.event_date), time = normalizeTime(stored.event_time);
  const otherDate = normalizeDate(seen.event_date), otherTime = normalizeTime(seen.event_time);
  if (!date || !otherDate || !time || !otherTime) return verdict('distinct', 'incomplete');
  if (date !== otherDate) return verdict('distinct', 'other_date');
  const venue = venueKey(stored.venue), sameVenue = Boolean(venue) && venue === venueKey(seen.venue);
  const artist = normalizeText(stored.comedian), sameArtist = Boolean(artist) && artist === normalizeText(seen.comedian);
  if (time !== otherTime) return sameArtist && sameVenue ? verdict('review', 'time_conflict') : verdict('distinct', 'other_time');
  const url = redirectVerdict(stored, seen.ticket_url);
  if (url.verdict === 'same') return url;
  if (sameVenue && sameArtist) return verdict('review', 'same_performance_other_link');
  if (sameVenue) return verdict('review', 'shared_slot');
  if (sameArtist) return verdict('review', 'venue_conflict');
  return verdict('distinct', 'no_match');
}

/** Resume la relación de un candidato con la cartelera publicada, con trazabilidad. */
export function matchPublished(published, candidate) {
  const found = published.map((event) => ({ event, ...comparePerformances(event, candidate) })).filter((m) => m.verdict !== 'distinct');
  const same = found.filter((m) => m.verdict === 'same');
  return {
    existing: same.length === 1 && found.length === 1 ? same[0].event : null,
    matches: found.map((m) => ({ eventId: m.event.id, verdict: m.verdict, reasons: m.reasons })),
  };
}
