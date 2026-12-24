import test from "node:test";
import assert from "node:assert/strict";
import { hypothesizeDate } from "../lib/date-hypothesis.mjs";

test('la próxima ocurrencia no salta un año para ajustar el día de semana', () => {
  const now = new Date('2026-12-01T15:00:00Z');
  for (const [day, month, date] of [[11,12,'2026-12-11'],[31,12,'2026-12-31'],[5,1,'2027-01-05'],[14,2,'2027-02-14'],[20,3,'2027-03-20']]) {
    assert.deepEqual(hypothesizeDate({day,month,currentListing:true}, now), {date,status:'inferred'});
  }
  assert.deepEqual(hypothesizeDate({day:11,month:12,weekday:6,currentListing:true}, now), {date:'2026-12-11',status:'ambiguous',reason:'weekday_conflict'});
});
import { candidateNeedsHistoryCheck } from "../lib/candidate-safety.mjs";

test("año explícito no se recalcula", () => {
  assert.deepEqual(hypothesizeDate({ day: 1, month: 1, year: 2024 }), { date: "2024-01-01", status: "confirmed" });
});
test("una fecha inferida queda bloqueada hasta revisar historial privado", () => {
  assert.equal(candidateNeedsHistoryCheck({ editorial_notes: "Título: X; año inferido, verificar antes de publicar" }), true);
  assert.equal(candidateNeedsHistoryCheck({ editorial_notes: "Año explícito" }), false);
});
test("cambio de año en Santiago permanece inferido", () => {
  assert.deepEqual(hypothesizeDate({ day: 2, month: 1, currentListing: true }, new Date("2026-12-31T23:00:00Z")), { date: "2027-01-02", status: "inferred" });
});
test("sin cartelera vigente o con día incompatible queda ambiguo", () => {
  const now = new Date("2026-11-26T12:00:00Z");
  assert.equal(hypothesizeDate({ day: 2, month: 12 }, now).status, "ambiguous");
  assert.equal(hypothesizeDate({ day: 31, month: 2, currentListing: true }, now).status, "ambiguous");
  assert.equal(hypothesizeDate({ day: 2, month: 12, weekday: 6, currentListing: true }, now).status, "ambiguous");
});
