import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolveCatalogueVenue } from "../lib/venue-region.mjs";
import { scheduleConflict } from "../lib/schedule-conflict.mjs";

const { entries } = JSON.parse(readFileSync(new URL("../../data/venue-catalogue.json", import.meta.url), "utf8"));
const resolve = (event) => resolveCatalogueVenue(event, entries)?.id ?? null;

test("recupera funciones de la RM sin dirección por el recinto del catálogo", () => {
  assert.equal(resolve({ venue: "Comedy Restobar", name: "PALOMA SALAS 11 DE ENERO 19:30 HRS." }), "comedy-restobar");
  assert.equal(resolve({ name: "CHIQUI AGUAYO 14 DE ENERO 19:00 HRS. CLUB DE SAN MIGUEL" }), "club-san-miguel");
});
test("no inventa recinto: desconocido, con dirección, o dos posibles", () => {
  assert.equal(resolve({ name: "X 29 DE ENERO – GOOD RESTAURANTE" }), null);
  assert.equal(resolve({ venue: "Comedy Restobar", address: "4 Norte 837, Talca" }), null);
  assert.equal(resolve({ name: "X EN CLUB SAN MIGUEL Y COMEDY RESTOBAR" }), null);
});
test("detecta la contradicción observada en el lanzamiento", () => {
  assert.match(scheduleConflict("IVAN ARENAS 26 DE DICIEMBRE 20:00 HRS.", "La cita es el 26 de Diciembre a las 22:00 hrs."), /20:00, texto 26 de diciembre 22:00/);
});
test("no marca coincidencias, horas sueltas ni textos sin fecha", () => {
  const title = "X 26 DE DICIEMBRE 20:00 HRS.";
  assert.equal(scheduleConflict(title, "26 de diciembre a las 20:00"), null);
  assert.equal(scheduleConflict(title, "Puertas a las 19:00"), null);
  assert.equal(scheduleConflict(title, ""), null);
});
