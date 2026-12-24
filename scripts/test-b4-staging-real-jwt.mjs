import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const project='stckxqupsgcaifpwpshv',base=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_PUBLISHABLE_KEY,email=process.env.SUPABASE_VERIFIER_EMAIL,password=process.env.SUPABASE_VERIFIER_PASSWORD;
if(process.env.RADARRISAS_EXPECTED_SUPABASE_PROJECT!==project || process.env.RADARRISAS_B4_JWT_TEST!=='true' || base!==`https://${project}.supabase.co` || !key || !email || !password || process.env.SUPABASE_SERVICE_ROLE_KEY)throw new Error('Destino o identidad incorrectos');
const check=execFileSync('supabase',['db','query',`--remote=${project}`,'--read-only',"select (select mode='MANUAL' and not enabled and authorized_sources='{}'::jsonb from public.automatic_publishing_config where singleton) closed,exists(select 1 from public.event_candidates where id='3ea64a0f-b361-4fe6-8999-0e7b9794329f' and source_record_id like 'qa-sandbox-%' and editorial_notes like 'SYNTHETIC STAGING FIXTURE%') synthetic"],{encoding:'utf8'});
const state=JSON.parse(check.slice(check.indexOf('{'))).rows[0];
if(!state.closed || !state.synthetic)throw new Error('Configuración o fixture no seguros');
async function post(path,body,token){const response=await fetch(base+path,{method:'POST',redirect:'error',headers:{apikey:key,'content-type':'application/json',...(token?{authorization:`Bearer ${token}`}:{})},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});return {http:response.status,data:await response.json()};}
const login=await post('/auth/v1/token?grant_type=password',{email,password});
if(login.http!==200 || !login.data.access_token)throw new Error('Autenticación fallida');
const token=login.data.access_token,claims=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString('utf8'));
if(claims.role!=='radarrisas_verifier' || claims.sub!=='d0c13514-ed46-4c6d-bd33-4432271e2c75')throw new Error('Identidad verificadora incorrecta');
const runId=randomUUID(),body={p_candidate_id:'3ea64a0f-b361-4fe6-8999-0e7b9794329f',p_run_id:runId};
const first=await post('/rest/v1/rpc/radarrisas_publish_verified_candidate_v1',body,token);
const second=await post('/rest/v1/rpc/radarrisas_publish_verified_candidate_v1',body,token);
if(first.http!==200 || first.data.status!=='blocked' || !first.data.reasons?.includes('disabled') || second.http!==200 || second.data.status!=='blocked' || second.data.idempotent!==true)throw new Error(`Prueba rechazada o incompleta; inspeccionar la auditoría del run ${runId}`);
const anon=await post('/rest/v1/rpc/radarrisas_publish_verified_candidate_v1',body);
if(anon.http<400)throw new Error('La solicitud anónima no fue rechazada');
console.log(JSON.stringify({project,runId,candidateId:body.p_candidate_id,first:first.data.status,reason:'disabled',retryIdempotent:second.data.idempotent,anonymousHttp:anon.http,expectedAuditRows:1}));
