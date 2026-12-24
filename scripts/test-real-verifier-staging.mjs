import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const base=process.env.NEXT_PUBLIC_SUPABASE_URL, apiKey=process.env.SUPABASE_PUBLISHABLE_KEY, email=process.env.SUPABASE_VERIFIER_EMAIL, password=process.env.SUPABASE_VERIFIER_PASSWORD;
if(base!=='https://stckxqupsgcaifpwpshv.supabase.co' || process.env.RADARRISAS_EXPECTED_SUPABASE_PROJECT!=='stckxqupsgcaifpwpshv' || !apiKey || !email || !password || process.env.SUPABASE_AUTOMATION_PASSWORD || process.env.SUPABASE_AUTOMATION_EMAIL || process.env.SUPABASE_SERVICE_ROLE_KEY) throw new Error('Destino o aislamiento incorrecto');
const rows=JSON.parse(execFileSync('supabase',['db','query','--remote=stckxqupsgcaifpwpshv','--read-only',`select observation_id,run_id,checked_at,requested_url,fetched_url,verifier_version,result,attributes,conflicts from public.event_source_verifications where run_id='058a8be4-4a3b-4d79-a986-a3e14e897b3c'`],{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:30000})).rows;
if(rows.length!==1) throw new Error('Verificación de referencia ausente');
async function request(path,body,token) {
  const r=await fetch(`${base}${path}`,{method:'POST',redirect:'error',headers:{apikey:apiKey,'content-type':'application/json',...(token?{authorization:`Bearer ${token}`}:{})},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
  return {status:r.status,data:await r.json()};
}
async function login(){
  const x=await request('/auth/v1/token?grant_type=password',{email,password});
  if(x.status!==200 || !x.data.access_token || !x.data.refresh_token) throw new Error('Autenticación rechazada');
  return x.data;
}
function validate(token){
  const claims=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString('utf8'));
  if(claims.role!=='radarrisas_verifier' || !Number.isFinite(Number(claims.exp)) || claims.exp<=Math.floor(Date.now()/1000)+30) throw new Error('Rol o vigencia incorrectos');
}
const session=await login(); validate(session.access_token);
const refresh=await request('/auth/v1/token?grant_type=refresh_token',{refresh_token:session.refresh_token});
if(refresh.status!==200 || !refresh.data.access_token) throw new Error('Renovación rechazada');
const token=session.access_token,renewed=refresh.data.access_token; validate(renewed);
const rpc='/rest/v1/rpc/radarrisas_record_source_verification_v1', p=rows[0];
const again=await request(rpc,{p},renewed); assert.equal(again.status,200); assert.equal(again.data.status,'existing');
const modified=await request(rpc,{p:{...p,attributes:{...p.attributes,title:'Título manipulado'}}},token); assert.ok(modified.status>=400 && modified.status<500);
const other=await request(rpc,{p:{...p,observation_id:'b87c9bdb-f72b-4b36-8f93-80eb4bc7a0ff'}},token); assert.ok(other.status>=400 && other.status<500);
const expired=await request(rpc,{p:{...p,checked_at:'2020-01-01T00:00:00Z'}},token); assert.ok(expired.status>=400 && expired.status<500);
const ingest=await request('/rest/v1/rpc/radarrisas_record_event_evidence_v1',{p_observation:{}},token); assert.ok(ingest.status>=400 && ingest.status<500);
const settings=await request('/rest/v1/rpc/radarrisas_set_automatic_publishing_config_v1',{p_mode:'HYBRID',p_enabled:true,p_policy_version:'a2-v1',p_sources:{}},token); assert.ok(settings.status>=400 && settings.status<500);
const anon=await request(rpc,{p},null); assert.ok(anon.status>=400 && anon.status<500);
console.log(JSON.stringify({renewal:true,idempotence:true,modifiedRejected:true,otherObservationRejected:true,expiredRejected:true,ingestionRejected:true,configRejected:true,anonymousRejected:true}));
