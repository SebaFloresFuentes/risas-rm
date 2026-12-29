import { normalizeText, normalizeEventUrl, normalizeTime } from './event-normalization.mjs';

const venueAliases = new Map([['club de san miguel', 'club san miguel'], ['el club san miguel', 'club san miguel']]);
export function venueKey(value) { const v = normalizeText(value); return venueAliases.get(v) ?? v; }
function firstArtist(value) {
  const title = String(value ?? '').replace(/^t[ií]tulo original:\s*/i, '').split(';')[0];
  const words = normalizeText(title).split(' ').filter(Boolean);
  return words.slice(0, 2).join(' ');
}

// Possible matches are editorial signals, never authority to merge records.
export function compareCandidates(a, b) {
  const dateA = a.event_date ?? a.date, dateB = b.event_date ?? b.date;
  const timeA = normalizeTime(a.event_time ?? a.time), timeB = normalizeTime(b.event_time ?? b.time);
  const inferredYear = [a.dateStatus, b.dateStatus, a.date_status, b.date_status].includes('inferred');
  if (dateA && dateB && dateA !== dateB && !(inferredYear && dateA.slice(5) === dateB.slice(5))) return { status: 'independent', reason: 'different_date' };
  if (timeA && timeB && timeA !== timeB) return { status: 'independent', reason: 'different_time' };
  const urlA = normalizeEventUrl(a.ticket_url ?? a.url), urlB = normalizeEventUrl(b.ticket_url ?? b.url);
  if (dateA && timeA && dateA === dateB && timeA === timeB && urlA && urlA === urlB) return inferredYear ? { status: 'possible', reason: 'url_inferred_date' } : { status: 'exact', reason: 'url_date_time' };
  const artistA = firstArtist(a.comedian || a.original_title || a.editorial_notes || a.name);
  const artistB = firstArtist(b.comedian || b.original_title || b.editorial_notes || b.name);
  if (!artistA || artistA !== artistB || !dateA || !dateB || !timeA || !timeB) return { status: 'unknown', reason: 'insufficient_evidence' };
  const venueA = venueKey(a.venue), venueB = venueKey(b.venue);
  if (venueA && venueB && venueA !== venueB) return { status: 'possible', reason: 'venue_conflict' };
  return { status: 'possible', reason: venueA && venueB ? 'artist_date_time_venue' : 'artist_date_time_missing_venue' };
}
