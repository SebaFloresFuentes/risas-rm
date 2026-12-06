import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_BULK_SUGGESTIONS, parseSuggestionDecision, resolutionStatus, summarizeResolutions, suggestionsUnavailable } from '../../lib/candidate-suggestions.mjs';
import { MAX_SUGGESTION_BATCH, suggestionWriteGate, validSuggestionPayload } from '../lib/candidate-enrichment.mjs';

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

test('valida la decisión, los identificadores, la nota y el límite del bloque', () => {
  assert.equal(parseSuggestionDecision({ ids: [id(1)], decision: 'approve', note: null, confirmBulk: null }).ok, false);
  assert.equal(parseSuggestionDecision({ ids: [], decision: 'accept', note: null, confirmBulk: null }).ok, false);
  assert.equal(parseSuggestionDecision({ ids: ['x'], decision: 'dismiss', note: null, confirmBulk: null }).ok, false);
  assert.equal(parseSuggestionDecision({ ids: [id(1)], decision: 'dismiss', note: 'x'.repeat(501), confirmBulk: null }).ok, false);
  const many = Array.from({ length: MAX_BULK_SUGGESTIONS + 1 }, (_, i) => id(i + 1));
  assert.equal(parseSuggestionDecision({ ids: many, decision: 'dismiss', note: null, confirmBulk: null }).ok, false);
  const ok = parseSuggestionDecision({ ids: [id(1), id(1).toUpperCase()], decision: 'dismiss', note: '  revisado  ', confirmBulk: null });
  assert.deepEqual(ok, { ok: true, ids: [id(1)], decision: 'dismiss', note: 'revisado' });
});

test('aceptar en bloque exige confirmación explícita; descartar en bloque no', () => {
  assert.equal(parseSuggestionDecision({ ids: [id(1), id(2)], decision: 'accept', note: '', confirmBulk: null }).ok, false);
  assert.equal(parseSuggestionDecision({ ids: [id(1), id(2)], decision: 'accept', note: '', confirmBulk: 'on' }).ok, true);
  assert.equal(parseSuggestionDecision({ ids: [id(1)], decision: 'accept', note: '', confirmBulk: null }).ok, true);
  assert.equal(parseSuggestionDecision({ ids: [id(1), id(2)], decision: 'dismiss', note: '', confirmBulk: null }).ok, true);
});

test('traduce las respuestas de la RPC sin inventar éxito', () => {
  assert.equal(resolutionStatus({ status: 'accepted' }, null), 'accepted');
  assert.equal(resolutionStatus({ status: 'superseded_by_editorial_change' }, null), 'superseded_by_editorial_change');
  assert.equal(resolutionStatus({ status: 'otra_cosa' }, null), 'error');
  assert.equal(resolutionStatus(null, null), 'error');
  assert.equal(resolutionStatus({ status: 'error' }, null), 'error');
  assert.equal(resolutionStatus(null, { code: '42501' }), 'permission');
  assert.equal(resolutionStatus({ status: 'accepted' }, { code: '57014' }), 'error');
});

test('el resumen distingue superadas y no confirmadas, incluidas las no enviadas', () => {
  const r = summarizeResolutions([{ id: id(1), status: 'accepted' }, { id: id(2), status: 'superseded_by_editorial_change' }, { id: id(3), status: 'error' }], 5);
  assert.equal(r.ok, false);
  assert.match(r.message, /1 aceptada/);
  assert.match(r.message, /1 superada sin cambios/);
  assert.match(r.message, /3 sin confirmar/);
  assert.equal(summarizeResolutions([{ id: id(1), status: 'dismissed' }], 1).ok, true);
});

test('detecta un entorno sin la migración', () => {
  assert.equal(suggestionsUnavailable({ code: 'PGRST205' }), true);
  assert.equal(suggestionsUnavailable({ code: '42P01' }), true);
  assert.equal(suggestionsUnavailable({ code: '42501' }), false);
  assert.equal(suggestionsUnavailable(null), false);
});

test('el envío al pipeline falla cerrado salvo con la puerta completa y nunca en producción', () => {
  const full = { RADARRISAS_CANDIDATE_SUGGESTIONS: 'true', RADARRISAS_EXPECTED_SUPABASE_PROJECT: 'stckxqupsgcaifpwpshv', RADARRISAS_CANDIDATE_SUGGESTIONS_MAX: '10' };
  assert.deepEqual(suggestionWriteGate({}, true), { write: false, limit: 0, reason: 'flag_off' });
  assert.equal(suggestionWriteGate(full, false).reason, 'writes_disabled');
  assert.equal(suggestionWriteGate({ ...full, RADARRISAS_EXPECTED_SUPABASE_PROJECT: '' }, true).reason, 'project_unknown');
  assert.equal(suggestionWriteGate({ ...full, RADARRISAS_EXPECTED_SUPABASE_PROJECT: 'jfvvawackvodlvhrcndl' }, true).reason, 'production_not_authorized');
  for (const max of [undefined, '0', '-1', '2.5', String(MAX_SUGGESTION_BATCH + 1), 'todo']) {
    assert.equal(suggestionWriteGate({ ...full, RADARRISAS_CANDIDATE_SUGGESTIONS_MAX: max }, true).reason, 'limit_required');
  }
  assert.deepEqual(suggestionWriteGate(full, true), { write: true, limit: 10, reason: 'enabled' });
});

test('solo se envían cargas con la forma que acepta la RPC', () => {
  const base = { source_namespace: 'palermo', source_id: '42', event_date: '2026-12-10', event_time: '21:00', evidence_status: 'confirmed', field: 'comedian', value: 'Angelo Soul', provenance: 'source_structured_artists' };
  assert.equal(validSuggestionPayload(base), true);
  assert.equal(validSuggestionPayload({ ...base, evidence_status: 'inferred' }), false);
  assert.equal(validSuggestionPayload({ ...base, field: 'review_status' }), false);
  assert.equal(validSuggestionPayload({ ...base, field: 'show', value: 'Stand-up comedy' }), false);
  assert.equal(validSuggestionPayload({ ...base, value: ' Angelo Soul' }), false);
  assert.equal(validSuggestionPayload({ ...base, field: 'ticket_url', value: 'http://x.cl' }), false);
  assert.equal(validSuggestionPayload({ ...base, source_url: 'javascript:alert(1)' }), false);
  assert.equal(validSuggestionPayload({ ...base, event_time: undefined }), false);
  assert.equal(validSuggestionPayload({ ...base, discovery_key: 'k' }), false);
  const { source_namespace, source_id, ...rest } = base;
  assert.equal(validSuggestionPayload({ ...rest, discovery_key: 'url|https://x|2026-12-10|21:00' }), true);
  assert.ok(source_namespace && source_id);
});
