import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const base=process.env.NEXT_PUBLIC_SUPABASE_URL, key=process.env.SUPABASE_PUBLISHABLE_KEY, email=process.env.SUPABASE_VERIFIER_EMAIL, password=process.env.SUPABASE_VERIFIER_PASSWORD;
const file=process.env.RADARRISAS_SYNTHETIC_INVENTORY;
if(base!=='https://stckxqupsgcaifpwpshv.supabase.co' || process.env.RADARRISAS_EXPECTED_SUPABASE_PROJECT!=='stckxqupsgcaifpwpshv' || !key || !email || !password || process.env.SUPABASE_SERVICE_ROLE_KEY || !/^\/tmp\/radarrisas-motor-synthetic-[A-Za-z0-9]+\/inventory\.json$/.test(file??'')) throw new Error('Destino o credenciales inválidos');
const state=JSON.parse(await readFile(file,'utf8'));
if(state.project!=='stckxqupsgcaifpwpshv' || state.label!=='SYNTHETIC_STAGING_NEVER_PRODUCTION' || state.fixtures.length!==2)throw new Error('Inventario incorrecto');
async function post(path,body,token){const r=await fetch(`${base}${path}`,{method:'POST',redirect:'error',headers:{apikey:key,'content-type':'application/json',...(token?{authorization:`Bearer ${token}`}:{})},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});return {status:r.status,data:await r.json()};}
const login=await post('/auth/v1/token?grant_type=password',{email,password});
if(login.status!==200 || !login.data.access_token)throw new Error('Autenticación fallida');
const token=login.data.access_token, claims=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString('utf8'));
if(claims.role!=='radarrisas_verifier' || claims.sub!=='d0c13514-ed46-4c6d-bd33-4432271e2c75')throw new Error('Identidad incorrecta');
const endpoint='/rest/v1/rpc/radarrisas_diagnose_informational_v1', at=new Date().toISOString();let count=0;
for(const fixture of state.fixtures)for(const mode of ['MANUAL','HYBRID','EXTENDED']){
 const r=await post(endpoint,{p_candidate_id:fixture.candidateId,p_mode:mode,p_at:at},token);
 if(r.status!==200)throw new Error(`Diagnóstico rechazado: ${r.status}`);
 assert.ok(['eligible','review','blocked'].includes(r.data.classification));assert.ok(Array.isArray(r.data.reasons));count++;
}
const anon=await post(endpoint,{p_candidate_id:state.fixtures[0].candidateId,p_mode:'HYBRID',p_at:at},null);
if(anon.status<400)throw new Error('Acceso anónimo permitido');
console.log(JSON.stringify({project:state.project,identity:'radarrisas_verifier',syntheticDiagnostics:count,anonymousRejected:true,writeOperations:0}));
