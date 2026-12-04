import { randomUUID } from 'node:crypto';
import { readFile,writeFile } from 'node:fs/promises';

const base=process.env.NEXT_PUBLIC_SUPABASE_URL, apiKey=process.env.SUPABASE_PUBLISHABLE_KEY, email=process.env.SUPABASE_VERIFIER_EMAIL, password=process.env.SUPABASE_VERIFIER_PASSWORD;
const inventory=process.env.RADARRISAS_SYNTHETIC_INVENTORY;
if(base!=='https://stckxqupsgcaifpwpshv.supabase.co' || process.env.RADARRISAS_EXPECTED_SUPABASE_PROJECT!=='stckxqupsgcaifpwpshv' || process.env.RADARRISAS_SYNTHETIC_VERIFICATION_TEST!=='true' || !apiKey || !email || !password || process.env.SUPABASE_AUTOMATION_PASSWORD || process.env.SUPABASE_AUTOMATION_EMAIL || process.env.SUPABASE_SERVICE_ROLE_KEY || !/^\/tmp\/radarrisas-motor-synthetic-[A-Za-z0-9]+\/inventory\.json$/.test(inventory ?? ''))throw new Error('Destino, identidad o inventario incorrecto');
const state=JSON.parse(await readFile(inventory,'utf8'));
if(state.project!=='stckxqupsgcaifpwpshv' || state.label!=='SYNTHETIC_STAGING_NEVER_PRODUCTION' || state.fixtures.length!==2)throw new Error('Inventario inválido');
async function post(path,body,token){const r=await fetch(`${base}${path}`,{method:'POST',redirect:'error',headers:{apikey:apiKey,'content-type':'application/json',...(token?{authorization:`Bearer ${token}`}:{})},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});if(!r.ok)throw new Error(`Solicitud sintética rechazada: HTTP ${r.status}`);return await r.json();}
const session=await post('/auth/v1/token?grant_type=password',{email,password});
const token=session.access_token,claims=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString('utf8'));
if(claims.role!=='radarrisas_verifier' || claims.sub!=='d0c13514-ed46-4c6d-bd33-4432271e2c75')throw new Error('Identidad de verificador no autorizada');
for(const f of state.fixtures){
 if(!f.linked || !f.sourceId?.startsWith('qa-sandbox-') || f.sourceUrl!==`https://ticketplus.cl/events/${f.sourceId}` || !f.title?.startsWith('QA Sandbox '))throw new Error('Fixture no permitido');
 const p={observation_id:f.observationId,run_id:randomUUID(),checked_at:new Date().toISOString(),requested_url:f.sourceUrl,fetched_url:f.sourceUrl,verifier_version:'staging-synthetic-v1',result:'verified',attributes:{title:f.title,venue:'Palermo Teatro Bar',category:'Stand Up',commune:'Providencia',region:'rm',event_date:f.date,event_time:f.time,source_record_id:f.sourceId,evidence_excerpt:'SYNTHETIC STAGING FIXTURE — NEVER TRANSFER TO PRODUCTION'},conflicts:[]};
 const v=await post('/rest/v1/rpc/radarrisas_record_source_verification_v1',{p},token);if(v.status!=='inserted')throw new Error('Verificación sintética no insertada');f.verificationId=v.id;await writeFile(inventory,JSON.stringify(state,null,2)+'\n',{mode:0o600});
 const link=await post('/rest/v1/rpc/radarrisas_record_verified_ticket_link_v1',{p_verification_id:v.id,p_ticket_url:f.sourceUrl},token);if(link.status!=='inserted')throw new Error('Enlace sintético no insertado');f.ticketVerified=true;
 if(f.mode==='EXTENDED' && process.env.RADARRISAS_B3_NO_YEAR_ATTESTATION!=='true'){const y=await post('/rest/v1/rpc/radarrisas_record_verified_year_evidence_v1',{p_verification_id:v.id,p_method:'explicit_year_from_source'},token);if(y.status!=='inserted')throw new Error('Año sintético no atestado');f.yearVerified=true;}
 await writeFile(inventory,JSON.stringify(state,null,2)+'\n',{mode:0o600});
}
console.log(JSON.stringify({fixtures:state.fixtures.map(f=>({mode:f.mode,candidateId:f.candidateId,verificationId:f.verificationId})),synthetic:true}));
