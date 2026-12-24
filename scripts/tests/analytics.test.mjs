import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  isTrackedPath,
  measurementIdFrom,
  pageViewParams,
  parseConsent,
  showViewParams,
  ticketClickParams,
} from "../../lib/analytics.mjs";

test("solo acepta IDs de medición GA4 con formato válido", () => {
  assert.equal(measurementIdFrom("G-ABC123XYZ"), "G-ABC123XYZ");
  assert.equal(measurementIdFrom(" G-ABC123XYZ "), "G-ABC123XYZ");
  for (const bad of [undefined, "", "UA-1234-1", "G-", "g-abc123", "G-ABC<script>", "GTM-ABCDE"]) {
    assert.equal(measurementIdFrom(bad), null, String(bad));
  }
});

test("el consentimiento solo admite granted o denied", () => {
  assert.equal(parseConsent("granted"), "granted");
  assert.equal(parseConsent("denied"), "denied");
  assert.equal(parseConsent("yes"), null);
  assert.equal(parseConsent(null), null);
});

test("el panel administrativo nunca se mide", () => {
  assert.equal(isTrackedPath("/"), true);
  assert.equal(isTrackedPath("/eventos/abc"), true);
  assert.equal(isTrackedPath("/administracion"), true);
  assert.equal(isTrackedPath("/admin"), false);
  assert.equal(isTrackedPath("/admin/suggestions"), false);
  assert.equal(pageViewParams({ origin: "https://www.radarrisas.cl", pathname: "/admin", title: "x" }), null);
});

test("page_view no incluye la consulta ni el fragmento", () => {
  const params = pageViewParams({ origin: "https://www.radarrisas.cl", pathname: "/eventos/a", title: "Ficha" });
  assert.deepEqual(params, {
    page_path: "/eventos/a",
    page_location: "https://www.radarrisas.cl/eventos/a",
    page_title: "Ficha",
  });
});

test("ticket_click normaliza el proveedor con el helper compartido y no envía la URL", () => {
  const params = ticketClickParams({
    eventId: "e1",
    provider: "ticket plus",
    url: "https://www.ticketplus.cl/events/x?utm_source=a&email=persona@example.com",
    placement: "card",
  });
  assert.deepEqual(params, { event_id: "e1", provider: "Ticketplus", ticket_domain: "ticketplus.cl", placement: "card" });
  assert.ok(!JSON.stringify(params).includes("example.com"));
  assert.ok(!JSON.stringify(params).includes("utm_source"));
});

test("ticket_click usa el dominio si falta el proveedor y rechaza URL no web", () => {
  assert.equal(ticketClickParams({ eventId: "e1", provider: null, url: "https://comedypass.online/p", placement: "event_page" }).provider, "comedypass.online");
  assert.equal(ticketClickParams({ eventId: "e1", provider: "X", url: "javascript:alert(1)", placement: "card" }), null);
  assert.equal(ticketClickParams({ eventId: "", provider: "X", url: "https://a.cl", placement: "card" }), null);
  assert.equal(ticketClickParams({ eventId: "e1", provider: "X", url: "https://a.cl", placement: "otro" }).placement, "other");
});

test("view_show solo lleva datos públicos de la cartelera, recortados", () => {
  const params = showViewParams({ id: "e1", comedian: "A".repeat(150), show: "Show", venue: "Local", ticketUrl: "https://x" });
  assert.equal(params.comedian.length, 100);
  assert.deepEqual(Object.keys(params).sort(), ["comedian", "event_id", "show", "venue"]);
  assert.equal(showViewParams(null), null);
});

test("la integración queda inerte sin ID y fuera de /admin", () => {
  const analytics = readFileSync(new URL("../../components/analytics/Analytics.tsx", import.meta.url), "utf8");
  const consent = readFileSync(new URL("../../components/analytics/consent.ts", import.meta.url), "utf8");
  assert.match(analytics, /if \(!GA_MEASUREMENT_ID \|\| !tracked\) return null;/);
  assert.match(analytics, /\{granted && \(\s*<Script/);
  assert.match(consent, /if \(!GA_MEASUREMENT_ID \|\| readConsent\(\) !== CONSENT_GRANTED\) return false;/);
  assert.match(consent, /ad_storage: CONSENT_DENIED/);
  assert.match(consent, /allow_google_signals: false/);
  assert.doesNotMatch(analytics + consent, /adsbygoogle|pagead2/);
});

test("retirar el consentimiento o entrar en /admin deshabilita gtag por completo", () => {
  const analytics = readFileSync(new URL("../../components/analytics/Analytics.tsx", import.meta.url), "utf8");
  const consent = readFileSync(new URL("../../components/analytics/consent.ts", import.meta.url), "utf8");
  assert.match(consent, /`ga-disable-\$\{GA_MEASUREMENT_ID\}`\] = !enabled/);
  assert.match(analytics, /setCollectionEnabled\(granted && tracked\)/);
  assert.match(consent, /if \(value !== CONSENT_GRANTED\) \{\s*\/\/[^\n]*\n[^\n]*\n\s*setCollectionEnabled\(false\)/);
});

test("page_view y view_show se deduplican por ruta y por ficha", () => {
  const consent = readFileSync(new URL("../../components/analytics/consent.ts", import.meta.url), "utf8");
  assert.match(consent, /if \(path === lastPageView\) return;/);
  assert.match(consent, /if \(id === lastShowView\) return;/);
  assert.match(consent, /send_page_view: false/);
});

test("el ID de prueba nunca apunta a Google; un ID real sí", async () => {
  const { gtagScriptSrc, GA_TEST_MEASUREMENT_ID } = await import("../../lib/analytics.mjs");
  assert.equal(gtagScriptSrc(GA_TEST_MEASUREMENT_ID), "/__ga-test-sin-red.js");
  assert.equal(gtagScriptSrc("G-ABC123XYZ"), "https://www.googletagmanager.com/gtag/js?id=G-ABC123XYZ");
});
