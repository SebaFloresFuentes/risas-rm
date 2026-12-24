import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const base=process.env.NEXT_PUBLIC_SUPABASE_URL, apiKey=process.env.SUPABASE_PUBLISHABLE_KEY,email=process.env.SUPABASE_VERIFIER_EMAIL,password=process.env.SUPABASE_VERIFIER_PASSWORD,inventory=process.env.RADARRISAS_SYNTHETIC_INVENTORY;
if(base!=='https://stckxqupsgcaifpwpshv.supabase.co' || process.env.RADARRISAS_EXPECTED_SUPABASE_PROJECT!=='stckxqupsgcaifpwpshv' || process.env.RADARRISAS_SYNTHETIC_VERIFICATION_TEST!=='true' || !apiKey || !email || !password || process.env.SUPABASE_AUTOMATION_EMAIL || process.env.SUPABASE_AUTOMATION_PASSWORD || process.env.SUPABASE_SERVICE_ROLE_KEY || !/^\/tmp\/radarrisas-motor-synthetic-[A-Za-z0-9]+\/inventory\.json$/.test(inventory ?? ''))throw new Error('Destino, credenciales o inventario inválidos');
const state=JSON.parse(await readFile(inventory,'utf8'));
if(state.project!=='stckxqupsgcaifpwpshv' || state.label!=='SYNTHETIC_STAGING_NEVER_PRODUCTION' || state.fixtures.length!==2)throw new Error('Inventario inesperado');
async function post(path,body,token){const r=await fetch(`${base}${path}`,{method:'POST',redirect:'error',headers:{apikey:apiKey,'content-type':'application/json',...(token?{authorization:`Bearer ${token}`}:{})},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});return {status:r.status,data:await r.json()};}
const session=await post('/auth/v1/token?grant_type=password',{email,password});
if(session.status!==200 || !session.data.access_token)throw new Error('Autenticación rechazada');
const token=session.data.access_token,claims=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString('utf8'));
if(claims.role!=='radarrisas_verifier' || claims.sub!=='d0c13514-ed46-4c6d-bd33-4432271e2c75')throw new Error('Identidad incorrecta');
const hybrid=state.fixtures.find(f=>f.mode==='HYBRID')?.candidateId, extended=state.fixtures.find(f=>f.mode==='EXTENDED')?.candidateId;
if(!hybrid || !extended)throw new Error('Faltan fixtures');
const path='/rest/v1/rpc/radarrisas_staging_motor_sandbox_v1';
const inferredVectors=[['inferred_hybrid',hybrid,'published'],['inferred_extended',hybrid,'published'],['inferred_unconfirmed',hybrid,'review','informational_review'],['inferred_no_upcoming',hybrid,'review','informational_review'],['inferred_time_conflict',hybrid,'review','informational_review'],['inferred_manual',hybrid,'blocked','manual_mode']];
const vectors=process.env.RADARRISAS_SANDBOX_INFERRED_ONLY==='true'?inferredVectors:[['hybrid',hybrid,'published'],['extended',extended,'published'],['manual',hybrid,'blocked','manual_mode'],['disabled',hybrid,'blocked','disabled'],['unauthorized',hybrid,'blocked','source_not_authorized'],['expired',hybrid,'review','independent_verification_not_current'],['mismatch',hybrid,'review','independent_verification_not_current'],['missing',hybrid,'review','independent_verification_missing'],['rejected',hybrid,'blocked','candidate_not_pending'],['past',hybrid,'blocked','performance_not_future'],['hidden',hybrid,'blocked','historical_or_duplicate'],['hybrid',extended,'review','year_inferred']].filter(v=>process.env.RADARRISAS_SANDBOX_CONFIRMED_ONLY!=='true' || v[1]===hybrid);
for(const [scenario,id,status,reason] of vectors){const r=await post(path,{p_candidate_id:id,p_scenario:scenario},token);if(r.status!==200)throw new Error(`Fixture ${scenario}: HTTP ${r.status}`);assert.equal(r.data.status,status,scenario);if(reason)assert.ok(r.data.reasons.includes(reason),scenario);}
const idempotent=await post(path,{p_candidate_id:hybrid,p_scenario:'idempotent'},token);assert.equal(idempotent.status,200);assert.equal(idempotent.data.first.status,'published');assert.equal(idempotent.data.second.idempotent,true);assert.equal(idempotent.data.first.event_id,idempotent.data.second.event_id);
const rejected=await post(path,{p_candidate_id:'00000000-0000-0000-0000-000000000000',p_scenario:'hybrid'},token);assert.ok(rejected.status>=400 && rejected.status<500);
const anon=await post(path,{p_candidate_id:hybrid,p_scenario:'hybrid'},null);assert.ok(anon.status>=400 && anon.status<500);
console.log(JSON.stringify({project:'stckxqupsgcaifpwpshv',cases:vectors.length,idempotence:true,nonFixtureRejected:true,anonymousRejected:true,persistedPublication:false}));
