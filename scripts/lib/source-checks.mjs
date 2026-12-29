// Estados de función (cancelada, agotada, vigente) y destino de los enlaces de venta, para la sombra.
import { normalizeDate, normalizeTime, normalizeEventUrl } from './event-normalization.mjs';
import { applyVenueCatalogue } from './venue-catalogue.mjs';
import { VENUES } from './evidence-assessment.mjs';
import { trustedDomain, checkRedirects } from './trusted-sources.mjs';
import { runPacedPool } from './paced-pool.mjs';

// Solo afirmaciones explícitas: una disponibilidad desconocida no se envía ni pisa lo anterior.
export function performanceStatuses(events) {
  const items = new Map();
  for (const event of events ?? []) {
    const status = event.performanceStatus
      ?? (event.availabilityStatus === 'sold_out' ? 'sold_out' : ['available', 'limited'].includes(event.availabilityStatus) ? 'active' : null);
    const date = normalizeDate(event.date);
    // La misma forma de URL que guarda el candidato; si no, no coinciden por ficha.
    const sourceUrl = normalizeEventUrl(event.sourceUrl ?? event.url);
    if (!['cancelled', 'sold_out', 'active'].includes(status) || !date || !sourceUrl) continue;
    const item = { source: event.source, source_url: sourceUrl, event_date: date, event_time: normalizeTime(event.time), venue: applyVenueCatalogue({ venue: event.venue ?? null, address: event.address ?? null, commune: null }, VENUES).venue, status };
    if (item.event_time) items.set(`${item.source}|${sourceUrl}|${date}|${item.event_time}`, item);
  }
  return [...items.values()];
}

export async function redirectChecks(urls, { check = checkRedirects, deadline = Date.now() + 90000 } = {}) {
  const pending = [...new Set(urls)].filter((url) => trustedDomain(url)?.checkRedirects);
  const links = [];
  await runPacedPool(pending, async (url) => {
    const { ok, finalUrl, reason } = await check(url);
    if (ok !== null) links.push({ ticket_url: url, ok, final_url: finalUrl });
    else console.warn(`Destino sin comprobar (${new URL(url).hostname}): ${reason ?? 'sin respuesta'}`);
  }, { concurrency: 2, minIntervalMs: 300, deadline });
  return links;
}
