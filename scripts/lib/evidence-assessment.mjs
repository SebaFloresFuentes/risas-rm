import { normalizeEventUrl, normalizeText, normalizeTime } from './event-normalization.mjs';

// This is an editorial policy, not independent verification of source claims.
export const SOURCE_COMPETENCIES = Object.freeze({
  Ticketplus: ['title', 'original_date', 'original_time', 'venue', 'address', 'commune', 'region', 'comedy'],
  PuntoTicket: ['title', 'original_date', 'original_time', 'venue', 'address', 'commune', 'region', 'comedy'],
  'Comedy Pass': ['title', 'original_date', 'original_time', 'venue', 'address', 'commune', 'region', 'comedy'],
  'Club San Miguel': ['title', 'original_date', 'original_time', 'venue', 'address', 'commune', 'region', 'comedy'],
  Ticketealo: ['title', 'original_date', 'original_time', 'venue', 'address', 'commune', 'region', 'comedy'],
  'Palermo Teatro Bar': ['title', 'original_date', 'original_time', 'venue', 'address', 'commune', 'region', 'comedy'],
});
const SOURCE_HOSTS = Object.freeze({ Ticketplus: 'ticketplus.cl', PuntoTicket: 'puntoticket.com', 'Comedy Pass': 'comedypass.online', 'Club San Miguel': 'elclubsanmiguel.com', Ticketealo: 'ticketealo.cl', 'Palermo Teatro Bar': 'palermoteatrobar.cl' });
export function officialSource(source, url) {
  try { const parsed = new URL(url); const host = parsed.hostname.replace(/^www\./, '').toLowerCase(); return parsed.protocol === 'https:' && host === SOURCE_HOSTS[source]; } catch { return false; }
}

// Minimal, version-controlled catalogue. Sources are public venue websites;
// additions and alias changes require editorial verification, never automation.
export const VENUES = Object.freeze([
  { id: 'club-san-miguel', name: 'Club San Miguel', aliases: ['Club San Miguel', 'Club de San Miguel', 'El Club San Miguel'], commune: 'San Miguel', region: 'rm', address: null, official: 'https://www.elclubsanmiguel.com/shows/', evidence: 'official_venue_listing', verified: true },
  { id: 'palermo-teatro-bar', name: 'Palermo Teatro Bar', aliases: ['Palermo Teatro Bar'], commune: 'Providencia', region: 'rm', address: 'José Manuel Infante 1414', official: 'https://www.palermoteatrobar.cl/', evidence: 'official_venue_listing', verified: true },
]);

export function resolveVenue(value, explicitCommune = null) {
  const key = normalizeText(value);
  const venue = key && VENUES.find(v => v.aliases.some(a => normalizeText(a) === key));
  if (!venue) return { venue: null, inherited: null, conflicts: [] };
  const conflict = explicitCommune && normalizeText(explicitCommune) !== normalizeText(venue.commune);
  return { venue, inherited: conflict ? null : { commune: venue.commune, region: venue.region, provenance: venue.official }, conflicts: conflict ? ['venue_commune_conflict'] : [] };
}

export function assessField(source, field, assertion, sourceUrl) {
  if (!assertion || assertion.value == null || assertion.value === '' || ['unknown', 'contradictory'].includes(assertion.status)) return { level: 'E4', value: null };
  if (assertion.status === 'inferred') return { level: 'E3', value: assertion.value };
  if (assertion.status === 'confirmed' && SOURCE_COMPETENCIES[source]?.includes(field) && officialSource(source, sourceUrl)) return { level: 'E1', value: assertion.value, provenance: assertion.provenance };
  return { level: 'E4', value: null };
}

function samePerformance(a, b) {
  const x = a.performance, y = b.performance;
  if (!x || !y || a.source === b.source || !officialSource(a.source,a.sourceUrl) || !officialSource(b.source,b.sourceUrl)) return false;
  if (!x.date || !y.date || x.date !== y.date || !normalizeTime(x.time) || normalizeTime(x.time) !== normalizeTime(y.time)) return false;
  if (!x.title || normalizeText(x.title) !== normalizeText(y.title) || !x.venue || normalizeText(x.venue) !== normalizeText(y.venue)) return false;
  return x.dateStatus === 'confirmed' || y.dateStatus === 'confirmed';
}

export function corroborateField(field, observations) {
  const eligible = observations.filter((o, i) => observations.some((other, j) => i !== j && samePerformance(o, other)));
  const accepted = eligible.map(o => ({ source: o.source, ...assessField(o.source, field, o.assertion, o.sourceUrl) })).filter(o => o.level === 'E1');
  const values = new Set(accepted.map(o => normalizeText(o.value)));
  if (values.size > 1) return { level: 'E4', value: null, conflict: 'contradictory_sources' };
  if (new Set(accepted.map(o => o.source)).size >= 2) return { level: 'E2', value: accepted[0].value, sources: [...new Set(accepted.map(o => o.source))] };
  return accepted[0] ?? { level: 'E4', value: null };
}

// URL is a locator, not a unique identity. This function does not persist links.
export function compareObservation(candidate, observation) {
  if (candidate.ticket_provider !== observation.source) return { relation: 'different_source' };
  const date = candidate.source_event_date ?? candidate.event_date;
  const time = normalizeTime(candidate.source_event_time ?? candidate.event_time);
  if (!date || !time || !observation.normalized_date || !observation.normalized_time) return { relation: 'ambiguous', reason: 'missing_performance' };
  if (date !== observation.normalized_date || time !== normalizeTime(observation.normalized_time)) return { relation: 'independent', reason: 'different_performance' };
  if (candidate.source_record_id && observation.source_record_id && candidate.source_record_id === observation.source_record_id) return { relation: 'source_record', reason: 'verified_id_and_performance' };
  const urls = [candidate.source_url, candidate.ticket_url].map(normalizeEventUrl).filter(Boolean);
  if (urls.includes(normalizeEventUrl(observation.source_url)) || urls.includes(normalizeEventUrl(observation.ticket_url))) return { relation: 'ambiguous', reason: 'url_and_performance_only' };
  return { relation: 'unmatched' };
}

export function assessTemporal(observation, corroborations = []) {
  if (observation.date_status === 'confirmed') return officialSource(observation.source, observation.source_url) ? { level: 'E1', state: 'explicit' } : { level: 'E4', state: 'untrusted_source' };
  if (observation.date_status !== 'inferred') return { level: 'E4', state: 'ambiguous' };
  // A weekday is only supporting evidence when it is adjacent to the stated
  // day of month. It never turns an inferred year into an explicit one.
  const title = normalizeText(observation.evidence?.fields?.title?.value);
  const day = Number(observation.normalized_date?.slice(8, 10));
  const match = title.match(/\b(lunes|martes|miercoles|jueves|viernes|sabado|domingo)\s+(\d{1,2})\b/);
  if (match && Number(match[2]) === day) {
    const expected = ['domingo','lunes','martes','miercoles','jueves','viernes','sabado'][new Date(`${observation.normalized_date}T12:00:00Z`).getUTCDay()];
    if (match[1] !== expected) return { level: 'E4', state: 'weekday_conflict' };
  }
  // Identity is checked from attributes, not an externally supplied flag.
  const comparable = o => ({ source: o.source, sourceUrl: o.source_url, performance: { date: o.normalized_date, time: o.normalized_time, dateStatus: o.date_status, title: o.evidence?.fields?.title?.value, venue: o.evidence?.fields?.venue?.value } });
  const backing = corroborations.some(c => c.date_status === 'confirmed' && samePerformance(comparable(observation), comparable(c)));
  return { level: 'E3', state: backing ? 'inferred_supported' : match && Number(match[2]) === day ? 'inferred_weekday_supported' : 'inferred_unbacked' };
}
