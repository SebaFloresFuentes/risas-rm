import * as cheerio from 'cheerio';
import { normalizeDate, normalizeTime, normalizeText } from './event-normalization.mjs';

// React Flight puede dividir una línea JSON en varios bloques. No ejecutar código remoto.
export function parsePalermoPage(html) {
  const $ = cheerio.load(html);
  let stream = '';
  $('script').each((_, el) => {
    const match = ($(el).html() ?? '').match(/^self\.__next_f\.push\((\[.*\])\)$/s);
    if (!match) return;
    try { const chunk = JSON.parse(match[1]); if (typeof chunk[1] === 'string') stream += chunk[1]; } catch { /* Bloque inválido. */ }
  });
  const collections = [];
  function visit(value) {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value.events) && Number.isInteger(value.currentPage) && Number.isInteger(value.totalPages)) collections.push(value);
    Object.values(value).forEach(visit);
  }
  for (const line of stream.split('\n')) {
    const i = line.indexOf(':');
    if (i < 0) continue;
    try { visit(JSON.parse(line.slice(i + 1))); } catch { /* Otra clase de registro Flight. */ }
  }
  if (collections.length !== 1) throw new Error(`Cartelera estructurada ausente o ambigua: ${collections.length}`);
  const { events, currentPage, totalPages } = collections[0];
  if (currentPage < 1 || totalPages < currentPage || totalPages > 100) throw new Error('Paginación inválida');
  return { events, currentPage, totalPages };
}

export function normalizePalermoEvent(item, observedAt) {
  if (!item || typeof item !== 'object' || !/^[a-z0-9-]+$/.test(item.slug ?? '') || !item.documentId || !item.name) throw new Error('Ficha de Palermo sin identidad verificable');
  const url = `https://www.palermoteatrobar.cl/event/${item.slug}`;
  const links = Array.isArray(item.ticketing) ? item.ticketing.filter(x => { try { const u = new URL(x.url); return u.protocol === 'https:' && !u.username && !u.password; } catch { return false; } }) : [];
  const venue = item.local?.name ?? null;
  const address = item.local?.address ?? null;
  const image = typeof item.Image?.url === 'string' && item.Image.url.startsWith('/uploads/') ? `https://strapi.grafitica.com${item.Image.url}` : null;
  const comedy = normalizeText(item.category) === 'standup';
  const date = normalizeDate(item.date);
  const time = normalizeTime(item.time);
  const titleTimes = [...String(item.name).matchAll(/\b(?:[01]?\d|2[0-3]):[0-5]\d\b/g)].map(match => match[0]);
  const issues = new Set(titleTimes).size > 1 ? ['multiple_title_times_review'] : [];
  // Estado que la sala declara para la función completa. `ticketsAvailable` no sirve: viene en true hasta en agotadas.
  const performanceStatus = { cancelled: 'cancelled', soldout: 'sold_out', published: 'active', released: 'active', upcoming: 'active' }[item.eventStatus] ?? null;
  if (performanceStatus === 'cancelled') issues.push('performance_cancelled');
  return { performanceStatus, source: 'Palermo Teatro Bar', sourceId: String(item.documentId), name: String(item.name).trim(), date, time, dateStatus: 'confirmed', venue, address, url: links.length === 1 ? links[0].url : url, sourceUrl: url, imageUrl: image, priceFrom: null, priceCurrency: null, priceMethod: null, priceIssues: ['palermo_commercial_evidence_unverified'], availabilityStatus: performanceStatus === 'sold_out' ? 'sold_out' : 'unknown', availabilityEvidence: performanceStatus === 'sold_out' ? ['palermo:eventStatus=soldout'] : [], issues, comedy, category: item.category ?? null, evidence: { sourceDate: item.date, sourceTime: item.time, artists: Array.isArray(item.newArtists) ? item.newArtists : [], listingPrice: Number.isSafeInteger(item.price) ? item.price : null, listingAvailability: typeof item.ticketsAvailable === 'boolean' ? item.ticketsAvailable : null, ticketLinks: links.map(x => ({ url: x.url, price: Number.isSafeInteger(x.price) ? x.price : null })) }, observedAt };
}
