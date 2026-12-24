import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Only an isolated, networkless Docker database. Never connects to Supabase.
const backup=process.env.RADARRISAS_RECOVERY_BACKUP;
const expected=process.env.RADARRISAS_RECOVERY_EXPECTED_SHA256;
if(!backup?.includes('/RadarRisas/Staging Backups/') || !backup.endsWith('/staging.dump') || !/^[a-f0-9]{64}$/.test(expected??'') || createHash('sha256').update(readFileSync(backup)).digest('hex')!==expected)throw new Error('Respaldo privado o huella incorrectos');
const name=`radarrisas-b4-test-${randomUUID().slice(0,8)}`;
function run(args,{input,allowFailure=false}={}){const r=spawnSync('docker',args,{encoding:'utf8',input,maxBuffer:8*1024*1024});if(r.status!==0&&!allowFailure)throw new Error(`Docker test failed: ${(r.stderr||'').slice(0,1500)}`);return r;}
function sql(statement){return run(['exec','-i',name,'psql','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-qAt'],{input:statement}).stdout.trim();}
const tables=['private.radarrisas_automation_principals','private.radarrisas_verifier_principals','public.admin_users','public.automatic_publishing_config','public.automatic_publishing_config_history','public.automatic_publishing_decisions','public.candidate_identity_review','public.event_candidates','public.event_commercial_observations','public.event_evidence_links','public.event_evidence_observations','public.event_source_verifications','public.event_verified_ticket_links','public.event_verified_year_evidence','public.events','public.events_archive'];
const digestQuery='select jsonb_agg(x order by tbl) from ('+tables.map(t=>`select '${t}' tbl,count(*) n,md5(coalesce(string_agg(md5(to_jsonb(v)::text),',' order by md5(to_jsonb(v)::text)),'')) digest from ${t} v`).join(' union all ')+') x';
function closed(){if(sql("select mode||'|'||enabled::text||'|'||authorized_sources::text from public.automatic_publishing_config where singleton")!=='MANUAL|false|{}')throw new Error('La configuración dejó de estar cerrada');}
function assertUnchanged(digest,stage){if(sql(digestQuery)!==digest)throw new Error(`Datos alterados en ${stage}`);closed();}
function permissions(){const v=sql("select has_function_privilege('anon','public.radarrisas_publish_verified_candidate_v1(uuid,uuid)','execute'),has_function_privilege('authenticated','public.radarrisas_publish_verified_candidate_v1(uuid,uuid)','execute'),has_function_privilege('radarrisas_automation','public.radarrisas_publish_verified_candidate_v1(uuid,uuid)','execute'),has_function_privilege('radarrisas_verifier','public.radarrisas_publish_verified_candidate_v1(uuid,uuid)','execute'),has_function_privilege('radarrisas_verifier','private.radarrisas_informational_v1(jsonb,text,timestamptz)','execute'),has_function_privilege('radarrisas_verifier','private.radarrisas_evaluation_context_v1(uuid,timestamptz)','execute')");if(v!=='f|f|f|t|f|f')throw new Error(`Permisos inesperados: ${v}`);}
let started=false;
try{
 run(['run','--detach','--name',name,'--network','none','-e','POSTGRES_HOST_AUTH_METHOD=trust','--mount',`type=bind,src=${backup},dst=/backup.dump,readonly`,'postgres:17-alpine']);started=true;
 let ready=false;for(let i=0;i<40;i++){if(run(['exec',name,'pg_isready','-U','postgres'],{allowFailure:true}).status===0){ready=true;break;}await new Promise(r=>setTimeout(r,250));}if(!ready)throw new Error('PostgreSQL local no disponible');
 sql(`drop schema public; create role anon nologin; create role authenticated nologin; create role authenticator nologin; create role service_role nologin bypassrls; create role supabase_admin nologin; create role supabase_auth_admin nologin; create role radarrisas_automation nologin; create role radarrisas_verifier nologin; create schema auth; create table auth.users(id uuid primary key); create function auth.jwt() returns jsonb language sql stable as 'select coalesce(nullif(current_setting(''request.jwt.claims'',true),''''),''{}'')::jsonb'; create function auth.uid() returns uuid language sql stable as 'select nullif(auth.jwt()->>''sub'','''')::uuid';`);
 for(const section of ['pre-data','data'])run(['exec',name,'pg_restore','-U','postgres','-d','postgres','--no-owner',`--section=${section}`,'--exit-on-error','/backup.dump']);
 sql(`insert into auth.users(id) select user_id from private.radarrisas_automation_principals union select user_id from private.radarrisas_verifier_principals union select user_id from public.admin_users union select verifier_user_id from public.event_source_verifications union select verifier_user_id from public.event_verified_ticket_links union select verifier_user_id from public.event_verified_year_evidence on conflict do nothing;`);
 run(['exec',name,'pg_restore','-U','postgres','-d','postgres','--no-owner','--section=post-data','--exit-on-error','/backup.dump']);
 const baseline=sql(digestQuery), history=sql('select count(*) from supabase_migrations.schema_migrations');closed();permissions();
 if(sql("select max(version) from supabase_migrations.schema_migrations")!=='202612010004')throw new Error('Historial inicial inesperado');
 // Exercise emergency shutdown only inside a rolled-back local transaction.
 sql(`begin;
  select set_config('request.jwt.claims',json_build_object('sub',(select user_id from public.admin_users limit 1),'role','authenticated')::text,true);
  set local role authenticated;
  select public.radarrisas_set_automatic_publishing_config_v1('HYBRID',true,'a2-v1','{"Ticketplus":true}'::jsonb);
  select public.radarrisas_set_automatic_publishing_config_v1('MANUAL',false,'a2-v1','{}'::jsonb);
  reset role;
  do $$ begin if not exists(select 1 from public.automatic_publishing_config where singleton and mode='MANUAL' and not enabled and authorized_sources='{}'::jsonb) then raise exception 'Shutdown failed'; end if; end $$;
  rollback;`);
 assertUnchanged(baseline,'desactivación local');
 const lockdown=readFileSync(resolve('supabase/migrations/202612010005_emergency_publish_lockdown.sql'),'utf8');
 const rejectOpen=run(['exec','-i',name,'psql','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-qAt'],{input:`begin; update public.automatic_publishing_config set mode='HYBRID',enabled=true,authorized_sources='{}'::jsonb where singleton; ${lockdown} rollback;`,allowFailure:true});
 if(rejectOpen.status===0 || !rejectOpen.stderr.includes('Recovery requires MANUAL'))throw new Error('La migración no rechazó configuración abierta');
 assertUnchanged(baseline,'precondición de configuración');
 // Both operations and their local history markers run in a transaction.
 sql('begin; '+lockdown+"\ninsert into supabase_migrations.schema_migrations(version,name) values('202612010005','emergency_publish_lockdown'); commit;");
 assertUnchanged(baseline,'lockdown');permissions();
 if(sql("select count(*) from supabase_migrations.schema_migrations")!==String(Number(history)+1))throw new Error('Historial de lockdown incorrecto');
 const blocked=run(['exec','-i',name,'psql','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-qAt'],{input:"set role radarrisas_verifier; select public.radarrisas_publish_verified_candidate_v1(gen_random_uuid(),gen_random_uuid());",allowFailure:true});
 if(blocked.status===0 || !blocked.stderr.includes('locked down for recovery'))throw new Error('Lockdown no bloqueó publicación');
 assertUnchanged(baseline,'rechazo de publicación');
 sql('begin; '+readFileSync(resolve('supabase/migrations/202612010006_restore_validated_publish_engine.sql'),'utf8')+"\ninsert into supabase_migrations.schema_migrations(version,name) values('202612010006','restore_validated_publish_engine'); commit;");
 assertUnchanged(baseline,'restablecimiento');permissions();
 if(sql("select count(*) from supabase_migrations.schema_migrations")!==String(Number(history)+2))throw new Error('Historial de restablecimiento incorrecto');
 const definitions=sql("select md5(pg_get_functiondef('public.radarrisas_publish_verified_candidate_v1(uuid,uuid)'::regprocedure)),md5(pg_get_functiondef('private.radarrisas_evaluation_context_v1(uuid,timestamptz)'::regprocedure)),md5(pg_get_functiondef('private.radarrisas_informational_v1(jsonb,text,timestamptz)'::regprocedure))");
 if(definitions!=='8bc65d6a553b05b1604edbdb798ad37f|a47df5a03ee006b3b6867b850a3ac980|06311762373c19b94688a2765fdacfc9')throw new Error('Definiciones finales distintas');
 const rejectRerun=run(['exec','-i',name,'psql','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-qAt'],{input:'begin; '+readFileSync(resolve('supabase/migrations/202612010006_restore_validated_publish_engine.sql'),'utf8')+' rollback;',allowFailure:true});
 if(rejectRerun.status===0 || !rejectRerun.stderr.includes('Unexpected lockdown'))throw new Error('El restablecimiento no rechazó el estado equivocado');
 assertUnchanged(baseline,'rechazo de reejecución');permissions();
 console.log(JSON.stringify({localNetwork:'none',tablesVerified:tables.length,initialMigrations:Number(history),finalMigrations:Number(history)+2,shutdownTested:true,openConfigRejected:true,lockdownDenied:true,wrongRestoreRejected:true,permissions:true,unchanged:true,definitions:true}));
}finally{if(started)run(['rm','-f',name]);}
