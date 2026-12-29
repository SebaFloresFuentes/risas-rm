import test from "node:test";
import assert from "node:assert/strict";
import { sanitizeSearch, candidateSearchFilter } from "../../lib/admin-search.mjs";
import { buildEventChanges } from "../../lib/event-admin.mjs";

test("la búsqueda conserva puntos y no admite sintaxis del filtro", () => {
  assert.equal(sanitizeSearch("  Mr.  Feromonas "), "Mr. Feromonas");
  assert.equal(sanitizeSearch('a",id.gt.0(%)\\*_'), "aid.gt.0");
  assert.equal(candidateSearchFilter("Mr. F").split(",")[0], 'comedian.ilike."%Mr. F%"');
});

const original = { comedian: "A", show: "S", venue: "V", venue_address: null, comuna: "Providencia", ticket_url: "https://x.cl/a", image_url: null, event_date: "2027-01-04", event_time: "19:30:00", price_from: 12000, availability_status: "unknown", featured: false };
const form = (over = {}) => {
  const data = new FormData();
  for (const [k, v] of Object.entries({ ...original, ...over })) if (k !== "featured" && v !== null) data.set(k, String(v));
  return data;
};

test("sin cambios no se envía nada", () => assert.deepEqual(buildEventChanges(form(), original).changes, {}));
test("solo viaja lo modificado", () => assert.deepEqual(buildEventChanges(form({ availability_status: "sold_out", price_from: "" }), original).changes, { price_from: null, availability_status: "sold_out" }));
test("rechaza datos inválidos", () => {
  for (const over of [{ venue: "" }, { price_from: "-1" }, { ticket_url: "http://x.cl" }, { availability_status: "no" }]) assert.ok(buildEventChanges(form(over), original).error);
});

test("una función cancelada no se destaca", async () => {
  const { loadHighlights } = await import("../../lib/featured-events.mjs");
  const row = (id, cancelled) => ({ id, cancelled, date: "2030-01-01", time: "20:00" });
  const rows = await loadHighlights(async (featured) => (featured ? [row("a", true)] : [row("a", true), row("b", false)]), new Date("2029-12-31T12:00:00Z"));
  assert.deepEqual(rows.map((r) => r.id), ["b"]);
});
