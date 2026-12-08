"use client";

// Estado del consentimiento y envío de eventos a GA4 en el navegador.
// Sin ID de medición o sin consentimiento, todas las funciones son inertes.

import {
  CONSENT_DENIED,
  CONSENT_GRANTED,
  CONSENT_STORAGE_KEY,
  measurementIdFrom,
  parseConsent,
} from "@/lib/analytics.mjs";

type Consent = "granted" | "denied" | null;
type GtagArgs = [string, ...unknown[]];

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: GtagArgs) => void;
  }
}

export const GA_MEASUREMENT_ID: string | null = measurementIdFrom(
  process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID,
);

const CHANGE_EVENT = "radarrisas-consent-change";

export function readConsent(): Consent {
  try {
    return parseConsent(window.localStorage.getItem(CONSENT_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function subscribeConsent(onChange: () => void) {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function deleteAnalyticsCookies() {
  const host = window.location.hostname;
  const domains = ["", host, `.${host.replace(/^www\./, "")}`];
  document.cookie
    .split(";")
    .map((cookie) => cookie.split("=")[0].trim())
    .filter((name) => name === "_ga" || name.startsWith("_ga_"))
    .forEach((name) => {
      domains.forEach((domain) => {
        document.cookie = `${name}=; Max-Age=0; path=/${domain ? `; domain=${domain}` : ""}`;
      });
    });
}

export function saveConsent(value: Consent) {
  try {
    if (value === null) window.localStorage.removeItem(CONSENT_STORAGE_KEY);
    else window.localStorage.setItem(CONSENT_STORAGE_KEY, value);
  } catch {
    // Sin almacenamiento disponible, la elección dura solo esta página.
  }
  if (value !== CONSENT_GRANTED) {
    // Opt-out oficial de gtag: detiene también los envíos automáticos y los
    // pings sin cookies del modo de consentimiento avanzado.
    setCollectionEnabled(false);
    window.gtag?.("consent", "update", { analytics_storage: "denied" });
    deleteAnalyticsCookies();
    lastPageView = null;
    lastShowView = null;
    grantApplied = false;
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

let configured = false;
let lastPageView: string | null = null;
let lastShowView: string | null = null;
let lastPageTitle: string | null = null;
let grantApplied = false;

/** Título enviado en la última page_view (para esperar al título nuevo). */
export function previousPageTitle() {
  return lastPageTitle;
}

/** `window["ga-disable-<ID>"]`: con true, gtag.js no envía ningún hit. */
export function setCollectionEnabled(enabled: boolean) {
  if (!GA_MEASUREMENT_ID) return;
  (window as unknown as Record<string, boolean>)[`ga-disable-${GA_MEASUREMENT_ID}`] = !enabled;
}

/** Prepara gtag (cola de dataLayer) una sola vez, tras el consentimiento. */
export function ensureGtag() {
  if (!GA_MEASUREMENT_ID || readConsent() !== CONSENT_GRANTED) return false;
  window.dataLayer = window.dataLayer || [];
  if (!window.gtag) {
    window.gtag = function gtag() {
      // gtag.js exige el objeto arguments, no un arreglo.
      // eslint-disable-next-line prefer-rest-params
      window.dataLayer!.push(arguments);
    };
  }
  if (!configured) {
    window.gtag("consent", "default", {
      ad_storage: CONSENT_DENIED,
      ad_user_data: CONSENT_DENIED,
      ad_personalization: CONSENT_DENIED,
      analytics_storage: CONSENT_GRANTED,
    });
    window.gtag("js", new Date());
    window.gtag("config", GA_MEASUREMENT_ID, {
      send_page_view: false,
      // Sin consulta ni fragmento en ningún hit (la búsqueda no se envía).
      page_location: `${window.location.origin}${window.location.pathname}`,
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
    });
    configured = true;
  }
  if (!grantApplied) {
    window.gtag("consent", "update", { analytics_storage: CONSENT_GRANTED });
    grantApplied = true;
  }
  return true;
}

export function trackEvent(name: string, params: Record<string, unknown> | null) {
  if (!params || !ensureGtag()) return;
  window.gtag!("event", name, params);
}

/**
 * Una sola page_view por ruta: evita duplicados por el doble montaje de
 * desarrollo y por renders repetidos. El contexto de página (sin consulta)
 * se fija antes para que los demás eventos no lleven la URL completa.
 */
export function trackPageView(params: Record<string, unknown> | null) {
  if (!params || !ensureGtag()) return;
  const path = String(params.page_path);
  if (path === lastPageView) return;
  lastPageView = path;
  lastPageTitle = (params.page_title as string | undefined) ?? null;
  window.gtag!("set", {
    page_location: params.page_location,
    page_path: params.page_path,
    page_title: params.page_title,
  });
  window.gtag!("event", "page_view", params);
}

/** Una sola view_show por ficha visitada (no por cada render). */
export function trackShowView(params: Record<string, unknown> | null) {
  if (!params) return;
  const id = String(params.event_id);
  if (id === lastShowView) return;
  if (readConsent() !== CONSENT_GRANTED) return;
  lastShowView = id;
  trackEvent("view_show", params);
}
