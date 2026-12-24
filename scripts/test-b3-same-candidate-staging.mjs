import { spawn, spawnSync } from 'node:child_process';
import { readFile, writeFile, rename, realpath } from 'node:fs/promises';
import { randomUUID, X509Certificate } from 'node:crypto';

// Staging only. The temporary DB guard fails closed for all non-fixtures.
const project='stckxqupsgcaifpwpshv', base=process.env.NEXT_PUBLIC_SUPABASE_URL, key=process.env.SUPABASE_PUBLISHABLE_KEY;
const adminEmail=process.env.SUPABASE_STAGING_ADMIN_EMAIL,adminPassword=process.env.SUPABASE_STAGING_ADMIN_PASSWORD;
const verifierEmail=process.env.SUPABASE_VERIFIER_EMAIL,verifierPassword=process.env.SUPABASE_VERIFIER_PASSWORD,dbPassword=process.env.RADARRISAS_STAGING_DB_PASSWORD;
const inventoryPath=process.env.RADARRISAS_SYNTHETIC_INVENTORY, artifact=process.env.RADARRISAS_B3_ARTIFACT;
const scenario=process.env.RADARRISAS_B3_SCENARIO??'same-candidate';
const caInput=process.env.RADARRISAS_STAGING_CA_PATH;
if(process.env.RADARRISAS_B3_STAGING!=='true' || process.env.RADARRISAS_EXPECTED_SUPABASE_PROJECT!==project || base!==`https://${project}.supabase.co` || !key || !adminEmail || !adminPassword || !verifierEmail || !verifierPassword || !dbPassword || !caInput?.startsWith('/') || caInput.includes(':') || process.env.SUPABASE_SERVICE_ROLE_KEY || adminEmail===verifierEmail || !['same-candidate','manual-race','duplicate-race','disable','deauthorize','editorial','historical','interruption'].includes(scenario) || !/^\/tmp\/radarrisas-motor-synthetic-[A-Za-z0-9]+\/inventory\.json$/.test(inventoryPath??'') || !artifact?.includes('/RadarRisas/Staging Backups/b3-fixtures-') || !new RegExp(`/${scenario}(?:-[a-z0-9]+)*\\.json$`).test(artifact))throw new Error('Destino, identidades o rutas no autorizadas');
const caPath=await realpath(caInput);
if(caPath.includes(':') || new X509Certificate(await readFile(caPath)).fingerprint256.replaceAll(':','').toLowerCase()!=='807025ad50d4ed219d2c9c7d299c004f824eb00cf7f65afef607d07b72e6cafa')throw new Error('CA de staging no reconocida');
const state=JSON.parse(await readFile(inventoryPath,'utf8'));
if(state.project!==project || state.label!=='SYNTHETIC_STAGING_NEVER_PRODUCTION' || state.fixtures.length!==2 || state.fixtures.some(f=>!/^qa-sandbox-[0-9a-f-]{36}$/.test(f.sourceId) || f.sourceUrl!==`https://ticketplus.cl/events/${f.sourceId}` || !/^[0-9a-f-]{36}$/.test(f.candidateId??'') || !f.ticketVerified))throw new Error('Inventario sintético inválido');
const conn=`host=aws-1-us-west-2.pooler.supabase.com port=5432 user=postgres.${project} dbname=postgres sslmode=verify-full sslrootcert=/run/radarrisas-ca.crt`;
const env={...process.env,PGPASSWORD:dbPassword,PGCONNECT_TIMEOUT:'8'};
const args=['run','--rm','-i','-e','PGPASSWORD','-e','PGCONNECT_TIMEOUT','-v',`${caPath}:/run/radarrisas-ca.crt:ro`,'postgres:17-alpine','psql',conn,'-X','-qAt','-v','ON_ERROR_STOP=1'];
function db(sql){const r=spawnSync('docker',[...args,'-c',sql],{encoding:'utf8',env,timeout:30000,maxBuffer:1024*1024});if(r.status!==0)throw new Error(`Consulta de staging rechazada: ${(r.stderr??'').slice(0,600)}`);return r.stdout.trim();}
async function post(path,body,token,signal=AbortSignal.timeout(40000)){const response=await fetch(`${base}${path}`,{method:'POST',redirect:'error',headers:{apikey:key,'content-type':'application/json',...(token?{authorization:`Bearer ${token}`}:{})},body:JSON.stringify(body),signal});const data=await response.json();return {http:response.status,data};}
async function patchNotes(id,notes,token){const response=await fetch(`${base}/rest/v1/event_candidates?id=eq.${id}`,{method:'PATCH',redirect:'error',headers:{apikey:key,authorization:`Bearer ${token}`,'content-type':'application/json',prefer:'return=representation'},body:JSON.stringify({editorial_notes:notes}),signal:AbortSignal.timeout(40000)});return {http:response.status,data:await response.json()};}
async function login(email,password){const r=await post('/auth/v1/token?grant_type=password',{email,password});if(r.http!==200 || !r.data.access_token)throw new Error('Autenticación de staging fallida');return r.data.access_token;}
const adminToken=await login(adminEmail,adminPassword),verifierToken=await login(verifierEmail,verifierPassword);
const claims=t=>JSON.parse(Buffer.from(t.split('.')[1],'base64url').toString('utf8'));
const admin=claims(adminToken),verifier=claims(verifierToken);
if(admin.role!=='authenticated' || !/^[0-9a-f-]{36}$/.test(admin.sub??'') || verifier.role!=='radarrisas_verifier' || verifier.sub!=='d0c13514-ed46-4c6d-bd33-4432271e2c75' || db(`select exists(select 1 from public.admin_users where user_id='${admin.sub}'::uuid)`) !=='t')throw new Error('Principal de staging incorrecto');
const ids=state.fixtures.map(f=>`'${f.candidateId}'::uuid`).join(',');
const report={project,scenario,startedAt:new Date().toISOString(),fixtures:state.fixtures.map(f=>({id:f.candidateId,mode:f.mode,sourceId:f.sourceId})),runs:[],cleanup:{}};
async function save(){const tmp=artifact+'.tmp';await writeFile(tmp,JSON.stringify(report,null,2)+'\n',{mode:0o600});await rename(tmp,artifact);}
await save();
let guard=false,configured=false;
try{
 if(db("select mode||'|'||enabled::text||'|'||authorized_sources::text from public.automatic_publishing_config where singleton")!=='MANUAL|false|{}')throw new Error('Configuración inicial no está cerrada');
 if(db("select (to_regclass('private.radarrisas_b3_synthetic_allowlist') is null)::text")!=='true')throw new Error('Existe un guard anterior');
 if(db(`select count(*) from public.event_candidates where id in (${ids}) and review_status='pending' and source_namespace='ticketplus' and source_record_id like 'qa-sandbox-%' and editorial_notes like 'SYNTHETIC STAGING FIXTURE%'`)!=='2')throw new Error('Fixtures cambiaron o no están pendientes');
 for(const fixture of state.fixtures){const r=await post('/rest/v1/rpc/radarrisas_diagnose_informational_v1',{p_candidate_id:fixture.candidateId,p_mode:'HYBRID',p_at:new Date().toISOString()},verifierToken);const expected=scenario==='duplicate-race'?['review']:scenario==='historical'?['review','blocked']:['eligible'];if(r.http!==200 || !expected.includes(r.data.classification))throw new Error(`Fixture ${fixture.mode} no cumple ${expected}: ${JSON.stringify(r.data.reasons??[])}`);}
 db(await readFile(new URL('../supabase/tests/database/staging-concurrency-guard.sql',import.meta.url),'utf8'));guard=true;report.guardInstalledAt=new Date().toISOString();await save();
 // An insertion for an unlisted synthetic candidate must fail at the DB layer.
 db(`do $$ begin begin insert into public.events(slug,comedian,show,event_date,event_time,venue,comuna,ticket_provider,ticket_url,source_url,verified) select 'published-'||replace(id::text,'-',''),comedian,show,event_date,event_time,venue,comuna,ticket_provider,ticket_url,source_url,true from public.event_candidates where id='${state.fixtures[0].candidateId}'::uuid; raise exception 'B3 guard bypass'; exception when insufficient_privilege then null; end; end $$;`);
 db(`insert into private.radarrisas_b3_synthetic_allowlist select id,source_record_id,source_url from public.event_candidates where id in (${ids}) and review_status='pending' and source_record_id like 'qa-sandbox-%' and editorial_notes like 'SYNTHETIC STAGING FIXTURE%';`);
 if(db('select count(*) from private.radarrisas_b3_synthetic_allowlist')!=='2')throw new Error('Inventario de guardia incompleto');
 const enable=await post('/rest/v1/rpc/radarrisas_set_automatic_publishing_config_v1',{p_mode:'HYBRID',p_enabled:true,p_policy_version:'a2-v1',p_sources:{Ticketplus:true}},adminToken);
 if(enable.http!==200)throw new Error(`No se pudo configurar el entorno aislado: ${enable.http}`);configured=true;report.configuredAt=new Date().toISOString();await save();
 for(const fixture of scenario==='duplicate-race'?[state.fixtures[0]]:state.fixtures){
  const automaticCandidate=scenario==='duplicate-race'?state.fixtures[1].candidateId:fixture.candidateId;
  if(['disable','deauthorize'].includes(scenario)){const on=await post('/rest/v1/rpc/radarrisas_set_automatic_publishing_config_v1',{p_mode:'HYBRID',p_enabled:true,p_policy_version:'a2-v1',p_sources:{Ticketplus:true}},adminToken);if(on.http!==200)throw new Error('No se pudo restaurar configuración de prueba');}
  const notes=scenario==='editorial'?db(`select coalesce(editorial_notes,'') from public.event_candidates where id='${fixture.candidateId}'::uuid`):null;
  if(scenario==='editorial' && !notes.startsWith('SYNTHETIC STAGING FIXTURE'))throw new Error('Notas sintéticas inválidas');
  const correctedNotes=notes===null?null:`${notes}; B3_CORRECCION_EDITORIAL_${randomUUID()}`;
  const holderName=`radarrisas-b3-${randomUUID()}`;
  // Keep the barrier below PostgREST's observed statement timeout.
  const holderSql=scenario==='editorial'?`begin; select id from public.event_candidates where id='${fixture.candidateId}'::uuid for update; select pg_sleep(7); commit;`:'begin read only; select pg_advisory_xact_lock(19771024); select pg_sleep(7); commit;';
  const holder=spawn('docker',[...args,'-c',`select set_config('application_name','${holderName}',false); ${holderSql}`],{env,stdio:['ignore','pipe','pipe']});
  const holderDone=new Promise((resolve,reject)=>{let error='';holder.stderr.on('data',x=>error+=x);holder.on('error',reject);holder.on('close',code=>code===0?resolve():reject(new Error(`Sesión de sincronización: ${error.slice(0,300)}`)));});
  const holderPredicate=scenario==='editorial'?"l.locktype='relation' and l.relation='public.event_candidates'::regclass and l.mode='RowShareLock'":"l.locktype='advisory' and l.classid=0 and l.objid=19771024";
  const waitingPredicate=scenario==='editorial'?"locktype in ('transactionid','tuple')":"locktype='advisory' and classid=0 and objid=19771024";
  let locked=false;for(let i=0;i<15;i++){if(Number(db(`select count(*) from pg_locks l join pg_stat_activity a on a.pid=l.pid where ${holderPredicate} and l.granted and a.application_name='${holderName}'`))===1){locked=true;break;}await new Promise(resolve=>setTimeout(resolve,200));}
  if(!locked)throw new Error('No se observó el cerrojo de sincronización');
  const previousWaiters=Number(db(`select count(*) from pg_locks where ${waitingPredicate} and not granted`));
  const runIds=[randomUUID(),randomUUID()];let finished=0;
  if(scenario==='interruption'){
   const controller=new AbortController(),startedAt=new Date().toISOString();
   const request=post('/rest/v1/rpc/radarrisas_publish_verified_candidate_v1',{p_candidate_id:fixture.candidateId,p_run_id:runIds[0]},verifierToken,controller.signal).then(()=>({aborted:false})).catch(e=>({aborted:e.name==='AbortError'}));
   let waiting=0;for(let i=0;i<12;i++){waiting=Number(db(`select count(*) from pg_locks where ${waitingPredicate} and not granted`));if(waiting>=previousWaiters+1)break;await new Promise(resolve=>setTimeout(resolve,200));}
   if(waiting<previousWaiters+1){controller.abort();await request;await holderDone;throw new Error('No se observó la solicitud interrumpida en espera');}
   controller.abort();const interrupted=await request;await holderDone;
   if(!interrupted.aborted)throw new Error('La respuesta no fue interrumpida');
   const retry=await post('/rest/v1/rpc/radarrisas_publish_verified_candidate_v1',{p_candidate_id:fixture.candidateId,p_run_id:runIds[0]},verifierToken);
   const events=Number(db(`select count(*) from public.events e join public.event_candidates c on c.published_event_id=e.id where c.id='${fixture.candidateId}'::uuid and e.source_url=c.source_url`));
   const audit=JSON.parse(db(`select coalesce(json_agg(json_build_object('runId',run_id,'result',result,'eventId',event_id,'evaluatedAt',evaluated_at)),'[]'::json)::text from public.automatic_publishing_decisions where candidate_id='${fixture.candidateId}'::uuid and run_id='${runIds[0]}'::uuid`));
   if(retry.http!==200 || retry.data.status!=='published' || events!==1 || audit.length!==1)throw new Error('Recuperación tras interrupción no fue idempotente');
   report.runs.push({candidateId:fixture.candidateId,mode:fixture.mode,runId:runIds[0],startedAt,waitingSessions:waiting,aborted:true,retry:{status:retry.data.status,idempotent:retry.data.idempotent,eventId:retry.data.event_id},events,audit,completedAt:new Date().toISOString()});await save();continue;
  }
  const invoke=async(index)=>{const id=runIds[index],startedAt=new Date().toISOString();let r;if(index===0 || ['same-candidate','historical'].includes(scenario))r=await post('/rest/v1/rpc/radarrisas_publish_verified_candidate_v1',{p_candidate_id:automaticCandidate,p_run_id:id},verifierToken);else if(['manual-race','duplicate-race'].includes(scenario))r=await post('/rest/v1/rpc/publish_event_candidate_reviewed_v1',{p_candidate_id:fixture.candidateId,p_duplicate_reviewed:true},adminToken);else if(scenario==='editorial')r=await patchNotes(fixture.candidateId,correctedNotes,adminToken);else r=await post('/rest/v1/rpc/radarrisas_set_automatic_publishing_config_v1',{p_mode:scenario==='disable'?'MANUAL':'HYBRID',p_enabled:scenario!=='disable',p_policy_version:'a2-v1',p_sources:{}},adminToken);finished++;return {runId:id,startedAt,completedAt:new Date().toISOString(),http:r.http,status:r.data?.status??null,eventId:r.data?.event_id??(typeof r.data==='string'?r.data:null),reasons:r.data?.reasons??[],message:r.data?.message??null,rows:Array.isArray(r.data)?r.data.length:null};};
  const requests=[];
  if(scenario==='editorial' && fixture.mode==='EXTENDED'){requests[1]=invoke(1);await new Promise(resolve=>setTimeout(resolve,250));requests[0]=invoke(0);}else{requests[0]=invoke(0);requests[1]=invoke(1);}
  let waiting=0;for(let i=0;i<12;i++){waiting=Number(db(`select count(*) from pg_locks where ${waitingPredicate} and not granted`));if(waiting>=previousWaiters+2 && finished===0)break;await new Promise(resolve=>setTimeout(resolve,200));}
  if(waiting<previousWaiters+2 || finished!==0)throw new Error('No se observó solapamiento efectivo de dos sesiones');
  const results=await Promise.all(requests);await holderDone;
  const runReport={candidateId:fixture.candidateId,mode:fixture.mode,waitingSessions:waiting,results};
  report.runs.push(runReport);await save();
  let retryIdempotent=null,postChange=null,editorialOutcome=null;
  if(scenario==='same-candidate'){
   if(results.some(r=>r.http!==200) || results.filter(r=>r.status==='published').length!==1 || results.filter(r=>r.status==='blocked').length!==1)throw new Error('Resultado concurrente inesperado');
   const winner=results.find(r=>r.status==='published');if(!winner.eventId)throw new Error('Publicación sin ID de evento');
   const retry=await post('/rest/v1/rpc/radarrisas_publish_verified_candidate_v1',{p_candidate_id:fixture.candidateId,p_run_id:winner.runId},verifierToken);
   if(retry.http!==200 || retry.data.status!=='published' || retry.data.idempotent!==true || retry.data.event_id!==winner.eventId)throw new Error('Reintento no idempotente');retryIdempotent=true;
  } else if(scenario==='historical'){
   if(results.some(r=>r.http!==200 || !['blocked','review'].includes(r.status)) || db(`select count(*) from public.events e join public.event_candidates c on e.source_url=c.source_url where c.id='${fixture.candidateId}'::uuid and e.verified and e.archived_at is null`)!=='0')throw new Error('Se produjo una reactivación histórica');
  } else if(scenario==='manual-race'){
   if(![200,400].includes(results[1].http) || results[0].http!==200 || db(`select count(*) from public.events e join public.event_candidates c on c.published_event_id=e.id where c.id='${fixture.candidateId}'::uuid and e.source_url=c.source_url`)!=='1')throw new Error('Carrera manual/automática no produjo exactamente un evento');
  } else if(scenario==='duplicate-race'){
   if(results[1].http!==200 || results[0].http!==200 || !['review','blocked'].includes(results[0].status) || db(`select count(*) from public.events e join public.event_candidates c on c.published_event_id=e.id where c.id in (${ids}) and e.source_url=c.source_url`)!=='1')throw new Error('Funciones duplicadas no quedaron con una única publicación');
  } else if(scenario==='editorial'){
   const currentNotes=db(`select coalesce(editorial_notes,'') from public.event_candidates where id='${fixture.candidateId}'::uuid`);
   if(results[1].http!==200 || results[0].http!==200 || results[0].status!=='published')throw new Error('Carrera editorial no completada');
   if(results[1].rows===1 && currentNotes===correctedNotes)editorialOutcome='saved';
   else if(results[1].rows===0 && currentNotes===notes)editorialOutcome='rejected_after_publication';
   else throw new Error('Corrección editorial sobrescrita o resultado incoherente');
  } else {
   if(results.some(r=>r.http!==200) || !['published','blocked'].includes(results[0].status))throw new Error(`Falló carrera de configuración: ${JSON.stringify(results)}`);
   postChange=await post('/rest/v1/rpc/radarrisas_publish_verified_candidate_v1',{p_candidate_id:fixture.candidateId,p_run_id:randomUUID()},verifierToken);
   const reason=scenario==='disable'?'disabled':'source_not_authorized';
   if(postChange.http!==200 || postChange.data.status!=='blocked' || !postChange.data.reasons?.includes(reason))throw new Error('Publicación posterior no respetó configuración confirmada');
  }
  const audit=JSON.parse(db(`select coalesce(json_agg(json_build_object('runId',run_id,'result',result,'eventId',event_id,'evaluatedAt',evaluated_at) order by evaluated_at,id),'[]'::json)::text from public.automatic_publishing_decisions where candidate_id='${automaticCandidate}'::uuid and run_id in ('${runIds[0]}'::uuid,'${runIds[1]}'::uuid)`));
  if(audit.length!==(['same-candidate','historical'].includes(scenario)?2:1))throw new Error('Auditoría concurrente incompleta');
  Object.assign(runReport,{audit,retryIdempotent,postChange:postChange?{status:postChange.data.status,reasons:postChange.data.reasons}:null,editorialOutcome});await save();
 }
} finally {
 if(guard){
  try{
   if(configured){const off=await post('/rest/v1/rpc/radarrisas_set_automatic_publishing_config_v1',{p_mode:'MANUAL',p_enabled:false,p_policy_version:'a2-v1',p_sources:{}},adminToken);if(off.http!==200)throw new Error('No se pudo apagar la configuración');}
   if(db("select mode||'|'||enabled::text||'|'||authorized_sources::text from public.automatic_publishing_config where singleton")!=='MANUAL|false|{}')throw new Error('No se confirmó apagado');
   db(`update public.events e set verified=false,archived_at=coalesce(e.archived_at,clock_timestamp()) from public.event_candidates c join private.radarrisas_b3_synthetic_allowlist a on a.candidate_id=c.id where c.id in (${ids}) and c.published_event_id=e.id and e.source_url=a.source_url and c.editorial_notes like 'SYNTHETIC STAGING FIXTURE%';`);
   db(await readFile(new URL('../supabase/tests/database/staging-concurrency-guard-remove.sql',import.meta.url),'utf8'));
   report.cleanup={closed:true,guardRemoved:true,syntheticEventsArchived:true,at:new Date().toISOString()};
  }catch(error){report.cleanup={closed:false,guardRetained:true,error:String(error.message),at:new Date().toISOString()};await save();throw error;}
 }
 await save();
}
console.log(JSON.stringify({project,runs:report.runs.length,cleanup:report.cleanup,artifact}));
