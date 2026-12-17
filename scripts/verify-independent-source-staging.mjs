import { randomUUID, createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { verifySourceObservation } from './lib/independent-source-verifier.mjs';
import { requestBudgetUsage, setRequestBudget } from './lib/independent-source-fetch.mjs';
import { c2SyntheticMode, isExactC2PersistedObservation } from './lib/c2-synthetic.mjs';

const url=process.env.NEXT_PUBLIC_SUPABASE_URL;
const email=process.env.SUPABASE_VERIFIER_EMAIL, password=process.env.SUPABASE_VERIFIER_PASSWORD, apiKey=process.env.SUPABASE_PUBLISHABLE_KEY;
if (url!=='https://stckxqupsgcaifpwpshv.supabase.co' || process.env.RADARRISAS_EXPECTED_SUPABASE_PROJECT!=='stckxqupsgcaifpwpshv') throw new Error('Solo staging');
const expectedSubject=process.env.RADARRISAS_VERIFIER_EXPECTED_SUB;
if (!email || !password || !apiKey || !/^[0-9a-f-]{36}$/i.test(expectedSubject ?? '')) throw new Error('Faltan credenciales exclusivas o identidad esperada del verificador');
if (process.env.SUPABASE_AUTOMATION_EMAIL || process.env.SUPABASE_AUTOMATION_PASSWORD || process.env.SUPABASE_SERVICE_ROLE_KEY) throw new Error('El entorno de verificación contiene credenciales de otra identidad');
const observationId=process.argv[2];
if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(observationId ?? '')) throw new Error('ID de observación inválido');
async function post(path,body,token) {
  const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),15000);
  try {
    const response=await fetch(`${url}${path}`,{method:'POST',redirect:'error',headers:{apikey:apiKey,'content-type':'application/json',...(token?{authorization:`Bearer ${token}`}:{})},body:JSON.stringify(body),signal:controller.signal});
    if (!response.ok) throw new Error(`Solicitud rechazada: HTTP ${response.status}`);
    return await response.json();
  } finally {clearTimeout(timer);}
}
const auth=await post('/auth/v1/token?grant_type=password',{email,password});
const token=auth.access_token;
if (!token) throw new Error('No se obtuvo una sesión de verificador');
const claims=JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8'));
if (claims.role!=='radarrisas_verifier' || claims.sub!==expectedSubject || !Number.isFinite(Number(claims.exp)) || Number(claims.exp)<=Math.floor(Date.now()/1000)+30) throw new Error('El token no corresponde a un verificador activo');
const observation=await post('/rest/v1/rpc/radarrisas_get_verification_observation_v1',{p_observation_id:observationId},token);
// In synthetic mode the verifier refuses any observation other than the exact
// fixture, so a real observation can never be verified on this path.
if (c2SyntheticMode() && !isExactC2PersistedObservation(observation)) throw new Error('Modo sintético C.2: observación fuera de la fixture exacta');
const versionHash=createHash('sha256');
for (const file of ['./verify-independent-source-staging.mjs','./lib/independent-source-verifier.mjs','./lib/independent-source-fetch.mjs','./lib/comedypass-store-api.mjs','./lib/c2-synthetic.mjs','./lib/club-san-miguel.mjs','./lib/palermo.mjs','./lib/event-normalization.mjs','./lib/evidence-assessment.mjs','../data/rm-communes.json','../package-lock.json']) versionHash.update(await readFile(new URL(file,import.meta.url)));
// Presupuesto efectivo de peticiones del lote (lo fija el padre; cada redirección cuenta). Sin él no se limita (uso manual).
if (process.env.RADARRISAS_REQ_CAPS) {
  const caps=JSON.parse(process.env.RADARRISAS_REQ_CAPS), prior=JSON.parse(process.env.RADARRISAS_REQ_USED ?? '{}');
  setRequestBudget({ total:caps.total, perSource:caps.perSource, used:prior.used ?? 0, bySource:prior.bySource ?? {} });
}
const response=await verifySourceObservation(observation);
const verificationRunId=process.env.RADARRISAS_VERIFICATION_RUN_ID ?? randomUUID();
if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(verificationRunId)) throw new Error('Identificador de verificación inválido');
const payload={observation_id:observation.id,run_id:verificationRunId,checked_at:new Date().toISOString(),requested_url:observation.source_url,fetched_url:response.fetchedUrl,verifier_version:`sha256-${versionHash.digest('hex')}`,result:response.result,attributes:response.attributes,conflicts:response.conflicts};
const dryRun=process.env.RADARRISAS_VERIFIER_WRITE_ENABLED!=='true';
let ticketLink='not_attempted';
let yearEvidence='not_attempted';
let verificationId=null;
if (!dryRun) {
  const recorded=await post('/rest/v1/rpc/radarrisas_record_source_verification_v1',{p:payload},token);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(recorded?.id ?? '')) throw new Error('Verificación persistida sin identificador válido');
  verificationId=recorded.id;
  if(process.env.RADARRISAS_VERIFIER_ATTEST_TICKET_LINK==='true' && payload.result==='verified' && response.ticketUrl) {
    const linked=await post('/rest/v1/rpc/radarrisas_record_verified_ticket_link_v1',{p_verification_id:recorded.id,p_ticket_url:response.ticketUrl},token);
    ticketLink=linked.status;
  }
  if(process.env.RADARRISAS_VERIFIER_ATTEST_YEAR==='true' && payload.result==='verified' && response.yearEvidence) {
    const linked=await post('/rest/v1/rpc/radarrisas_record_verified_year_evidence_v1',{p_verification_id:recorded.id,p_method:response.yearEvidence},token);
    yearEvidence=linked.status;
  }
}
// Solo datos públicos de la fuente: alimentan la evidencia individual del lote.
console.log(JSON.stringify({requests:requestBudgetUsage(),observationId,verificationId,result:payload.result,conflicts:payload.conflicts,dryRun,runId:payload.run_id,ticketLink,yearEvidence,checkedAt:payload.checked_at,fetchedUrl:payload.fetched_url,attributes:payload.attributes}));
