import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { legacyDiscoveryKey, transitionAction } from '../lib/source-identity-transition.mjs';

const on = { RADARRISAS_SOURCE_ID_TRANSITION: 'true' };
const candidate = { ticket_provider: 'Comedy Pass', source_product_id: '4512', ticket_url: 'https://comedypass.online/tienda/show/', source_url: 'https://comedypass.online/tienda/show/', event_date: '2026-12-20', event_time: '21:00', source_id_verified: false };

test('apagada por defecto: sin interruptor no cambia la identidad', () => {
  assert.equal(transitionAction(candidate, { env: {} }), null);
  assert.equal(transitionAction(candidate, { env: { RADARRISAS_SOURCE_ID_TRANSITION: '1' } }), null);
});

test('la acción lleva el ID estable y la clave heredada exacta del plan por URL', () => {
  const a = transitionAction(candidate, { env: on });
  assert.equal(a.rpc, 'radarrisas_ingest_source_candidate_v2');
  assert.equal(a.action, 'source_history_check_required');
  assert.deepEqual([a.candidate.source_namespace, a.candidate.source_id, a.candidate.source_id_verified], ['comedy pass', '4512', true]);
  assert.equal(a.candidate.legacy_key, 'url|https://comedypass.online/tienda/show|2026-12-20|21:00');
  assert.match(a.idempotencyKey, /^origin:v1:[0-9a-f]{64}\|performance:v1:[0-9a-f]{64}$/);
  const incomplete = transitionAction({ ...candidate, event_time: null }, { incomplete: true, env: on });
  assert.equal(incomplete.action, 'source_incomplete_history_check_required');
  assert.match(incomplete.candidate.legacy_key, /^incomplete\|[0-9a-f]{64}$/);
  assert.equal(incomplete.candidate.legacy_key, legacyDiscoveryKey({ ...candidate, event_time: null }, { incomplete: true }));
});

test('funciones distintas del mismo producto tienen identidades distintas', () => {
  const a = transitionAction(candidate, { env: on });
  const b = transitionAction({ ...candidate, event_date: '2026-12-27' }, { env: on });
  const c = transitionAction({ ...candidate, event_time: '23:00' }, { env: on });
  assert.equal(new Set([a, b, c].map(x => x.idempotencyKey)).size, 3);
  assert.equal(a.idempotencyKey.split('|')[0], b.idempotencyKey.split('|')[0], 'mismo registro de origen');
});

test('no aplica a otras fuentes, IDs inválidos ni identidades ya verificadas', () => {
  assert.equal(transitionAction({ ...candidate, ticket_provider: 'PuntoTicket' }, { env: on }), null);
  assert.equal(transitionAction({ ...candidate, source_product_id: null }, { env: on }), null);
  assert.equal(transitionAction({ ...candidate, source_product_id: 'a b' }, { env: on }), null);
  assert.equal(transitionAction({ ...candidate, source_id_verified: true }, { env: on }), null);
});

test('la migración de transición es solo local y no está en el conjunto productivo', () => {
  const manifest = readFileSync(new URL('../../supabase/production-migrations.json', import.meta.url), 'utf8');
  assert.equal(manifest.includes('202612070002'), false);
  const sql = readFileSync(new URL('../../supabase/migrations/202612070002_source_identity_transition.sql', import.meta.url), 'utf8');
  assert.match(sql, /grant execute on function public\.radarrisas_ingest_source_candidate_v2\(jsonb, boolean\) to radarrisas_automation;/);
  assert.doesNotMatch(sql, /update public\.event_candidates/i, 'nunca modifica candidatas');
  assert.doesNotMatch(sql, /review_status\s*=/i);
});
