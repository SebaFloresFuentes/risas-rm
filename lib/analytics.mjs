// Analítica del MVP (GA4). Funciones puras, sin acceso al navegador, para
// poder probarlas con node --test. La carga del script y el consentimiento
// viven en components/analytics/.
//
// Reglas (docs/plan-analitica-monetizacion.md):
// - sin ID de medición válido no se carga nada ni se muestra el aviso;
// - nada se envía sin consentimiento explícito;
// - /admin nunca se mide;
// - ningún parámetro lleva datos personales ni URL con parámetros.

import { normalizeProvider } from "../scripts/lib/event-normalization.mjs";

export const CONSENT_STORAGE_KEY = "radarrisas-consent-v1";
export const CONSENT_GRANTED = "granted";
export const CONSENT_DENIED = "denied";

const MEASUREMENT_ID_PATTERN = /^G-[A-Z0-9]{4,20}$/;
const MAX_PARAM_LENGTH = 100;
const PLACEMENTS = new Set(["card", "event_page"]);

/** Devuelve el ID de medición si tiene el formato de GA4; si no, null. */
export function measurementIdFrom(value) {
  const id = String(value ?? "").trim();
  return MEASUREMENT_ID_PATTERN.test(id) ? id : null;
}

/**
 * ID reservado para pruebas manuales en navegador: el script de gtag se pide
 * a una ruta local inexistente (404), así que aunque falle la interceptación
 * del navegador no sale ninguna petición a Google. Los eventos siguen
 * quedando en `window.dataLayer`, que es lo que se inspecciona.
 */
export const GA_TEST_MEASUREMENT_ID = "G-TEST000000";
export function gtagScriptSrc(id) {
  if (id === GA_TEST_MEASUREMENT_ID) return "/__ga-test-sin-red.js";
  return `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
}

/** Interpreta el valor guardado: "granted", "denied" o null (sin decidir). */
export function parseConsent(value) {
  return value === CONSENT_GRANTED || value === CONSENT_DENIED ? value : null;
}

/** Rutas que se pueden medir: todas salvo el panel administrativo. */
export function isTrackedPath(pathname) {
  const path = String(pathname ?? "");
  if (!path.startsWith("/")) return false;
  return !(path === "/admin" || path.startsWith("/admin/"));
}

function clip(value) {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  return text ? text.slice(0, MAX_PARAM_LENGTH) : null;
}

function hostnameFrom(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return parsed.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

function compact(params) {
  return Object.fromEntries(
    Object.entries(params).filter(([, value]) => value !== null && value !== undefined),
  );
}

/** page_view sin consulta ni fragmento: la búsqueda del usuario no se envía. */
export function pageViewParams({ origin, pathname, title }) {
  const path = isTrackedPath(pathname) ? pathname : null;
  if (!path) return null;
  return compact({
    page_path: path,
    page_location: origin ? `${origin}${path}` : null,
    page_title: clip(title),
  });
}

/** Ficha vista: identifica el espectáculo con datos públicos de la cartelera. */
export function showViewParams(event) {
  if (!event?.id) return null;
  return compact({
    event_id: clip(event.id),
    comedian: clip(event.comedian),
    show: clip(event.show),
    venue: clip(event.venue),
  });
}

/**
 * Clic hacia una ticketera. El proveedor se normaliza con el helper
 * compartido; si falta, se usa solo el dominio. Nunca se envía la URL.
 */
export function ticketClickParams({ eventId, provider, url, placement }) {
  const host = hostnameFrom(url);
  if (!eventId || !host) return null;
  return compact({
    event_id: clip(eventId),
    provider: clip(normalizeProvider(provider) ?? host),
    ticket_domain: clip(host),
    placement: PLACEMENTS.has(placement) ? placement : "other",
  });
}
