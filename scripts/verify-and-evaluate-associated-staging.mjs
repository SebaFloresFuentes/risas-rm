import { readFile, writeFile, rename } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { coordinateAssociated, resumeAssociated, recoverLostCheckpoint } from './lib/associated-coordinator.mjs';
import { acquireProcessFileLock } from './lib/process-file-lock.mjs';
import { c2SyntheticMode } from './lib/c2-synthetic.mjs';
import { fileURLToPath } from 'node:url';

// The isolated adapter validates a local Docker socket, a disposable test
// container and its unique label before it can invoke any database operation.
// It is intentionally separate from the staging authorization path.
if(process.argv[2]==='--isolated-local') {
  await import('./tests/fixtures/c2-local-operational-adapter.mjs');
  process.exit(0);
}

// This coordinator is staging-only and disabled by default. The verifier and
// publishing RPC independently reload persisted observations and policy.
const project='stckxqupsgcaifpwpshv', url=process.env.NEXT_PUBLIC_SUPABASE_URL;
const email=process.env.SUPABASE_VERIFIER_EMAIL, password=process.env.SUPABASE_VERIFIER_PASSWORD, key=process.env.SUPABASE_PUBLISHABLE_KEY;
const subject=process.env.RADARRISAS_VERIFIER_EXPECTED_SUB;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
if (url!==`https://${project}.supabase.co` || process.env.RADARRISAS_EXPECTED_SUPABASE_PROJECT!==project || !email || !password || !key || !uuid.test(subject??'') || process.env.SUPABASE_AUTOMATION_EMAIL || process.env.SUPABASE_AUTOMATION_PASSWORD || process.env.SUPABASE_SERVICE_ROLE_KEY) throw new Error('Destino o identidad no autorizados');
const input=JSON.parse(await readFile(new URL('../data/evidence-association-current.json',import.meta.url),'utf8'));
if (!uuid.test(input.runId??'') || input.runId!==process.env.RADARRISAS_PIPELINE_RUN_ID || input.complete!==true || input.dryRun!==false || input.errors!==0 || !Array.isArray(input.results)) throw new Error('Asociación incompleta o de otra ejecución');
const pairs=input.results.filter(r=>['inserted','existing'].includes(r.status));
if (pairs.some(r=>!uuid.test(r.observationId??'') || !uuid.test(r.candidateId??'')) || new Set(pairs.map(r=>r.observationId)).size!==pairs.length || new Set(pairs.map(r=>r.candidateId)).size!==pairs.length) throw new Error('Identidades ambiguas');
const enabled=process.env.RADARRISAS_PIPELINE_VERIFIER_WRITE_ENABLED==='true';
// Writes are possible only in the explicit staging synthetic mode. The real
// listing path stays disabled until C.2 is validated end to end; the database
// allowlist, engine configuration and source verification remain the actual
// authorization. Local receipts never authorize anything.
if (enabled && !c2SyntheticMode()) throw new Error('C.2 no está habilitada: falta validar la vinculación persistida y la recuperación integral');
let results=[];
const stateUrl=new URL('../data/verifier-pipeline-current.json',import.meta.url);
const lockUrl=new URL('../data/verifier-pipeline-current.lock',import.meta.url);
const releaseLock=await acquireProcessFileLock(fileURLToPath(lockUrl));
try {
let previous=null;
if (enabled) {
  try {
    const saved=JSON.parse(await readFile(stateUrl,'utf8'));
    if (saved.runId===input.runId) {
      if(saved.writeEnabled!==true || saved.expectedCount!==pairs.length || !Array.isArray(saved.results))throw new Error('Checkpoint incompatible');
      previous=saved;
    }
  } catch (error) { if (error.code!=='ENOENT') throw error; }
}
async function save() {
  const tmp=new URL('../data/verifier-pipeline-current.json.tmp',import.meta.url);
  await writeFile(tmp,JSON.stringify({runId:input.runId,expectedCount:pairs.length,complete:results.length===pairs.length && results.every(r=>['published','review','blocked','dry_run'].includes(r.status)),writeEnabled:enabled,results})+'\n',{mode:0o600});
  await rename(tmp,stateUrl);
}
if (enabled && !previous && process.env.RADARRISAS_RECOVER_LOST_CHECKPOINT!=='true') await save();
const saveState=async current=>{results=current;await save();};
const verify=async pair=>{
  const child=spawnSync(process.execPath,[new URL('./verify-independent-source-staging.mjs',import.meta.url).pathname,pair.observationId],{encoding:'utf8',timeout:60000,maxBuffer:128000,env:{...process.env,RADARRISAS_VERIFIER_WRITE_ENABLED:enabled?'true':'false',RADARRISAS_VERIFIER_ATTEST_TICKET_LINK:enabled?'true':'false',RADARRISAS_VERIFIER_ATTEST_YEAR:'false',...(pair.verificationRunId?{RADARRISAS_VERIFICATION_RUN_ID:pair.verificationRunId}:{})}});
  if (child.status!==0) throw new Error('Error de verificación');
  return JSON.parse(child.stdout);
};
const token=async()=>{
    const auth=await fetch(`${url}/auth/v1/token?grant_type=password`,{method:'POST',headers:{apikey:key,'content-type':'application/json'},body:JSON.stringify({email,password}),signal:AbortSignal.timeout(15000)});
    const session=await auth.json();
    if (!auth.ok || !session.access_token) throw new Error('auth');
    const claims=JSON.parse(Buffer.from(session.access_token.split('.')[1],'base64url'));
    if (claims.role!=='radarrisas_verifier' || claims.sub!==subject || claims.exp<=Date.now()/1000+30) throw new Error('identity');
    return session.access_token;
};
const post=async(name,body)=>{
    const accessToken=await token();
    const response=await fetch(`${url}/rest/v1/rpc/${name}`,{method:'POST',headers:{apikey:key,authorization:`Bearer ${accessToken}`,'content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
    if(!response.ok)throw new Error(`http_${response.status}`);
    return response.json();
};
// Persistent, cross-runner intent: a pair is claimed in the database before
// any request. Recovery lookups are read-only and never resend operations.
const claim=row=>post('radarrisas_claim_verification_v1',{p_pipeline_run_id:row.runId,p_candidate_id:row.candidateId,p_observation_id:row.observationId});
const recoverPublication=row=>post('radarrisas_recover_publication_binding_v1',{p_pipeline_run_id:row.runId,p_candidate_id:row.candidateId,p_observation_id:row.observationId});
const recoverVerification=row=>post('radarrisas_recover_verification_binding_v1',{p_pipeline_run_id:row.runId,p_candidate_id:row.candidateId,p_observation_id:row.observationId});
const publish=async(pair,verification)=>{
    // A timeout is an unknown outcome: never retry publication blindly.
    if (!uuid.test(verification.verificationId ?? '')) throw new Error('verification_id');
    const decision=await post('radarrisas_publish_bound_verification_v1',{p_candidate_id:pair.candidateId,p_observation_id:pair.observationId,p_verification_id:verification.verificationId,p_run_id:input.runId});
    if (!['published','review','blocked'].includes(decision.status)) throw new Error('decision');
    return decision;
};
if(enabled && !previous && process.env.RADARRISAS_RECOVER_LOST_CHECKPOINT==='true') {
  results=await recoverLostCheckpoint({runId:input.runId,pairs,save:saveState,
    lookupPublication:recoverPublication,lookupVerification:recoverVerification});
} else if(previous){
  results=await resumeAssociated({runId:input.runId,pairs,results:previous.results,verify,publish,save:saveState,
    lookupVerification:row=>post('radarrisas_reconcile_verification_v1',{p_observation_id:row.observationId,p_run_id:row.verificationRunId}),
    lookupMissingVerification:row=>post('radarrisas_recover_verification_binding_v1',{p_pipeline_run_id:row.runId,p_candidate_id:row.candidateId,p_observation_id:row.observationId}),
    lookupPublication:row=>post('radarrisas_reconcile_publication_v1',{p_candidate_id:row.candidateId,p_observation_id:row.observationId,p_verification_id:row.verificationId,p_run_id:row.runId}),
    claim,recoverPublication,recoverVerification});
} else results=await coordinateAssociated({pairs,enabled,save:saveState,verify,publish,...(enabled?{claim,runId:input.runId,recoverPublication,recoverVerification}:{})});
console.log(JSON.stringify({runId:input.runId,writeEnabled:enabled,processed:results.length,unknown:results.filter(r=>r.status==='publication_outcome_unknown').length}));
if(results.length!==pairs.length || results.some(r=>!['published','review','blocked','dry_run'].includes(r.status)))process.exitCode=1;
} finally { await releaseLock(); }
