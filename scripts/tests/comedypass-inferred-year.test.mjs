import test from "node:test";
import assert from "node:assert/strict";
import { extractAvailability } from "../lib/availability-extractor.mjs";
import { protectComedyPassPublishedPrice } from "../lib/price-extractor.mjs";
import { decideRestock } from "../lib/restock-policy.mjs";

const now = new Date("2026-12-24T12:00:00-03:00");
const page = (title, ...stocks) => `<div class="elementor-location-single product"><h1>${title}</h1><form class="cart">${stocks.map((s) => `<div class="woocommerce-grouped-product-list-item"><p class="stock">${s}</p></div>`).join("")}</form></div>`;
const title = "PALOMA SALAS 4 DE ENERO 19:30 HRS. COMEDY RESTOBAR";
const read = (html, extra = {}) => extractAvailability(html, { provider: "Comedy Pass", startDate: "2027-01-04T19:30", inferYear: true, now, ...extra });

test("sin año: todas las variantes agotadas en la próxima ocurrencia es sold_out", () => {
  const r = read(page(title, "Sin existencias", "Sin existencias"));
  assert.equal(r.availabilityStatus, "sold_out");
  assert.ok(r.availabilityEvidence.includes("comedypass:year_inferred"));
  assert.equal(protectComedyPassPublishedPrice({ priceFrom: 12000 }, r).priceFrom, 12000);
});
test("sin año: un sector con stock no agota la función", () => {
  assert.equal(read(page(title, "Sin existencias", "Hay existencias")).availabilityStatus, "available");
});
test("sin año y sin permiso explícito sigue unknown (verificador de publicación)", () => {
  assert.equal(read(page(title, "Sin existencias"), { inferYear: false }).availabilityStatus, "unknown");
});
test("sin año: otra fecha, hora, año publicado o dos fechas quedan unknown", () => {
  for (const [t, startDate] of [
    [title, "2028-01-04T19:30"],
    [title, "2027-01-05T19:30"],
    [title, "2027-01-04T21:00"],
    ["X 4 DE ENERO Y 5 DE ENERO 19:30 HRS.", "2027-01-04T19:30"],
    ["X 20 DE DICIEMBRE 19:30 HRS.", "2026-12-20T19:30"],
  ]) assert.equal(read(page(t, "Sin existencias"), { startDate }).availabilityStatus, "unknown", `${t} ${startDate}`);
});
test("un año explícito distinto no se sustituye por el inferido", () => {
  assert.equal(read(page("X 4 DE ENERO DE 2026 19:30 HRS.", "Hay existencias")).availabilityStatus, "unknown");
});
test("con año inferido la reposición exige una segunda verificación", () => {
  const first = read(page(title, "Hay existencias"));
  assert.equal(decideRestock({ previousStatus: "sold_out", first, startDate: "2027-01-04T19:30" }).action, "needs_second_check");
});
