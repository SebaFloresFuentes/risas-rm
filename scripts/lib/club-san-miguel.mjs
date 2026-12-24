import { normalizeEventUrl, normalizeDate, normalizeTime } from './event-normalization.mjs';

export function parseClubShows(payload) {
  if (!Array.isArray(payload)) throw new Error('La cartelera no devolvió un arreglo');
  return payload.filter(item => item?.activo === true).map(item => {
    const iso = String(item.fechaHoraISO ?? '');
    const date = normalizeDate(iso.slice(0, 10));
    const time = normalizeTime(iso.slice(11, 16));
    const url = normalizeEventUrl(item.urlDestino);
    const issues = [];
    if (!date) issues.push('date_not_confirmed');
    if (!time || (item.hora && normalizeTime(item.hora) !== time)) issues.push('time_conflict');
    if (!url) issues.push('invalid_ticket_url');
    const urlTime = url?.match(/-(\d{1,2})-(\d{2})-hrs\/?$/);
    if (urlTime && time && `${urlTime[1].padStart(2, '0')}:${urlTime[2]}` !== time) issues.push('ticket_url_time_conflict');
    const amount = String(item.precio ?? '').match(/^\$\s*(\d{1,3}(?:\.\d{3})*|\d+)$/);
    const parsedPrice = amount ? Number(amount[1].replaceAll('.', '')) : null;
    const price = parsedPrice === 0 && !/gratis|gratuito/i.test(String(item.precio)) ? null : parsedPrice;
    if (parsedPrice === 0 && price === null) issues.push('zero_price_unverified');
    return { source: 'Club San Miguel', sourceId: String(item._id ?? ''), name: String(item.titulo ?? '').trim() || null, date, time, venue: 'Club San Miguel', address: 'San Miguel, Región Metropolitana', url, sourceUrl: url, listingUrl: 'https://www.elclubsanmiguel.com/shows/', priceFrom: price, priceCurrency: price === null ? null : 'CLP', priceMethod: 'venue_listing', availabilityStatus: 'unknown', availabilityEvidence: [], issues, category: item.categoria ?? null, imageUrl: item.imagenUrl ?? null, evidence: { fechaHoraISO: item.fechaHoraISO ?? null, hora: item.hora ?? null, precio: item.precio ?? null, etiquetaBadge: item.etiquetaBadge ?? null } };
  });
}
