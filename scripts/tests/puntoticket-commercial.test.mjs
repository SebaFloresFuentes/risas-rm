import test from "node:test";
import assert from "node:assert/strict";
import { extractAvailability } from "../lib/availability-extractor.mjs";
import { extractPrice } from "../lib/price-extractor.mjs";

const card = (when, sold, reason) => `<div class="card"><strong v-html="getDiaFuncion('${when}')"></strong><span>{{ getTextoDisponible('${sold}' == 'True', ${reason}) }}</span></div>`;
const page = (...cards) => `<div id="accordion">${cards.join("")}</div>`;
const read = (html, startDate = "2027-01-13T20:00") => extractAvailability(html, { provider: "PuntoTicket", startDate });

test("PuntoTicket: agotado solo para la función exacta", () => {
  const html = page(card("2027-01-13T20:00:00", "True", 1), card("2027-01-14T20:00:00", "False", 0));
  assert.equal(read(html).availabilityStatus, "sold_out");
  assert.equal(read(html, "2027-01-14T20:00").availabilityStatus, "available");
  assert.equal(read(html, "2027-01-15T20:00").availabilityStatus, "unknown");
});
test("PuntoTicket: otros motivos o falta de hora no confirman nada", () => {
  assert.equal(read(page(card("2027-01-13T20:00:00", "True", 2))).availabilityStatus, "unknown");
  assert.equal(extractAvailability(page(card("2027-01-13T20:00:00", "True", 1)), { provider: "PuntoTicket" }).availabilityStatus, "unknown");
});

const ld = (name = "A", url = "https://www.puntoticket.com/evento/a-teatro") => `<script type="application/ld+json">${JSON.stringify({ "@type": "Event", name, startDate: "2027-04-11T20:30:00", url: `${url}?utm=1`, offers: { "@type": "AggregateOffer", lowPrice: 23000, PriceCurrency: "CLP", url } })}</script>`;
const price = (head, url = "https://puntoticket.com/a") => extractPrice(head, url, { provider: "PuntoTicket", startDate: "2027-04-11T20:30" }).priceFrom;
const og = (u) => `<meta property="og:url" content="${u}">`;

test("PuntoTicket: precio en direcciones cortas", () => {
  assert.equal(price(og("https://www.puntoticket.com/a") + ld()), 23000);
});
test("PuntoTicket: sin og:url propio o con varias funciones no usa el alias", () => {
  assert.equal(price(ld()), null);
  assert.equal(price(og("https://www.puntoticket.com/otra") + ld()), null);
  assert.equal(price(og("https://www.puntoticket.com/a") + ld("A") + ld("B", "https://www.puntoticket.com/evento/b")), null);
  assert.equal(price(og("https://www.puntoticket.com/a") + ld("A", "https://otro.cl/evento")), null);
});
