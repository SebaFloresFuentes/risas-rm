// Catálogo único de enlaces confiables para la publicación automática en sombra. Para sumar uno: agregarlo aquí
// y en una migración nueva de radarrisas_trusted_domains (una prueba exige que coincidan).
export const TRUSTED_DOMAINS = Object.freeze([
  { domain: 'comedypass.online', name: 'Comedy Pass' },
  { domain: 'puntoticket.com', name: 'PuntoTicket' },
  { domain: 'ticketplus.cl', name: 'Ticketplus' },
  { domain: 'passline.com', name: 'Passline' },
  { domain: 'ticketmaster.cl', name: 'Ticketmaster' },
  { domain: 'ticketealo.cl', name: 'Ticketéalo' },
  { domain: 'clubsanmiguel.cl', name: 'Club San Miguel (dominio heredado)' },
  { domain: 'elclubsanmiguel.com', name: 'Club San Miguel' },
  { domain: 'palermoteatrobar.cl', name: 'Palermo Teatro Bar' },
  { domain: 'lacomedia.cl', name: 'La Comedia', subdomains: true, checkRedirects: true },
  { domain: 'comediaticket.cl', name: 'Comediaticket', subdomains: true, checkRedirects: true },
  { domain: 'ticketpro.cl', name: 'Ticketpro', subdomains: true, checkRedirects: true },
]);

// HTTPS, sin credenciales ni puerto. `www.` siempre; otros subdominios solo si el catálogo lo declara.
export function trustedDomain(input) {
  let url;
  try { url = new URL(input); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  return TRUSTED_DOMAINS.find((d) => host === d.domain || host === `www.${d.domain}` || (d.subdomains && host.endsWith(`.${d.domain}`))) ?? null;
}

// Sigue las redirecciones de un enlace de venta. Solo se pide un destino si es confiable.
// `ok: null` = no se pudo comprobar: no es prueba a favor ni en contra.
export async function checkRedirects(input, { fetchImpl = fetch, maxHops = 5, timeoutMs = 10000 } = {}) {
  let url = input;
  for (let hop = 0; hop <= maxHops; hop++) {
    if (!trustedDomain(url)) return { ok: false, finalUrl: url };
    let response;
    try {
      response = await fetchImpl(url, { redirect: 'manual', signal: AbortSignal.timeout(timeoutMs), headers: { 'user-agent': 'RadarRisas-Discovery/1.0' } });
      await response.body?.cancel();
    } catch (error) { return { ok: null, finalUrl: url, reason: error.cause?.code ?? error.name }; }
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) return { ok: null, finalUrl: url, reason: 'redirección sin destino' };
      url = new URL(location, url).href;
      continue;
    }
    return response.status === 200 ? { ok: true, finalUrl: url } : { ok: null, finalUrl: url, reason: `HTTP ${response.status}` };
  }
  return { ok: false, finalUrl: url };
}
