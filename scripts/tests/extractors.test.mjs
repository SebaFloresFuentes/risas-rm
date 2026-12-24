import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  extractAvailability,
  mergeCommercialObservation,
} from "../lib/availability-extractor.mjs";
import { extractPrice, protectComedyPassPublishedPrice } from "../lib/price-extractor.mjs";
import {
  eventIdentity,
  normalizeEventUrl,
  normalizeProvider,
  santiagoEventInstant,
} from "../lib/event-normalization.mjs";

async function fixture(path) {
  return readFile(new URL(`../fixtures/${path}`, import.meta.url), "utf8");
}

const checkedAt = "2026-11-25T12:00:00.000Z";

test("un sector agotado no agota la función si otro está disponible", async () => {
  const html = await fixture("availability/available-mixed-sectors.html");
  const result = extractAvailability(html, {
    provider: "Ticketplus",
    startDate: "2026-12-10T20:00:00-03:00",
    checkedAt,
  });
  assert.equal(result.availabilityStatus, "available");
});

test("todos los sectores explícitamente agotados confirman sold_out", async () => {
  const html = await fixture("availability/sold-out-all-sectors.html");
  const result = extractAvailability(html, {
    startDate: "2026-12-10T20:00:00-03:00",
    checkedAt,
  });
  assert.equal(result.availabilityStatus, "sold_out");
});

test("un sector agotado y otro estado no reconocido producen unknown", async () => {
  const html = await fixture("availability/sector-sold-out-unknown-rest.html");
  const result = extractAvailability(html, { checkedAt });
  assert.equal(result.availabilityStatus, "unknown");
  assert.equal(result.availabilityVerifiedAt, null);
});

test("limited requiere una indicación explícita", async () => {
  const html = await fixture("availability/limited.html");
  assert.equal(
    extractAvailability(html, { checkedAt }).availabilityStatus,
    "limited"
  );
});

test("Comedy Pass usa evidencia explícita de stock", async () => {
  const html = await fixture("availability/comedypass-in-stock.html");
  assert.equal(
    extractAvailability(html, { provider: "Comedy Pass", checkedAt })
      .availabilityStatus,
    "available"
  );
});

test("Comedy Pass no usa productos relacionados ni stock de un solo sector agotado", () => {
  const wrap = (rows) => `<main class="elementor-location-single product"><h1>Comedia 2 diciembre 2026 20:00 hrs</h1><form class="cart">${rows}</form></main>`;
  const row = (text) => `<div class="woocommerce-grouped-product-list-item"><p class="stock">${text}</p></div>`;
  assert.equal(extractAvailability(wrap(row('Sin existencias') + row('Hay existencias')), { provider: 'Comedy Pass' }).availabilityStatus, 'available');
  assert.equal(extractAvailability(wrap(row('Sin existencias') + row('Sin existencias')), { provider: 'Comedy Pass' }).availabilityStatus, 'sold_out');
  assert.equal(extractAvailability(wrap(row('Sin existencias') + row('Estado no informado')), { provider: 'Comedy Pass' }).availabilityStatus, 'unknown');
  assert.equal(extractAvailability('<div class="related"><p class="stock">Hay existencias</p></div>', { provider: 'Comedy Pass' }).availabilityStatus, 'unknown');
  assert.equal(extractAvailability('<main class="elementor-location-single product"><h1>Comedia 2 diciembre</h1><form class="cart"><p class="stock">Hay existencias</p></form></main>', { provider: 'Comedy Pass' }).availabilityStatus, 'unknown');
});

test("Comedy Pass exige stock visible, función coincidente y últimas entradas explícitas", () => {
  const wrap = (stock) => `<main class="elementor-location-single product"><h1>Comedia 2 diciembre 2026 20:00 hrs</h1><div>${stock}<form class="cart"><button>Comprar</button></form></div></main>`;
  const options = { provider: 'Comedy Pass', startDate: '2026-12-02T20:00' };
  assert.equal(extractAvailability(wrap('<p class="stock">Últimas entradas</p>'), options).availabilityStatus, 'limited');
  assert.equal(extractAvailability(wrap('<p class="stock" hidden>Hay existencias</p>'), options).availabilityStatus, 'unknown');
  assert.equal(extractAvailability(wrap('<div style="display: none"><p class="stock">Hay existencias</p></div>'), options).availabilityStatus, 'unknown');
  assert.equal(extractAvailability('<main class="elementor-location-single product"><h1>Comedia 2 diciembre 2026 20:00 hrs</h1><div><p class="stock">Hay existencias</p><form class="cart"><button disabled>Comprar</button></form></div></main>', options).availabilityStatus, 'unknown');
  assert.equal(extractAvailability(wrap('<p class="stock">Hay existencias</p><p class="stock">Sin existencias</p>'), options).availabilityStatus, 'unknown');
  assert.equal(extractAvailability(wrap(''), options).availabilityStatus, 'unknown');
  assert.equal(extractAvailability(wrap('<p class="stock">Hay existencias</p>'), { ...options, startDate: '2026-12-02T22:00' }).availabilityStatus, 'unknown');
  assert.equal(extractAvailability('<html><h1>Error 503</h1><button>Comprar</button></html>', options).availabilityStatus, 'unknown');
});

test("funciones que comparten URL se seleccionan por fecha y hora", async () => {
  const html = await fixture("availability/two-performances.html");
  const first = extractAvailability(html, {
    startDate: "2026-12-10T20:00:00-03:00",
    checkedAt,
  });
  const second = extractAvailability(html, {
    startDate: "2026-12-11T20:00:00-03:00",
    checkedAt,
  });
  assert.equal(first.availabilityStatus, "sold_out");
  assert.equal(second.availabilityStatus, "available");
  assert.equal(
    extractPrice(html, "https://ticket.example/shared", {
      startDate: "2026-12-11T20:00:00-03:00",
    }).priceFrom,
    12000
  );
});

test("un fallo temporal conserva el último estado y precio confirmados", () => {
  const merged = mergeCommercialObservation(
    {
      priceFrom: 15000,
      priceCurrency: "CLP",
      availabilityStatus: "available",
      availabilityVerifiedAt: "2026-11-24T12:00:00.000Z",
      availabilityEvidence: ["json_ld:instock"],
    },
    {
      priceFrom: null,
      availabilityStatus: "unknown",
      availabilityCheckedAt: checkedAt,
    }
  );
  assert.equal(merged.priceFrom, 15000);
  assert.equal(merged.availabilityStatus, "available");
  assert.equal(merged.availabilityStale, true);
});

test("detecta reposición después de sold_out", () => {
  const merged = mergeCommercialObservation(
    { availabilityStatus: "sold_out" },
    {
      availabilityStatus: "available",
      availabilityCheckedAt: checkedAt,
      availabilityVerifiedAt: checkedAt,
    }
  );
  assert.equal(merged.availabilityTransition, "restocked");
});

test("Comedy Pass solo acepta un precio CLP visible y verificable", async () => {
  const html = await fixture("prices/comedypass-visible-clp.html");
  const result = extractPrice(html, "https://comedypass.online/tienda/demo", {
    provider: "Comedy Pass",
  });
  assert.equal(result.priceFrom, 12000);
  assert.equal(result.priceCurrency, "CLP");
  assert.equal(result.priceMethod, "provider_html");
});

test("Comedy Pass lee el precio Elementor sin usar productos relacionados", () => {
  const html = '<main class="elementor-location-single product"><div class="elementor-widget-woocommerce-product-price"><p class="price">$12.000</p></div><section class="related"><div class="elementor-widget-woocommerce-product-price"><p class="price">$2.000</p></div></section></main>';
  const result = extractPrice(html, "https://comedypass.online/tienda/demo/", { provider: "Comedy Pass" });
  assert.equal(result.priceFrom, 12000);
});

test("precio publicado se conserva sin actualizar si la función no está verificada", () => {
  const price = { priceFrom: 12000, priceCurrency: 'CLP' };
  const observed = protectComedyPassPublishedPrice(price, { availabilityEvidence: ['comedypass:year_unverified'] });
  assert.equal(observed.priceFrom, null);
  assert.equal(mergeCommercialObservation({ priceFrom: 15000 }, observed).priceFrom, 15000);
  assert.equal(protectComedyPassPublishedPrice(price, { availabilityEvidence: ['comedypass:performance_matched'] }).priceFrom, 12000);
});

test("normalización conserva funciones distintas y elimina tracking", () => {
  assert.equal(normalizeProvider("TicketPlus"), "Ticketplus");
  assert.equal(
    normalizeEventUrl("https://www.ticketplus.cl/events/demo/?utm_source=x#buy"),
    "https://ticketplus.cl/events/demo"
  );
  assert.notEqual(
    eventIdentity({
      ticket_url: "https://ticketplus.cl/events/shared",
      event_date: "2026-12-10",
      event_time: "20:00",
    }),
    eventIdentity({
      ticket_url: "https://ticketplus.cl/events/shared",
      event_date: "2026-12-11",
      event_time: "20:00",
    })
  );
});

test("fechas de funciones se interpretan en America/Santiago", () => {
  assert.equal(
    santiagoEventInstant("2026-12-10", "20:00")?.toISOString(),
    "2026-12-10T23:00:00.000Z"
  );
  assert.equal(
    santiagoEventInstant("2026-07-10", "20:00")?.toISOString(),
    "2026-07-11T00:00:00.000Z"
  );
});
