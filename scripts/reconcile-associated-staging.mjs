import { readFile, writeFile, rename } from 'node:fs/promises';
import { reconcileAssociated, reconcileVerifications } from './lib/associated-coordinator.mjs';
import { acquireProcessFileLock } from './lib/process-file-lock.mjs';
import { fileURLToPath } from 'node:url';

// Read-only against the database; modifies only its local protected checkpoint.
const project='stckxqupsgcaifpwpshv', base=process.env.NEXT_PUBLIC_SUPABASE_URL;
const key=process.env.SUPABASE_PUBLISHABLE_KEY, email=process.env.SUPABASE_VERIFIER_EMAIL, password=process.env.SUPABASE_VERIFIER_PASSWORD, subject=process.env.RADARRISAS_VERIFIER_EXPECTED_SUB;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
if(base!==`https://${project}.supabase.co` || process.env.RADARRISAS_EXPECTED_SUPABASE_PROJECT!==project || !key || !email || !password || !uuid.test(subject??'') || process.env.SUPABASE_AUTOMATION_PASSWORD || process.env.SUPABASE_AUTOMATION_EMAIL || process.env.SUPABASE_SERVICE_ROLE_KEY)throw new Error('Destino o identidad no autorizados');
const file=new URL('../data/verifier-pipeline-current.json',import.meta.url),tmp=new URL('../data/verifier-pipeline-current.json.tmp',import.meta.url),lockPath=new URL('../data/verifier-pipeline-current.lock',import.meta.url);
const releaseLock=await acquireProcessFileLock(fileURLToPath(lockPath));
try {
 const state=JSON.parse(await readFile(file,'utf8'));
 if(!uuid.test(state.runId??'') || state.runId!==process.env.RADARRISAS_PIPELINE_RUN_ID || state.writeEnabled!==true || !Array.isArray(state.results) || !Number.isInteger(state.expectedCount) || state.expectedCount<state.results.length)throw new Error('Checkpoint inválido');
 const response=await fetch(`${base}/auth/v1/token?grant_type=password`,{method:'POST',headers:{apikey:key,'content-type':'application/json'},body:JSON.stringify({email,password}),signal:AbortSignal.timeout(15000)});
 const session=await response.json();if(!response.ok || !session.access_token)throw new Error('Autenticación fallida');
 const claims=JSON.parse(Buffer.from(session.access_token.split('.')[1],'base64url'));
 if(claims.role!=='radarrisas_verifier' || claims.sub!==subject || !Number.isFinite(Number(claims.exp)) || claims.exp<=Date.now()/1000+30)throw new Error('Identidad incorrecta');
 const save=async results=>{
  // A recovered verification can still lack its ticket attestation. Keep the
  // batch open until that review is resolved through an authorized path.
  state.results=results;state.complete=results.length===state.expectedCount && results.every(r=>['published','review','blocked','dry_run'].includes(r.status));
  await writeFile(tmp,JSON.stringify(state)+'\n',{mode:0o600});await rename(tmp,file);
 };
 const verified=await reconcileVerifications({results:state.results,save,lookup:async row=>{
  if(!uuid.test(row.observationId??'') || !uuid.test(row.verificationRunId??''))throw new Error('Vínculo inválido');
  const r=await fetch(`${base}/rest/v1/rpc/radarrisas_reconcile_verification_v1`,{method:'POST',headers:{apikey:key,authorization:`Bearer ${session.access_token}`,'content-type':'application/json'},body:JSON.stringify({p_observation_id:row.observationId,p_run_id:row.verificationRunId}),signal:AbortSignal.timeout(15000)});
  if(!r.ok)throw new Error('Consulta fallida');return r.json();
 }});
 const results=await reconcileAssociated({runId:state.runId,results:verified,save,lookup:async row=>{
  if(![row.runId,row.candidateId,row.observationId,row.verificationId].every(v=>uuid.test(v??'')))throw new Error('Vínculo inválido');
  const r=await fetch(`${base}/rest/v1/rpc/radarrisas_reconcile_publication_v1`,{method:'POST',headers:{apikey:key,authorization:`Bearer ${session.access_token}`,'content-type':'application/json'},body:JSON.stringify({p_run_id:row.runId,p_candidate_id:row.candidateId,p_observation_id:row.observationId,p_verification_id:row.verificationId}),signal:AbortSignal.timeout(15000)});
  if(!r.ok)throw new Error('Consulta fallida');return r.json();
 }});
 const unknown=results.filter(r=>['publication_outcome_unknown','verification_outcome_unknown','verification_in_flight','publication_in_flight'].includes(r.status)).length;
 console.log(JSON.stringify({runId:state.runId,confirmed:results.filter(r=>r.reconciled===true).length,verificationReview:results.filter(r=>r.status==='verification_confirmed_review').length,unknown,persistentUncertainty:results.filter(r=>r.persistentUncertainty===true && ['publication_outcome_unknown','verification_outcome_unknown'].includes(r.status)).length}));
 if(unknown)process.exitCode=2;
} finally {await releaseLock();}
