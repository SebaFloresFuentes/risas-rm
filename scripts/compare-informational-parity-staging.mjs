import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, writeFile, rename, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { evaluateInformational } from './lib/informational-eligibility.mjs';

const project='stckxqupsgcaifpwpshv', base=process.env.NEXT_PUBLIC_SUPABASE_URL, key=process.env.SUPABASE_PUBLISHABLE_KEY, email=process.env.SUPABASE_VERIFIER_EMAIL, password=process.env.SUPABASE_VERIFIER_PASSWORD;
if(process.env.RADARRISAS_EXPECTED_SUPABASE_PROJECT!==project || base!==`https://${project}.supabase.co` || !key || !email || !password || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_AUTOMATION_PASSWORD)throw new Error('Destino o credenciales no permitidos');
const requestedAt=process.env.RADARRISAS_PARITY_EVALUATED_AT;
const referenceTime=requestedAt?new Date(requestedAt):new Date();
if(!Number.isFinite(referenceTime.getTime()))throw new Error('Instante de referencia inválido');
const at=referenceTime.toISOString();
const version=spawnSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).stdout.trim();
if(!/^[0-9a-f]{40}$/.test(version))throw new Error('No se pudo fijar la versión del evaluador');
const referenceFileSha256=createHash('sha256').update(await readFile(new URL('./lib/informational-eligibility.mjs',import.meta.url))).digest('hex');
const synthetic=process.env.RADARRISAS_PARITY_SYNTHETIC==='true';
const filter=synthetic?"c.id in ('3ea64a0f-b361-4fe6-8999-0e7b9794329f','599f9d4b-8828-4705-a719-85d3a7d06a10') and c.editorial_notes like 'SYNTHETIC STAGING FIXTURE%'":"c.review_status='pending' and c.ticket_provider in ('Comedy Pass','Club San Miguel','Ticketealo','Palermo Teatro Bar','Ticketplus','PuntoTicket') and c.created_at < '2026-11-29T23:19:13Z'";
const sql=`begin read only; select to_jsonb(c) candidate,private.radarrisas_evaluation_context_v1(c.id,'${at}'::timestamptz) context,to_jsonb(o) observation,to_jsonb(v) verification,y.method year_evidence from public.event_candidates c left join lateral (select ev.* from public.event_source_verifications ev join public.event_evidence_links l on l.observation_id=ev.observation_id where l.candidate_id=c.id and l.relation='same_source_record' and ev.checked_at<='${at}'::timestamptz order by ev.checked_at desc,case when ev.result='verified' then 1 else 0 end,ev.created_at desc,ev.id desc limit 1) v on true left join public.event_evidence_observations o on o.id=v.observation_id left join public.event_verified_year_evidence y on y.verification_id=v.id and y.verifier_user_id=v.verifier_user_id where ${filter} order by c.id; rollback;`;
const q=spawnSync('supabase',['db','query','--remote=stckxqupsgcaifpwpshv','--yes',sql],{encoding:'utf8',maxBuffer:32*1024*1024,timeout:60000});
if(q.status!==0)throw new Error('No se pudo leer el contexto mediante transacción de solo lectura');
const rows=JSON.parse(q.stdout).rows;
const expected=synthetic?{Ticketplus:2}:{'Comedy Pass':92,'Palermo Teatro Bar':32,'Club San Miguel':25,Ticketealo:9,Ticketplus:9,PuntoTicket:11};
for(const [source,count] of Object.entries(expected))if(rows.filter(r=>r.candidate.ticket_provider===source).length!==count)throw new Error(`Cohorte inesperada: ${source}`);
if(rows.length!==(synthetic?2:178))throw new Error('Cohorte inesperada');
async function post(path,body,token){const response=await fetch(`${base}${path}`,{method:'POST',redirect:'error',headers:{apikey:key,'content-type':'application/json',...(token?{authorization:`Bearer ${token}`}:{})},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});return {status:response.status,data:await response.json()};}
const login=await post('/auth/v1/token?grant_type=password',{email,password});
if(login.status!==200 || !login.data.access_token)throw new Error('Autenticación técnica fallida');
const token=login.data.access_token,claims=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString('utf8'));
if(claims.role!=='radarrisas_verifier' || claims.sub!=='d0c13514-ed46-4c6d-bd33-4432271e2c75')throw new Error('Identidad técnica incorrecta');
const parent=join(homedir(),'Library/Application Support/RadarRisas/Staging Backups');await mkdir(parent,{recursive:true,mode:0o700});
const directory=await mkdtemp(join(parent,'parity-b2-')), output=join(directory,'parity.json');
const tasks=rows.flatMap(row=>['MANUAL','HYBRID','EXTENDED'].map(mode=>({row,mode})));
const results=[];let cursor=0, completed=0;const now=new Date(at);
const reasonMap={source_competent:'fuente_competente',comedy_confirmed:'categoria_comedia',title_confirmed:'artista_o_titulo',editorial_identity:'identidad_editorial',performance_identity:'identidad_de_funcion',venue_confirmed:'recinto_identificado',geography_confirmed:'ubicacion_rm',official_link:'enlace_oficial',no_conflicts:'sin_contradicciones',historico_o_duplicado:'historico_confirmado'};
function reasonDifference(expected,actual){const left=new Set(expected),right=new Set(actual.map(v=>reasonMap[v]??v));if(left.has('funcion_iniciada_o_finalizada'))left.delete('funcion_futura');return {onlyReference:[...left].filter(v=>!right.has(v)).sort(),onlyServer:[...right].filter(v=>!left.has(v)).sort()};}
let saveQueue=Promise.resolve();
function save(){saveQueue=saveQueue.then(async()=>{const artifact={project,evaluatedAt:at,reference:'A.2',referenceBaseCommit:version,referenceFileSha256,server:'radarrisas_diagnose_informational_v1',serverMigration:'202612010004',synthetic,complete:results.length===tasks.length,results:[...results].sort((a,b)=>a.candidateId.localeCompare(b.candidateId)||a.mode.localeCompare(b.mode))};const tmp=output+'.tmp';await writeFile(tmp,JSON.stringify(artifact,null,2)+'\n',{mode:0o600});await rename(tmp,output);});return saveQueue;}
async function worker(){while(cursor<tasks.length){const {row,mode}=tasks[cursor++],v=row.verification ? {...row.verification,yearEvidence:row.year_evidence} : null;
 const a=evaluateInformational({candidate:row.candidate,observation:row.observation,verification:v,identity:row.context.identity,history:row.context.history,now,mode});
 let r;for(let attempt=0;attempt<3;attempt++){try{r=await post('/rest/v1/rpc/radarrisas_diagnose_informational_v1',{p_candidate_id:row.candidate.id,p_mode:mode,p_at:at},token);if(r.status===200)break;if(r.status<500 && r.status!==429)throw new Error(`Diagnóstico rechazado: ${r.status}`);}catch(error){if(attempt===2)throw error;}await new Promise(resolve=>setTimeout(resolve,250*(attempt+1)));}
 if(!r || r.status!==200 || !['eligible','review','blocked'].includes(r.data.classification) || !Array.isArray(r.data.reasons))throw new Error('Respuesta de diagnóstico inválida');
 const expectedReasons=a.reasons.map(x=>x.requirement),reasonDifferences=reasonDifference(expectedReasons,r.data.reasons);
 results.push({candidateId:row.candidate.id,source:row.candidate.ticket_provider,mode,referenceTime:at,expected:a.classification,actual:r.data.classification,expectedReasons,actualReasons:r.data.reasons,reasonDifferences,context:row.context,observationId:row.observation?.id??null,verificationPresent:!!row.verification,dateStatus:row.observation?.date_status??'unknown',temporalState:a.temporal.state,divergent:a.classification!==r.data.classification});
 completed++;if(completed%30===0)await save();
}}
try{await Promise.all(Array.from({length:4},worker));}finally{await save();}
const summary={};for(const r of results){const k=`${r.source} / ${r.mode}`,s=summary[k]??={count:0,eligible:0,review:0,blocked:0,divergences:0};s.count++;s[r.actual]++;if(r.divergent)s.divergences++;}
console.log(JSON.stringify({artifact:output,evaluatedAt:at,comparisons:results.length,divergences:results.filter(r=>r.divergent).length,reasonDifferences:results.filter(r=>r.reasonDifferences.onlyReference.length||r.reasonDifferences.onlyServer.length).length,summary}));
