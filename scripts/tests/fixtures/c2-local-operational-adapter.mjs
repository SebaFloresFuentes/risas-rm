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
import { normalizeEventUrl } from '../../lib/event-normalization.mjs';
import { structuredEvidence } from '../../lib/structured-evidence.mjs';
import { compareClubListing } from '../../lib/independent-source-verifier.mjs';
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
if(!['standard','restart'].includes(fixtureCase) || !['','after_publication'].includes(process.env.RADARRISAS_C2_TEST_INTERRUPT??''))throw new Error('Caso local no autorizado');
const fixtureId=fixtureCase==='restart'?'c2-operational-restart':'c2-operational-fixture';
const title=fixtureCase==='restart'?'QA Reinicio Unico':'QA Operativo Local';
const fixture=[{_id:fixtureId,activo:true,titulo:title,fechaHoraISO:`${date}T20:00:00`,hora:'20:00',categoria:'Stand Up',urlDestino:`https://ticketealo.cl/evento/${fixtureId}`}];
const server=createServer((_req,res)=>{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(fixture));});
server.listen(0,'127.0.0.1');await once(server,'listening');
try {
  const endpoint=`http://127.0.0.1:${server.address().port}/shows`;
  const event=parseClubShows((await fetchJson(endpoint,{retries:0,timeoutMs:1000})).json)[0];
  if(!event || event.sourceId!==fixtureId)throw new Error('Descubrimiento inválido');
  // The synthetic fixture provides a distinct source page for this function.
  event.listingUrl=`https://elclubsanmiguel.com/shows/${fixtureId}`;
  const candidate={source_namespace:'club-san-miguel',source_id:event.sourceId,source_id_verified:true,original_title:event.name,region_status:'rm',comedian:event.name,show:event.name,event_date:event.date,event_time:event.time,venue:event.venue,comuna:'San Miguel',ticket_provider:event.source,source_url:normalizeEventUrl(event.listingUrl),ticket_url:event.url};
  const ingested=rpc('radarrisas_automation',ingestor,'radarrisas_ingest_source_candidate_v1',`${json(candidate)},false`);
  if(!['inserted','existing_candidate'].includes(ingested.status))throw new Error('Ingesta no confirmada');
  const geography=JSON.parse(await readFile(new URL('../../../data/rm-communes.json',import.meta.url),'utf8'));
  const observation=structuredEvidence({...event,extractorVersion:'local-entry-test',sourceEvidence:{originalDate:event.evidence.fechaHoraISO,originalTime:event.evidence.hora,categoryContext:event.category}},runId,now,geography);
  const stored=rpc('radarrisas_automation',ingestor,'radarrisas_record_event_evidence_v1',json(observation));
  const stateFile=join(work,'state.json');let previous=null;
  try {previous=JSON.parse(await readFile(stateFile,'utf8'));} catch(error){if(error.code!=='ENOENT')throw error;}
  if(previous && previous.runId!==runId)throw new Error('Checkpoint de otra ejecución');
  let association;
  if(previous) association={status:'existing',candidate_id:ingested.id,observation_id:stored.id};
  else association=rpc('radarrisas_automation',ingestor,'radarrisas_resolve_source_observation_v1',`'${runId}','${stored.id}'`);
  if(!['inserted','existing'].includes(association.status) || association.candidate_id!==ingested.id)throw new Error('Asociación inválida');
  const pair={candidateId:ingested.id,observationId:stored.id};
  const save=async results=>{const tmp=join(work,'state.json.tmp');await writeFile(tmp,JSON.stringify({runId,results})+'\n',{mode:0o600});await rename(tmp,stateFile);};
  const verify=async operation=>{
    const persisted=rpc('radarrisas_verifier',verifier,'radarrisas_get_verification_observation_v1',`'${operation.observationId}'`);
    const compared=compareClubListing(persisted,(await fetchJson(endpoint,{retries:0,timeoutMs:1000})).json);
    if(compared.result!=='verified')return {observationId:operation.observationId,result:compared.result,dryRun:false};
    const payload={observation_id:operation.observationId,run_id:operation.verificationRunId,checked_at:new Date().toISOString(),requested_url:observation.source_url,fetched_url:'https://linktree-premium-production.up.railway.app/api/shows',verifier_version:'local-entry-test',result:compared.result,attributes:compared.attributes,conflicts:compared.conflicts};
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
  const results=previous?await resumeAssociated({runId,pairs:[pair],results:previous.results,lookupVerification,lookupPublication,verify,publish,save}):await coordinateAssociated({pairs:[pair],enabled:true,verify,publish,save});
  if(results[0]?.status!=='published')throw new Error(`Resultado no publicado: ${JSON.stringify(results[0])}`);
  console.log(JSON.stringify({scenario:'isolated_operational_entry',runId,candidateId:ingested.id,observationId:stored.id,ingestion:ingested.status,observation:stored.status,publication:results[0].status,replay:!!previous}));
} finally {server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
