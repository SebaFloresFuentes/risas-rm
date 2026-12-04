import { randomUUID, createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { callAutomationRpc } from './lib/supabase-automation.mjs';
import { santiagoNow } from './lib/publishing-simulation.mjs';

if(process.env.NEXT_PUBLIC_SUPABASE_URL!=='https://stckxqupsgcaifpwpshv.supabase.co' || process.env.RADARRISAS_EXPECTED_SUPABASE_PROJECT!=='stckxqupsgcaifpwpshv' || process.env.RADARRISAS_WRITE_ENABLED!=='true' || process.env.SUPABASE_VERIFIER_PASSWORD || process.env.SUPABASE_SERVICE_ROLE_KEY) throw new Error('Destino o identidad de ingesta incorrectos');
const inventory=process.env.RADARRISAS_SYNTHETIC_INVENTORY;
if(!/^\/tmp\/radarrisas-motor-synthetic-[A-Za-z0-9]+\/inventory\.json$/.test(inventory ?? ''))throw new Error('Inventario temporal inválido');
const b3Tag=process.env.RADARRISAS_B3_TAG;
if(b3Tag && !/^[a-z0-9]{8,24}$/.test(b3Tag))throw new Error('Etiqueta B.3 inválida');
const twins=process.env.RADARRISAS_B3_TWINS==='true';
if(twins && !b3Tag)throw new Error('Las funciones gemelas requieren etiqueta B.3');
const today=santiagoNow().date;
const future=new Date(`${today}T00:00:00Z`);future.setUTCDate(future.getUTCDate()+40);const date=future.toISOString().slice(0,10);
const state={project:'stckxqupsgcaifpwpshv',label:'SYNTHETIC_STAGING_NEVER_PRODUCTION',fixtures:[]};
async function save(){await writeFile(inventory,JSON.stringify(state,null,2)+'\n',{mode:0o600});}
await save();
for(const mode of ['HYBRID','EXTENDED']){
  const tag=randomUUID(), sourceId=`qa-sandbox-${tag}`, sourceUrl=`https://ticketplus.cl/events/${sourceId}`, title=twins?`QA Sandbox Twin ${b3Tag}`:`QA Sandbox ${mode} ${tag}`, time=twins?'19:00':mode==='HYBRID'?'18:00':'21:00', artist=twins?`B3${b3Tag} Performer`:b3Tag?`B3${b3Tag} Performer ${mode}`:`QA Sandbox ${mode}`;
  const f={mode,sourceId,sourceUrl,title,date,time};state.fixtures.push(f);await save();
  const c=await callAutomationRpc('radarrisas_ingest_source_candidate_v1',{p_candidate:{source_namespace:'ticketplus',source_id:sourceId,source_id_verified:true,region_status:'rm',original_title:title,comedian:artist,show:title,event_date:date,event_time:time,venue:'Palermo Teatro Bar',comuna:'Providencia',ticket_provider:'Ticketplus',source_url:sourceUrl,ticket_url:sourceUrl,editorial_notes:'SYNTHETIC STAGING FIXTURE — NEVER TRANSFER TO PRODUCTION'},p_incomplete:false});
  if(c.status!=='inserted')throw new Error(`Ingesta sintética no insertó: ${c.status}`);f.candidateId=c.id;await save();
  const originKey=`origin:v1:${createHash('sha256').update(JSON.stringify(['ticketplus','source_id',sourceId])).digest('hex')}`;
  const field=value=>({value,status:'confirmed',provenance:'staging_synthetic_fixture'});
  const fields={title:field(title),comedy:field('Stand Up'),venue:field('Palermo Teatro Bar')};
  if(b3Tag && mode==='EXTENDED' && !twins){
    fields.original_date=field(JSON.stringify({day:Number(date.slice(8,10)),month:Number(date.slice(5,7)),year:null}));
    fields.original_time=field(time);
    fields.active_upcoming_listing={...field('specific_upcoming_performance'),evidence:'Cartelera sintética de funciones futuras para B.3'};
  }
  const o=await callAutomationRpc('radarrisas_record_event_evidence_v1',{p_observation:{run_id:randomUUID(),observed_at:new Date().toISOString(),extractor_version:'staging-synthetic-v1',source:'Ticketplus',source_record_id:sourceId,origin_key:originKey,source_url:sourceUrl,ticket_url:sourceUrl,normalized_date:date,normalized_time:time,date_status:twins || mode==='HYBRID'?'confirmed':'inferred',year_inference_method:mode==='EXTENDED' && !twins?'synthetic_fixture':null,evidence:{fields,conflicts:[]}}});
  if(o.status!=='inserted')throw new Error('Observación sintética no insertada');f.observationId=o.id;await save();
  const link=await callAutomationRpc('radarrisas_link_source_observation_v1',{p_observation_id:o.id,p_candidate_id:c.id});
  if(link.status!=='inserted')throw new Error('Asociación sintética no insertada');f.linked=true;await save();
}
console.log(JSON.stringify({project:state.project,fixtures:state.fixtures.map(f=>({mode:f.mode,candidateId:f.candidateId,observationId:f.observationId})),inventory}));
