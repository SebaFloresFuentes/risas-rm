import test from 'node:test';
import assert from 'node:assert/strict';
import { auditInferredYear, mentionsDayMonth, mentionsTime } from '../lib/year-inference-audit.mjs';
import { hypothesizeDate } from '../lib/date-hypothesis.mjs';
import { evaluateInformational } from '../lib/informational-eligibility.mjs';

// Ficha pública real de Comedy Pass (ejecución de staging 47689599137).
const event = {
  name: '«PONTE TÚ» PALOMA ELGUETA 8 DE DICIEMBRE 20:00 HRS. HAPPY PEOPLE – SANTIAGO',
  date: { day: 8, month: 12, year: null, date: null }, eventTime: '20:00',
  description: 'llega al Happy People con «Ponte Tú» 🎙️ La cita es el 8 de diciembre a las 20:00 hrs. 📍 en Happy People',
};
const listing = { generatedAt: '2026-12-06T19:11:45Z', coverage: { paginationComplete: true } };
const at = new Date('2026-12-06T19:11:45Z');

test('detecta día, mes y hora escritos de varias formas', () => {
  assert.ok(mentionsDayMonth('8 DE DICIEMBRE 20:00', 8, 12));
  assert.ok(mentionsDayMonth('ALEX ORTIZ 12 DICIEMBRE 22:30', 12, 12));
  assert.ok(!mentionsDayMonth('18 de diciembre', 8, 12));
  assert.ok(mentionsTime('a las 20.00 hrs', '20:00'));
  assert.ok(!mentionsTime('a las 21:00', '20:00'));
});

test('evidencia por función solo para revisión; no emite función próxima ni cambia el estado', () => {
  const copy = structuredClone(event);
  const r = auditInferredYear(copy, listing, at);
  assert.deepEqual(copy, event);
  assert.equal(r.classification, 'evidencia_por_funcion_para_revision');
  assert.equal(r.hypothesis, '2026-12-08');
  assert.equal('active_upcoming_listing' in r, false);
});

test('cartelera vencida, incompleta o sin día y mes queda insuficiente', () => {
  assert.equal(auditInferredYear(event, listing, new Date('2026-12-07T19:12:00Z')).classification, 'evidencia_insuficiente');
  assert.equal(auditInferredYear(event, { ...listing, coverage: { paginationComplete: false } }, at).classification, 'evidencia_insuficiente');
  assert.equal(auditInferredYear({ ...event, description: 'Compra ya tus entradas' }, listing, at).classification, 'evidencia_insuficiente', 'un botón de compra genérico no basta');
});

test('un año mencionado distinto del inferido pide revisión', () => {
  const r = auditInferredYear({ ...event, description: `${event.description} ¡Agrega tu calendario 2027!` }, listing, at);
  assert.equal(r.classification, 'anio_mencionado_distinto_revisar');
});

test('casos límite de la próxima ocurrencia en America/Santiago', () => {
  // La función de hoy que ya empezó no se mueve al año siguiente.
  assert.deepEqual(hypothesizeDate({ day: 6, month: 12, currentListing: true }, new Date('2026-12-07T02:30:00Z')), { date: '2026-12-06', status: 'inferred' });
  // Ayer en Santiago pasa al año siguiente aunque en UTC ya sea otro día.
  assert.deepEqual(hypothesizeDate({ day: 5, month: 12, currentListing: true }, new Date('2026-12-06T02:30:00Z')), { date: '2026-12-05', status: 'inferred' }, '23:30 del 5 en Santiago: aún es hoy');
  assert.deepEqual(hypothesizeDate({ day: 5, month: 12, currentListing: true }, new Date('2026-12-06T15:00:00Z')), { date: '2027-12-05', status: 'inferred' });
  // 29 de febrero sin año bisiesto en el horizonte queda ambiguo.
  assert.equal(hypothesizeDate({ day: 29, month: 2, currentListing: true }, new Date('2026-12-06T15:00:00Z')).status, 'ambiguous');
  // Un año explícito se respeta aunque ya haya pasado.
  assert.deepEqual(hypothesizeDate({ day: 8, month: 12, year: 2025, currentListing: true }, at), { date: '2025-12-08', status: 'confirmed' });
});

test('la etiqueta del método de inferencia no bloquea por sí sola', () => {
  const claim = value => ({ value, status: 'confirmed', provenance: 'fixture_official_listing' });
  const candidate = { id: 't', comedian: 'Una artista', show: 'Un show', event_date: '2027-01-03', event_time: '20:00', venue: 'Palermo Teatro Bar', comuna: 'Providencia' };
  const fields = { title: claim('Un show'), comedy: claim('Stand Up'), venue: claim('Palermo Teatro Bar'), original_time: claim('20:00'), original_date: claim(JSON.stringify({ day: 3, month: 1, year: null })), active_upcoming_listing: { ...claim('specific_upcoming_performance'), evidence: 'Función anunciada el 3 de enero' } };
  const base = { id: 'obs', source: 'Palermo Teatro Bar', source_url: 'https://palermoteatrobar.cl/event/test', normalized_date: '2027-01-03', normalized_time: '20:00', date_status: 'inferred', observed_at: '2026-11-30T20:00:00Z', evidence: { fields, conflicts: [] } };
  const run = observation => evaluateInformational({ candidate, observation, identity: 'source_record', history: 'clear', now: new Date('2026-11-30T21:00:00Z'), mode: 'HYBRID' }).classification;
  assert.equal(run(base), run({ ...base, year_inference_method: 'next_occurrence_america_santiago_review_required' }));
  assert.equal(run({ ...base, year_inference_method: 'next_occurrence_america_santiago_review_required' }), 'eligible');
});
