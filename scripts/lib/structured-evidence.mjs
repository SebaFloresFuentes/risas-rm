import { sourceRecordIdentity } from './source-record-identity.mjs';
import { normalizeEventUrl, normalizeText } from './event-normalization.mjs';

const sources = new Set(['Ticketplus','PuntoTicket','Comedy Pass','Club San Miguel','Ticketealo','Palermo Teatro Bar']);
const verifiedIdSources = new Set(['Club San Miguel','Ticketealo','Palermo Teatro Bar']);
// D5: ID de producto (Comedy Pass, Ticketplus) solo con la transición activada
// y si el extractor lo obtuvo con sus guardas (producto principal simple;
// una sola función en la ficha). Nunca la URL ni una etiqueta fija.
const productIdSources = new Set(['Comedy Pass','Ticketplus']);
const productIdEnabled = (env) => env?.RADARRISAS_SOURCE_ID_TRANSITION === 'true';
const bounded = value => typeof value === 'string' ? value.slice(0, 2000) : value ?? null;
const field = (value, status, provenance) => ({ value: bounded(value), status: value == null || value === '' ? 'unknown' : status, provenance });

// Status records the extractor's assertion, not independently verified truth.
export function structuredEvidence(event, runId, observedAt, geography = null, env = process.env) {
  if (!sources.has(event.source)) return null;
  const sourceUrl = normalizeEventUrl((event.source === 'Club San Miguel' ? event.listingUrl : null) ?? event.sourceUrl ?? event.url);
  if (!sourceUrl) return null;
  const productId = productIdSources.has(event.source) && productIdEnabled(env) && /^[A-Za-z0-9-]{1,64}$/.test(String(event.sourceProductId ?? '')) ? String(event.sourceProductId) : null;
  const sourceId = verifiedIdSources.has(event.source) && event.sourceId ? String(event.sourceId) : productId;
  const identity = sourceRecordIdentity({ source: event.source, sourceId, sourceUrl, date: event.date, time: event.time });
  if (!identity) return null;
  const raw = event.sourceEvidence ?? {};
  const status = event.dateStatus === 'ambiguous' ? 'ambiguous' : !event.date ? 'unknown' : ['confirmed','inferred'].includes(event.dateStatus) ? event.dateStatus : raw.originalDate && /^\d{4}-\d{2}-\d{2}/.test(String(raw.originalDate)) ? 'confirmed' : 'unknown';
  const issues = Array.isArray(event.issues) ? event.issues.filter(x => typeof x === 'string').slice(0, 50) : [];
  const communes = geography ? Object.values(geography.provinces ?? {}).flat() : [];
  const parts = String(event.address ?? '').split(',').map(normalizeText);
  let matches = communes.filter(name => parts.includes(normalizeText(name)));
  if (matches.length > 1) matches = matches.filter(name => name !== 'Santiago');
  const commune = matches.length === 1 && matches[0] !== 'Santiago' ? matches[0] : null;
  if (matches.length > 1) issues.push('contradictory_communes');
  const derivedAddress = ['Club San Miguel', 'Ticketealo'].includes(event.source);
  return { run_id: runId, observed_at: observedAt, extractor_version: event.extractorVersion ?? 'unversioned', source: event.source, source_record_id: sourceId, origin_key: identity.originKey, performance_key: identity.performanceKey, source_url: sourceUrl, ticket_url: normalizeEventUrl(event.url), normalized_date: event.date ?? null, normalized_time: event.time ?? null, date_status: status, year_inference_method: status === 'inferred' ? 'next_occurrence_america_santiago_review_required' : null,
    evidence: { fields: {
      title: field(event.name, 'confirmed', 'extractor_title'),
      comedy: field(raw.categoryContext ?? null, raw.categoryContext === 'standup' || raw.categoryContext === 'Stand Up' ? 'confirmed' : 'inferred', 'extractor_category_context'),
      original_date: field(typeof raw.originalDate === 'object' ? JSON.stringify(raw.originalDate) : raw.originalDate, 'confirmed', 'extractor_original_date'),
      original_time: field(raw.originalTime ?? null, 'confirmed', 'extractor_original_time'),
      normalized_date: field(event.date, status === 'inferred' ? 'inferred' : status === 'confirmed' ? 'confirmed' : 'unknown', 'shared_temporal_normalization'),
      year_inference_support: field(status === 'inferred' || status === 'ambiguous' ? 'review_required' : null, 'inferred', 'insufficient_independent_temporal_corroboration'),
      venue: field(event.venue, 'inferred', 'extractor_venue'),
      address: field(event.address, 'inferred', 'extractor_address'),
      commune: field(commune, derivedAddress ? 'inferred' : 'confirmed', derivedAddress ? 'venue_context_address' : 'explicit_address_component'),
      region: field(event.region, event.region === 'unknown' ? 'unknown' : 'inferred', 'shared_geographic_classification'),
      artists: field(Array.isArray(raw.artists) ? raw.artists.join(', ') : null, 'inferred', 'extractor_artist_context'),
      // Only an official city listing that links this exact product; never a
      // generic buy button. The independent verifier re-reads the listing.
      ...(event.source === 'Comedy Pass' && status === 'inferred' && raw.activeCityListing === 'https://comedypass.online/santiago/'
        ? { active_upcoming_listing: { value: 'specific_upcoming_performance', status: 'confirmed', provenance: 'comedypass_city_listing', method: 'official_active_calendar', evidence: `Ficha enlazada en la cartelera oficial ${raw.activeCityListing}` } } : {})
    }, conflicts: issues } };
}
