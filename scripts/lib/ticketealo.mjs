import * as cheerio from 'cheerio';
import { chileDateTime, normalizeText } from './event-normalization.mjs';

export const ticketealoCheckpointKey = entry => `${entry.id}|${entry.slug}|${entry.date}`;
export function canReuseTicketealoCheckpoint(saved, entry, refreshComedy = false) {
  const item = saved[ticketealoCheckpointKey(entry)];
  return Boolean(item?.result && !(refreshComedy && item.result.comedy));
}

// Decodifica únicamente datos públicos de React Flight; nunca ejecuta JavaScript remoto.
function flightValues(html) {
  const $ = cheerio.load(html);
  const results = [];
  $('script').each((_, el) => {
    const match = ($(el).html() ?? '').match(/^self\.__next_f\.push\((\[.*\])\)$/s);
    if (!match) return;
    try {
      const chunks = JSON.parse(match[1]);
      if (typeof chunks[1] !== 'string') return;
      for (const line of chunks[1].split('\n')) {
        const separator = line.indexOf(':');
        if (separator < 0) continue;
        try { results.push(JSON.parse(line.slice(separator + 1))); } catch { /* Fragmento no completo. */ }
      }
    } catch { /* No es un bloque Flight válido. */ }
  });
  return results;
}
function visit(value, callback) {
  if (!value || typeof value !== 'object') return;
  callback(value);
  for (const child of Object.values(value)) visit(child, callback);
}
export function parseTicketealoCalendar(html) {
  const arrays = [];
  for (const value of flightValues(html)) visit(value, item => {
    if (Array.isArray(item.events) && item.events.every(event => event && typeof event.slug === 'string')) arrays.push(item.events);
  });
  if (arrays.length !== 1) throw new Error(`Calendario estructurado ausente o ambiguo: ${arrays.length} conjuntos`);
  const seen = new Set();
  return arrays[0].filter(event => {
    const identity = `${event.slug}|${event.date ?? ''}|${event.id ?? ''}`;
    if (!/^[a-z0-9-]+$/.test(event.slug) || seen.has(identity)) return false;
    seen.add(identity); return true;
  }).map(event => ({ id: String(event.id ?? ''), slug: event.slug, title: String(event.title ?? ''), date: event.date ?? null, price: Number.isInteger(event.price) ? event.price : null, presalePrice: Number.isInteger(event.presalePrice) ? event.presalePrice : null, place: event.place ? { name: event.place.name ?? null, address: event.place.address ?? null } : null, artist: event.artist?.name ?? null, cover: event.cover ?? null }));
}
export function parseTicketealoDetail(html, entry) {
  const $ = cheerio.load(html);
  const structured = [];
  $('script[type="application/ld+json"]').each((_, el) => { try { const x = JSON.parse($(el).text()); if (x['@type'] === 'Event') structured.push(x); } catch { /* No evidencia. */ } });
  const matching = structured.filter(x => normalizeText(x.name) === normalizeText(entry.title));
  const issue = [];
  const date = chileDateTime(entry.date);
  const details = matching.length === 1 ? matching[0] : null;
  const detailDate = chileDateTime(details?.startDate);
  const same = Boolean(date && detailDate && date.date === detailDate.date && date.time === detailDate.time);
  if (!same) issue.push('performance_not_confirmed');
  let description = '';
  for (const value of flightValues(html)) visit(value, object => {
    const content = object.description ?? object.content;
    if (object.slug === entry.slug && typeof content === 'string' && content.length > description.length) description = content;
  });
  const text = cheerio.load(description).text();
  const comedy = /\b(stand[ -]?up|comedia|comediante|humorista|mon[oó]logo de humor)\b/i.test(`${entry.title} ${text}`);
  const months = { enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, octubre: 10, noviembre: 11, diciembre: 12 };
  const titleDate = entry.title.toLowerCase().match(/\b(\d{1,2})\s+(?:de\s+)?(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\b/);
  if (date && titleDate && (Number(titleDate[1]) !== Number(date.date.slice(8, 10)) || months[titleDate[2]] !== Number(date.date.slice(5, 7)))) issue.push('title_date_conflict');
  const titleTime = entry.title.match(/\b(\d{1,2})(?:[:.](\d{2}))?\s*(?:hrs?|horas?)\b/i);
  if (date && titleTime && `${titleTime[1].padStart(2, '0')}:${titleTime[2] ?? '00'}` !== date.time) issue.push('title_time_conflict');
  // La fuente anuncia InStock incluso en funciones agotadas: usar solo la ficha
  // visible de la función, no el estado genérico del JSON-LD ni otras tarjetas.
  $('[hidden], [aria-hidden="true"], [style*="display:none"], [style*="display: none"], [style*="visibility:hidden"]').remove();
  const headings = $('h4').filter((_, el) => normalizeText($(el).text()) === normalizeText(entry.title));
  const card = headings.length === 1 ? headings.first().parent().parent() : $();
  const cardText = normalizeText(card.find('*').contents().filter((_, node) => node.type === 'text').map((_, node) => $(node).text()).get().join(' '));
  const sold = cardText.includes('entradas agotadas') && cardText.includes('no hay mas cupos disponibles para esta funcion');
  const checkout = card.find('form').filter((_, form) => {
    const f = $(form);
    return f.find('input[name="email"]').length === 1 && f.find('input[name="rut"]').length === 1 && f.find('button').filter((__, button) => /^pagar\b/i.test($(button).text().trim()) && !$(button).is(':disabled')).length === 1;
  }).length === 1 && cardText.includes('tipo de entrada') && card.find('input[type="radio"]:not(:disabled)').length > 0;
  let status = 'unknown';
  if (same && issue.length === 0 && sold !== checkout) {
    if (sold) status = 'sold_out';
    else if (/\bultimas entradas\b|\bultimos tickets\b/.test(cardText)) status = 'limited';
    else if (checkout) status = 'available';
  }
  // Solo precios de opciones de entrada habilitadas dentro de esta función.
  const tickets = card.find('input[type="radio"]:not(:disabled)').toArray();
  const ticketPrices = tickets.map(element => $(element).parent().text().match(/\$\s*(\d[\d.]*)/)?.[1]).map(value => value === undefined ? null : Number(value.replaceAll('.', '')));
  const validTickets = tickets.length > 0 && ticketPrices.every(value => Number.isSafeInteger(value) && value >= 0) && (!ticketPrices.includes(0) || /\bentrada gratis\b|\bentrada gratuit[ao]\b|\bentrada liberada\b|\btotal gratis\b/.test(cardText));
  const price = same && issue.length === 0 && validTickets ? Math.min(...ticketPrices) : null;
  const feeValues = [...new Set(card.find('small').map((_, el) => $(el).text().trim()).get().map(text => text.match(/^\+\s*\$\s*([\d.]+)$/)?.[1]).filter(Boolean).map(value => Number(value.replaceAll('.', ''))).filter(Number.isSafeInteger))];
  const serviceFee = same && issue.length === 0 && feeValues.length === 1 ? feeValues[0] : null;
  if (entry.price === 0 && price === null) issue.push('zero_price_unverified');
  if (entry.presalePrice !== null && price === null) issue.push('presale_price_unverified');
  if (tickets.length > 0 && !validTickets) issue.push('ticket_options_price_incomplete');
  const club = ['club de san miguel', 'club san miguel'].includes(normalizeText(entry.place?.name));
  const address = club ? `${entry.place?.address ?? ''}, San Miguel, Región Metropolitana` : entry.place?.address ?? null;
  return { source: 'Ticketealo', sourceId: entry.id, name: entry.title, date: date?.date ?? null, time: date?.time ?? null, dateStatus: 'confirmed', venue: entry.place?.name ?? null, address, url: `https://ticketealo.cl/events/${entry.slug}`, sourceUrl: `https://ticketealo.cl/events/${entry.slug}`, imageUrl: entry.cover, priceFrom: price, serviceFee, priceCurrency: price === null ? null : 'CLP', priceMethod: price === null ? null : 'ticketealo_enabled_ticket_options', availabilityStatus: status, availabilityEvidence: status === 'unknown' ? ['ticketealo:json_ld_unreliable'] : [`ticketealo:visible_primary_${status}`], issues: issue, comedy, evidence: { category: comedy ? 'title_or_primary_description' : 'unconfirmed', listingDate: entry.date } };
}

// El domicilio del recinto se contrastó con la fuente oficial de Club San Miguel.
export function normalizeTicketealoLocation(event) {
  if (!['club de san miguel', 'club san miguel'].includes(normalizeText(event.venue))) return event;
  if (/regi[oó]n metropolitana/i.test(event.address ?? '')) return event;
  return { ...event, address: `${event.address ?? ''}, San Miguel, Región Metropolitana` };
}

export function extractTicketealoCommercial(html, url, expected, checkedAt = new Date().toISOString()) {
  const fallback = { priceFrom: null, priceCurrency: null, priceMethod: null, priceIssues: ['ticketealo_performance_unverified'], availabilityStatus: 'unknown', availabilitySource: null, availabilityEvidence: [], availabilityCheckedAt: checkedAt, availabilityVerifiedAt: null };
  let parsed;
  try { parsed = new URL(url); } catch { return fallback; }
  if (parsed.hostname.replace(/^www\./, '') !== 'ticketealo.cl' || !/^\/events\/[a-z0-9-]+\/?$/.test(parsed.pathname)) return fallback;
  const slug = parsed.pathname.split('/')[2];
  const matches = [];
  for (const value of flightValues(html)) visit(value, object => {
    if (object.slug === slug && typeof object.title === 'string' && typeof object.date === 'string' && object.id) matches.push(object);
  });
  if (matches.length !== 1) return fallback;
  const item = matches[0];
  const entry = { id: String(item.id), slug, title: item.title, date: item.date.replace(/^\$D/, ''), price: Number.isInteger(item.price) ? item.price : null, presalePrice: Number.isInteger(item.presalePrice) ? item.presalePrice : null, place: item.place ? { name: item.place.name ?? null, address: item.place.address ?? null } : null };
  const event = parseTicketealoDetail(html, entry);
  if (!expected?.date || !expected?.time || event.date !== expected.date || event.time !== expected.time) return fallback;
  const confirmed = event.availabilityStatus !== 'unknown';
  return { priceFrom: event.priceFrom, priceCurrency: event.priceCurrency, priceMethod: event.priceMethod, priceIssues: event.issues, availabilityStatus: event.availabilityStatus, availabilitySource: confirmed ? 'ticketealo_primary_checkout' : null, availabilityEvidence: event.availabilityEvidence, availabilityCheckedAt: checkedAt, availabilityVerifiedAt: confirmed ? checkedAt : null };
}
