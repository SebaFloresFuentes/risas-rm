import { createHash } from 'node:crypto';
import { normalizeDate, normalizeEventUrl, normalizeProvider, normalizeText, normalizeTime } from './event-normalization.mjs';

const hash = parts => createHash('sha256').update(JSON.stringify(parts)).digest('hex');

// Identidad del registro de origen y de la función son conceptos distintos.
// Una URL compartida es solo una clave de búsqueda, nunca prueba de identidad.
export function sourceRecordIdentity(event) {
  const provider = normalizeText(normalizeProvider(event.source ?? event.ticket_provider));
  const rawId = event.sourceId ?? event.source_id;
  const id = typeof rawId === 'string' || typeof rawId === 'number' ? String(rawId).trim() : '';
  const url = normalizeEventUrl(event.source_url ?? event.sourceUrl ?? event.url ?? event.ticket_url);
  if (!provider || (!id && !url)) return null;
  const date = normalizeDate(event.event_date ?? event.date);
  const time = normalizeTime(event.event_time ?? event.time);
  const kind = id ? 'source_id' : 'url_fallback';
  return {
    originKey: `origin:v1:${hash([provider, kind, id || url])}`,
    performanceKey: date && time ? `performance:v1:${hash([date, time])}` : null,
    kind,
    needsReview: !id || !date || !time,
  };
}
