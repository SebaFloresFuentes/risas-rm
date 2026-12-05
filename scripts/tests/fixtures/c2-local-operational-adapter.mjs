// Test-only infrastructure for the actual coordinator entry point. It can
// address only a disposable, labelled PostgreSQL Docker container on a local
// Unix socket and never accepts Supabase credentials or remote endpoints.
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFile, writeFile, rename, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';
import { parseClubShows } from '../../lib/club-san-miguel.mjs';
import { fetchJson } from '../../lib/http-client.mjs';
import { fetchStagingSyntheticSource } from '../../lib/independent-source-fetch.mjs';
import { normalizeEventUrl } from '../../lib/event-normalization.mjs';
import { structuredEvidence } from '../../lib/structured-evidence.mjs';
import { compareClubListing, verifySourceObservation } from '../../lib/independent-source-verifier.mjs';
import { coordinateAssociated, resumeAssociated } from '../../lib/associated-coordinator.mjs';

const container=process.env.RADARRISAS_C2_TEST_CONTAINER, label=process.env.RADARRISAS_C2_TEST_LABEL, runId=process.env.RADARRISAS_C2_TEST_RUN_ID, now=process.env.RADARRISAS_C2_TEST_NOW;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
if(!/^radarrisas-db-test-[a-f0-9]{8}$/.test(container??'') || !uuid.test(label??'') || !uuid.test(runId??'') || !Number.isFinite(Date.parse(now??'')) || process.env.DOCKER_HOST || process.env.DOCKER_CONTEXT || Object.keys(process.env).some(k=>/^(SUPABASE_|NEXT_PUBLIC_SUPABASE_|RADARRISAS_.*PASSWORD|RADARRISAS_.*TOKEN)/.test(k))) throw new Error('Configuración local rechazada');
const work=await realpath(process.env.RADARRISAS_C2_TEST_DIR??'');
const root=await realpath(tmpdir());
if(!work.startsWith(`${root}/`) || !basename(work).startsWith('radarrisas-c2-isolated-')) throw new Error('Directorio local rechazado');
function command(args,input) {
  const r=spawnSync('docker',args,{input,encoding:'utf8',timeout:15000});
  if(r.status!==0)throw new Error('Operación Docker local rechazada');
  return r.stdout.trim();
}
if(!command(['context','inspect','--format','{{.Endpoints.docker.Host}}']).startsWith('unix://'))throw new Error('Docker no es local');
const details=JSON.parse(command(['inspect',container]))[0];
if(details?.Config?.Image!=='postgres:17-alpine' || details?.Config?.Labels?.['radarrisas.c2.isolated']!==label || !details?.State?.Running)throw new Error('Contenedor aislado no verificado');
const q=(role,sub,sql)=>command(['exec','-i',container,'psql','-qAt','-v','ON_ERROR_STOP=1','-U','postgres'],`set request.jwt.claims='${JSON.stringify({role,sub})}'; set role ${role}; ${sql}`).split('\n').at(-1);
const json=value=>`'${JSON.stringify(value).replaceAll("'","''")}'::jsonb`;
const ingestor='77777777-0000-4000-8000-000000000099',verifier='77777777-0000-4000-8000-000000000088';
const rpc=(role,sub,name,args)=>JSON.parse(q(role,sub,`select public.${name}(${args});`));
const date=new Date(Date.parse(now)+46*86400000).toISOString().slice(0,10);
const fixtureCase=process.env.RADARRISAS_C2_TEST_CASE??'standard';
const live=process.env.RADARRISAS_C2_TEST_LIVE_SOURCE==='true';
if(!['standard','restart','fresh_runner'].includes(fixtureCase) || !['','after_publication'].includes(process.env.RADARRISAS_C2_TEST_INTERRUPT??''))throw new Error('Caso local no autorizado');
const fixtureId={standard:'c2-operational-fixture',restart:'c2-operational-restart',fresh_runner:'c2-operational-fresh-runner'}[fixtureCase];
const title={standard:'QA Operativo Local',restart:'QA Reinicio Unico',fresh_runner:'QA Runner Nuevo'}[fixtureCase];
const fixture=[{_id:fixtureId,activo:true,titulo:title,fechaHoraISO:`${date}T20:00:00`,hora:'20:00',categoria:'Stand Up',urlDestino:`https://ticketealo.cl/evento/${fixtureId}`}];
const server=createServer((_req,res)=>{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(fixture));});
server.listen(0,'127.0.0.1');await once(server,'listening');
try {
  const endpoint=`http://127.0.0.1:${server.address().port}/shows`;
  const sourceUrl='https://radarrisas-c2-synthetic.vercel.app/valid.json';
  const readListing=async()=>live?JSON.parse((await fetchStagingSyntheticSource(sourceUrl,'stckxqupsgcaifpwpshv')).body):(await fetchJson(endpoint,{retries:0,timeoutMs:1000})).json;
  const event=parseClubShows(await readListing())[0];
  if(!event || event.sourceId!==(live?'qa-sandbox-6b1026a1-5847-4fa1-b2cc-921ba1466241':fixtureId))throw new Error('Descubrimiento inválido');
  // The synthetic fixture provides a distinct source page for this function.
  event.listingUrl=live?sourceUrl:`https://elclubsanmiguel.com/shows/${fixtureId}`;
  // The live case mirrors normalize-candidates for the exact fixture: comedian
  // and show stay unconfirmed until the R4 editorial step.
  const candidate=live
    ?{source_namespace:'club san miguel',source_id:event.sourceId,source_id_verified:true,original_title:event.name,region_status:'rm',comedian:null,show:null,event_date:event.date,event_time:event.time,venue:event.venue,venue_address:'San Miguel, Región Metropolitana',comuna:'San Miguel',price_from:null,ticket_provider:event.source,source_url:normalizeEventUrl(event.listingUrl),ticket_url:event.url,editorial_notes:`SYNTHETIC STAGING FIXTURE — NEVER TRANSFER TO PRODUCTION; Título original: ${event.name}; cartelera: ${sourceUrl}; ID fuente: ${event.sourceId}`}
    :{source_namespace:'club san miguel',source_id:event.sourceId,source_id_verified:true,original_title:event.name,region_status:'rm',comedian:event.name,show:event.name,event_date:event.date,event_time:event.time,venue:event.venue,comuna:'San Miguel',ticket_provider:event.source,source_url:normalizeEventUrl(event.listingUrl),ticket_url:event.url};
  // Live: same calls as apply-supabase-sync for a needsVerification candidate
  // (history classification, then incomplete source ingestion).
  if(live){
    const history=rpc('radarrisas_automation',ingestor,'radarrisas_classify_candidate_history_v3',json(candidate)).status;
    if(['historical_confirmed','incomplete_source_record'].includes(history))throw new Error(`Clasificación histórica no esperada: ${history}`);
    candidate.editorial_notes=`${candidate.editorial_notes}; Pendiente: comedian_not_confirmed; Historia: ${history}`;
  }
  const ingested=rpc('radarrisas_automation',ingestor,'radarrisas_ingest_source_candidate_v1',`${json(candidate)},${live}`);
  if(!['inserted','existing_candidate'].includes(ingested.status))throw new Error('Ingesta no confirmada');
  // R4: editorial confirmation and allowlist through the staging SQL itself.
  if(live && ingested.status==='inserted'){
    if(!uuid.test(ingested.id))throw new Error('Identificador de candidata inválido');
    command(['exec','-i',container,'psql','-qAt','-v','ON_ERROR_STOP=1','-v',`candidate_id=${ingested.id}`,'-U','postgres'],await readFile(new URL('../../../supabase/staging/c2_synthetic_enable.sql',import.meta.url),'utf8'));
  }
  const geography=JSON.parse(await readFile(new URL('../../../data/rm-communes.json',import.meta.url),'utf8'));
  const observation=structuredEvidence({...event,extractorVersion:'local-entry-test',sourceEvidence:{originalDate:event.evidence.fechaHoraISO,originalTime:event.evidence.hora,categoryContext:event.category}},runId,now,geography);
  const stored=rpc('radarrisas_automation',ingestor,'radarrisas_record_event_evidence_v1',json(observation));
  const stateFile=join(work,'state.json');let previous=null;
  try {previous=JSON.parse(await readFile(stateFile,'utf8'));} catch(error){if(error.code!=='ENOENT')throw error;}
  if(previous && previous.runId!==runId)throw new Error('Checkpoint de otra ejecución');
  // Like the workflow, the association is an artifact of the discovery stage:
  // a new verifier runner receives it and does not associate again.
  const associationFile=join(work,'association.json');let association=null;
  try {association=JSON.parse(await readFile(associationFile,'utf8'));} catch(error){if(error.code!=='ENOENT')throw error;}
  if(association && (association.runId!==runId || association.observation_id!==stored.id))throw new Error('Asociación de otra ejecución');
  if(!association){
    association=previous?{status:'existing',candidate_id:ingested.id,observation_id:stored.id}:rpc('radarrisas_automation',ingestor,'radarrisas_resolve_source_observation_v1',`'${runId}','${stored.id}'`);
    await writeFile(associationFile,JSON.stringify({...association,runId})+'\n',{mode:0o600});
  }
  if(!['inserted','existing'].includes(association.status) || association.candidate_id!==ingested.id)throw new Error('Asociación inválida');
  const pair={candidateId:ingested.id,observationId:stored.id};
  const save=async results=>{const tmp=join(work,'state.json.tmp');await writeFile(tmp,JSON.stringify({runId,results})+'\n',{mode:0o600});await rename(tmp,stateFile);};
  const verify=async operation=>{
    const persisted=rpc('radarrisas_verifier',verifier,'radarrisas_get_verification_observation_v1',`'${operation.observationId}'`);
    if(live){
      const conflict=JSON.parse((await fetchStagingSyntheticSource('https://radarrisas-c2-synthetic.vercel.app/conflict.json','stckxqupsgcaifpwpshv')).body);
      const missing=JSON.parse((await fetchStagingSyntheticSource('https://radarrisas-c2-synthetic.vercel.app/missing.json','stckxqupsgcaifpwpshv')).body);
      if(compareClubListing(persisted,conflict).result!=='mismatch' || compareClubListing(persisted,missing).result!=='unavailable')throw new Error('Evidencia contradictoria o ausente no rechazada');
    }
    // The live case runs the production verifier module in synthetic mode
    // (exact persisted identity, HTTPS fixture, ticket page without forms).
    const compared=live?await verifySourceObservation(persisted,{env:{RADARRISAS_C2_SYNTHETIC_ONLY:'true',RADARRISAS_EXPECTED_SUPABASE_PROJECT:'stckxqupsgcaifpwpshv'}}):compareClubListing(persisted,await readListing());
    if(compared.result!=='verified')return {observationId:operation.observationId,result:compared.result,dryRun:false};
    if(live && compared.fetchedUrl!==sourceUrl)throw new Error('Origen sintético inesperado');
    const payload={observation_id:operation.observationId,run_id:operation.verificationRunId,checked_at:new Date().toISOString(),requested_url:observation.source_url,fetched_url:live?compared.fetchedUrl:'https://linktree-premium-production.up.railway.app/api/shows',verifier_version:'local-entry-test',result:compared.result,attributes:compared.attributes,conflicts:compared.conflicts};
    const verification=rpc('radarrisas_verifier',verifier,'radarrisas_record_source_verification_v1',json(payload));
    if(!compared.ticketUrl)throw new Error('Sin enlace independiente');
    rpc('radarrisas_verifier',verifier,'radarrisas_record_verified_ticket_link_v1',`'${verification.id}','${compared.ticketUrl}'`);
    return {observationId:operation.observationId,verificationId:verification.id,result:compared.result,dryRun:false};
  };
  const publish=async(p,v)=>{
    const result=rpc('radarrisas_verifier',verifier,'radarrisas_publish_bound_verification_v1',`'${p.candidateId}','${p.observationId}','${v.verificationId}','${runId}'`);
    if(process.env.RADARRISAS_C2_TEST_INTERRUPT==='after_publication')process.kill(process.pid,'SIGKILL');
    return result;
  };
  const lookupVerification=async r=>rpc('radarrisas_verifier',verifier,'radarrisas_reconcile_verification_v1',`'${r.observationId}','${r.verificationRunId}'`);
  const lookupPublication=async r=>rpc('radarrisas_verifier',verifier,'radarrisas_reconcile_publication_v1',`'${r.candidateId}','${r.observationId}','${r.verificationId}','${r.runId}'`);
  // Persistent claims (014): a new runner without a checkpoint reconciles a
  // claimed pair read-only and never resends it.
  const bound=r=>`'${runId}','${r.candidateId}','${r.observationId}'`;
  const claim=async r=>rpc('radarrisas_verifier',verifier,'radarrisas_claim_verification_v1',bound(r));
  const recoverPublication=async r=>rpc('radarrisas_verifier',verifier,'radarrisas_recover_publication_binding_v1',bound(r));
  const recoverVerification=async r=>rpc('radarrisas_verifier',verifier,'radarrisas_recover_verification_binding_v1',bound(r));
  const results=previous?await resumeAssociated({runId,pairs:[pair],results:previous.results,lookupVerification,lookupPublication,verify,publish,save,claim,recoverPublication,recoverVerification}):await coordinateAssociated({pairs:[pair],enabled:true,verify,publish,save,claim,runId,recoverPublication,recoverVerification});
  if(results[0]?.status!=='published')throw new Error(`Resultado no publicado: ${JSON.stringify(results[0])}`);
  console.log(JSON.stringify({scenario:'isolated_operational_entry',runId,candidateId:ingested.id,observationId:stored.id,ingestion:ingested.status,observation:stored.status,publication:results[0].status,replay:!!previous,claim:results[0].claim??'claimed',reconciled:!!results[0].reconciled}));
} finally {server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
