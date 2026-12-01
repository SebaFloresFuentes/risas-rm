import assert from 'node:assert/strict';
import { callAutomationRpc } from './lib/supabase-automation.mjs';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (url !== 'https://stckxqupsgcaifpwpshv.supabase.co' || process.env.RADARRISAS_EXPECTED_SUPABASE_PROJECT !== 'stckxqupsgcaifpwpshv' || process.env.RADARRISAS_WRITE_ENABLED !== 'true') throw new Error('Solo staging con llamadas reales habilitadas localmente');
// Existing explicitly inventoried synthetic candidate; this gate never writes.
const candidate = 'a1729df3-4322-4d81-b0b4-698aaf812e30';
const result = await callAutomationRpc('radarrisas_automatic_publication_gate_v1', { p_candidate_id: candidate });
assert.equal(result.status, 'blocked');
for (const reason of ['disabled','manual_mode','source_not_authorized','server_evidence_verification_not_implemented']) assert.ok(result.reasons.includes(reason));
const anon = await fetch(`${url}/rest/v1/rpc/radarrisas_automatic_publication_gate_v1`, { method:'POST', headers:{apikey:process.env.SUPABASE_PUBLISHABLE_KEY,'content-type':'application/json'}, body:JSON.stringify({p_candidate_id:candidate}) });
assert.ok([401,403,404].includes(anon.status));
await assert.rejects(callAutomationRpc('radarrisas_set_automatic_publishing_config_v1', { p_mode:'HYBRID',p_enabled:true,p_policy_version:'a2-v1',p_sources:{Ticketplus:true} }));
await assert.rejects(callAutomationRpc('radarrisas_record_source_verification_v1', {p:{}}));
await assert.rejects(callAutomationRpc('radarrisas_get_verification_observation_v1', {p_observation_id:'b87c9bdb-f72b-4b36-8f93-80eb4bc7a0ff'}));
console.log(JSON.stringify({syntheticCandidate:candidate,technicalBlocked:true,anonymousRejected:true,technicalCannotChangeConfig:true,ingestionCannotVerify:true}));
