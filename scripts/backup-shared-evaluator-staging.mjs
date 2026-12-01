import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

if(process.env.RADARRISAS_EXPECTED_SUPABASE_PROJECT!=='stckxqupsgcaifpwpshv')throw new Error('Destino staging no confirmado');
const sql=`select jsonb_build_object(
 'project','stckxqupsgcaifpwpshv',
 'rpc',pg_get_functiondef('public.radarrisas_publish_verified_candidate_v1(uuid,uuid)'::regprocedure),
 'context_builder',case when to_regprocedure('private.radarrisas_evaluation_context_v1(uuid,timestamptz)') is not null then pg_get_functiondef(to_regprocedure('private.radarrisas_evaluation_context_v1(uuid,timestamptz)')) else null end,
 'context_acl',(select coalesce(jsonb_agg(row_to_json(a)),'[]'::jsonb) from aclexplode((select proacl from pg_proc where oid=to_regprocedure('private.radarrisas_evaluation_context_v1(uuid,timestamptz)'))) a),
 'informational_evaluator',case when to_regprocedure('private.radarrisas_informational_v1(jsonb,text,timestamptz)') is not null then pg_get_functiondef(to_regprocedure('private.radarrisas_informational_v1(jsonb,text,timestamptz)')) else null end,
 'evaluator_acl',(select coalesce(jsonb_agg(row_to_json(a)),'[]'::jsonb) from aclexplode((select proacl from pg_proc where oid=to_regprocedure('private.radarrisas_informational_v1(jsonb,text,timestamptz)'))) a),
 'rpc_acl',(select coalesce(jsonb_agg(row_to_json(a)),'[]'::jsonb) from aclexplode((select proacl from pg_proc where oid='public.radarrisas_publish_verified_candidate_v1(uuid,uuid)'::regprocedure)) a),
 'roles',(select coalesce(jsonb_agg(jsonb_build_object('name',rolname,'login',rolcanlogin,'superuser',rolsuper)),'[]'::jsonb) from pg_roles where rolname in ('anon','authenticated','radarrisas_automation','radarrisas_verifier')),
 'config',(select to_jsonb(c) from public.automatic_publishing_config c where singleton),
 'candidates',(select coalesce(jsonb_agg(to_jsonb(c) order by id),'[]'::jsonb) from public.event_candidates c),
 'observations',(select coalesce(jsonb_agg(to_jsonb(o) order by id),'[]'::jsonb) from public.event_evidence_observations o),
 'verifications',(select coalesce(jsonb_agg(to_jsonb(v) order by id),'[]'::jsonb) from public.event_source_verifications v),
 'links',(select coalesce(jsonb_agg(to_jsonb(l)),'[]'::jsonb) from public.event_evidence_links l),
 'ticket_links',(select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from public.event_verified_ticket_links t),
 'year_evidence',(select coalesce(jsonb_agg(to_jsonb(y)),'[]'::jsonb) from public.event_verified_year_evidence y),
 'migration_history',(select coalesce(jsonb_agg(to_jsonb(m) order by version),'[]'::jsonb) from supabase_migrations.schema_migrations m)
) as snapshot`;
const query=spawnSync('supabase',['db','query','--remote=stckxqupsgcaifpwpshv','--read-only',sql],{encoding:'utf8',maxBuffer:64*1024*1024,timeout:60000});
if(query.status!==0)throw new Error('No se pudo leer la instantánea de staging');
const result=JSON.parse(query.stdout), snap=result.rows?.[0]?.snapshot;
if(snap?.project!=='stckxqupsgcaifpwpshv' || snap.config?.mode!=='MANUAL' || snap.config?.enabled!==false || Object.keys(snap.config?.authorized_sources ?? {}).length!==0 || !snap.rpc?.includes('radarrisas_publish_verified_candidate_v1') || !Array.isArray(snap.candidates) || !Array.isArray(snap.observations) || !Array.isArray(snap.verifications))throw new Error('Instantánea o configuración inválida');
const directory=mkdtempSync(join(homedir(),'Library/Application Support/RadarRisas/Staging Backups/b2-before-'),{encoding:'utf8'});
const snapshotPath=join(directory,'snapshot.json'),rpcPath=join(directory,'rpc-before.sql');
writeFileSync(snapshotPath,JSON.stringify(snap),{mode:0o600,flag:'wx'});
writeFileSync(rpcPath,snap.rpc+'\n',{mode:0o600,flag:'wx'});
if(snap.context_builder)writeFileSync(join(directory,'context-before.sql'),snap.context_builder+'\n',{mode:0o600,flag:'wx'});
if(snap.informational_evaluator)writeFileSync(join(directory,'evaluator-before.sql'),snap.informational_evaluator+'\n',{mode:0o600,flag:'wx'});
const saved=JSON.parse(readFileSync(snapshotPath,'utf8'));
if(saved.rpc.trimEnd()!==readFileSync(rpcPath,'utf8').trimEnd() || saved.candidates.length!==snap.candidates.length)throw new Error('Respaldo no pudo verificarse');
if(saved.context_builder && saved.context_builder.trimEnd()!==readFileSync(join(directory,'context-before.sql'),'utf8').trimEnd())throw new Error('Respaldo de constructor no coincide');
if(saved.informational_evaluator && saved.informational_evaluator.trimEnd()!==readFileSync(join(directory,'evaluator-before.sql'),'utf8').trimEnd())throw new Error('Respaldo de evaluador no coincide');
const hash=path=>createHash('sha256').update(readFileSync(path)).digest('hex');
console.log(JSON.stringify({directory,snapshotSha256:hash(snapshotPath),rpcSha256:hash(rpcPath),candidates:saved.candidates.length,observations:saved.observations.length,verifications:saved.verifications.length,migrations:saved.migration_history.length}));
