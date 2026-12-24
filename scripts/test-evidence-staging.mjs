import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { callAutomationRpc } from './lib/supabase-automation.mjs';

const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (base !== 'https://stckxqupsgcaifpwpshv.supabase.co' || process.env.RADARRISAS_EXPECTED_SUPABASE_PROJECT !== 'stckxqupsgcaifpwpshv' || process.env.RADARRISAS_WRITE_ENABLED !== 'true') throw new Error('Prueba exclusiva de staging');
const runId = randomUUID();
const payload = { run_id: runId, observed_at: new Date().toISOString(), extractor_version: 'staging-test-v1', source: 'Ticketplus', source_record_id: null, origin_key: `origin:v1:${'a'.repeat(64)}`, performance_key: null, source_url: `https://example.com/staging-evidence/${runId}`, ticket_url: null, normalized_date: null, normalized_time: null, date_status: 'unknown', year_inference_method: null, evidence: { fields: { title: { status: 'unknown', value: null, provenance: 'synthetic_staging_test' } }, conflicts: [] } };
await callAutomationRpc('radarrisas_classify_candidate_history_v2', { p_candidate: { source_url: payload.source_url } });
const call = () => callAutomationRpc('radarrisas_record_event_evidence_v1', { p_observation: payload });
const results = await Promise.all([call(), call()]);
assert.deepEqual(results.map(x => x.status).sort(), ['existing_observation', 'inserted']);
assert.equal(results[0].id, results[1].id);
await assert.rejects(callAutomationRpc('radarrisas_record_event_evidence_v1', { p_observation: { ...payload, extractor_version: 'conflicting' } }));
const key = process.env.SUPABASE_PUBLISHABLE_KEY;
const anon = await fetch(`${base}/rest/v1/rpc/radarrisas_record_event_evidence_v1`, { method: 'POST', headers: { apikey: key, 'content-type': 'application/json' }, body: JSON.stringify({ p_observation: payload }) });
assert.ok([401, 403, 404].includes(anon.status));
console.log(JSON.stringify({ runId, syntheticObservationId: results[0].id, concurrentIdempotence: true, conflictingPayloadRejected: true, anonymousRejected: true }));
