import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { callAutomationRpc } from './lib/supabase-automation.mjs';
import { assessTemporal, corroborateField } from './lib/evidence-assessment.mjs';

if (process.env.NEXT_PUBLIC_SUPABASE_URL !== 'https://stckxqupsgcaifpwpshv.supabase.co' || process.env.RADARRISAS_EXPECTED_SUPABASE_PROJECT !== 'stckxqupsgcaifpwpshv' || process.env.RADARRISAS_WRITE_ENABLED !== 'true') throw new Error('Prueba exclusiva de staging');
const runId = randomUUID(), ids = [];
for (const [source, host, dateStatus] of [['Comedy Pass','comedypass.online','inferred'],['Ticketplus','ticketplus.cl','confirmed']]) {
  const f = (value, status) => ({ value, status, provenance: 'synthetic_staging_test' });
  const result = await callAutomationRpc('radarrisas_record_event_evidence_v1', { p_observation: { run_id: runId, observed_at: new Date().toISOString(), extractor_version: 'staging-corroboration-test-v1', source, source_record_id: null, origin_key: `origin:v1:${'c'.repeat(64)}`, source_url: `https://${host}/staging-synthetic/${runId}`, normalized_date: '2030-12-11', normalized_time: '20:00', date_status: dateStatus, year_inference_method: dateStatus === 'inferred' ? 'synthetic_test' : null, evidence: { fields: { title: f('PRUEBA STAGING NO PUBLICAR','confirmed'), venue: f('Sala sintética','confirmed') }, conflicts: [] } } });
  ids.push(result.id);
}
const rows = JSON.parse(execFileSync('supabase',['db','query','--remote=stckxqupsgcaifpwpshv','--read-only',`select * from public.event_evidence_observations where run_id='${runId}'`],{ encoding:'utf8',timeout:30000,stdio:['ignore','pipe','pipe'] })).rows;
assert.equal(rows.length,2);
const inferred = rows.find(x => x.date_status === 'inferred'), explicit = rows.find(x => x.date_status === 'confirmed');
assert.equal(assessTemporal(inferred,[explicit]).state, 'inferred_supported');
const evaluation = corroborateField('title', rows.map(x => ({ source: x.source, sourceUrl: x.source_url, assertion: x.evidence.fields.title, performance: { date: x.normalized_date, time: x.normalized_time, dateStatus: x.date_status, title: x.evidence.fields.title.value, venue: x.evidence.fields.venue.value } })));
assert.equal(evaluation.level,'E2');
console.log(JSON.stringify({ runId, syntheticObservationIds: ids, independentSources: true, inferredYearPreserved: true, e2Corroborated: true }));
