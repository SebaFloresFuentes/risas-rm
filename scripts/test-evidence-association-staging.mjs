import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { callAutomationRpc } from './lib/supabase-automation.mjs';

const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (base !== 'https://stckxqupsgcaifpwpshv.supabase.co' || process.env.RADARRISAS_EXPECTED_SUPABASE_PROJECT !== 'stckxqupsgcaifpwpshv' || process.env.RADARRISAS_WRITE_ENABLED !== 'true') throw new Error('Prueba exclusiva de staging');
const run = randomUUID();
const url = `https://example.com/staging-association/${run}`;
const candidate = await callAutomationRpc('radarrisas_ingest_source_candidate_v1', { p_candidate: { source_namespace: 'palermo', source_id: run, source_id_verified: true, original_title: 'PRUEBA STAGING NO PUBLICAR', region_status: 'rm', source_url: url, ticket_url: url, event_date: '2030-12-11', event_time: '20:00', ticket_provider: 'Palermo Teatro Bar' }, p_incomplete: true });
assert.equal(candidate.status, 'inserted');
const observation = await callAutomationRpc('radarrisas_record_event_evidence_v1', { p_observation: { run_id: run, observed_at: new Date().toISOString(), extractor_version: 'staging-association-test-v1', source: 'Palermo Teatro Bar', source_record_id: run, origin_key: `origin:v1:${'b'.repeat(64)}`, source_url: url, normalized_date: '2030-12-11', normalized_time: '20:00', date_status: 'confirmed', evidence: { fields: {}, conflicts: [] } } });
const params = { p_observation_id: observation.id, p_candidate_id: candidate.id };
const results = await Promise.all([callAutomationRpc('radarrisas_link_source_observation_v1', params), callAutomationRpc('radarrisas_link_source_observation_v1', params)]);
assert.deepEqual(results.map(x => x.status).sort(), ['existing', 'inserted']);
await assert.rejects(callAutomationRpc('radarrisas_link_source_observation_v1', { ...params, p_candidate_id: randomUUID() }));
const anon = await fetch(`${base}/rest/v1/rpc/radarrisas_link_source_observation_v1`, { method: 'POST', headers: { apikey: process.env.SUPABASE_PUBLISHABLE_KEY, 'content-type': 'application/json' }, body: JSON.stringify(params) });
assert.ok([401, 403, 404].includes(anon.status));
console.log(JSON.stringify({ syntheticCandidateId: candidate.id, syntheticObservationId: observation.id, runId: run, concurrentIdempotence: true, mismatchedIdentityRejected: true, anonymousRejected: true }));
