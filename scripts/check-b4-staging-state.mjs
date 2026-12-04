import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

// Read-only comparison with a private pre-recovery manifest. No row data is printed.
const project='stckxqupsgcaifpwpshv',dir=process.env.RADARRISAS_B4_BACKUP_DIR,phase=process.env.RADARRISAS_B4_PHASE;
if(process.env.RADARRISAS_EXPECTED_SUPABASE_PROJECT!==project || !dir?.includes('/RadarRisas/Staging Backups/b4-before-') || !['before','lockdown_unregistered','lockdown','restored_unregistered','restored'].includes(phase))throw new Error('Destino, respaldo o fase incorrectos');
const baseline=JSON.parse(readFileSync(`${dir}/manifest.json`,'utf8'));
const memberships=JSON.parse(readFileSync(`${dir}/role-memberships.json`,'utf8'));
if(baseline.project!==project || !Array.isArray(baseline.tables))throw new Error('Manifiesto incorrecto');
const tables=baseline.tables.map(t=>t.tbl).filter(t=>t!=='supabase_migrations.schema_migrations');
if(tables.length!==16 || tables.some(t=>!/^(public|private)\.[a-z_]+$/.test(t)))throw new Error('Tablas inesperadas');
function query(sql){const out=execFileSync('supabase',['db','query',`--remote=${project}`,'--read-only',sql],{encoding:'utf8',maxBuffer:4*1024*1024});return JSON.parse(out.slice(out.indexOf('{'))).rows;}
const auditRun=process.env.RADARRISAS_B4_AUDIT_RUN_ID;
if(auditRun && !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(auditRun))throw new Error('ID de auditoría inválido');
const tableSql=tables.map(t=>`select '${t}' tbl,count(*) n,md5(coalesce(string_agg(md5(to_jsonb(v)::text),',' order by md5(to_jsonb(v)::text)),'')) digest from ${t} v${auditRun && t==='public.automatic_publishing_decisions'?` where run_id is distinct from '${auditRun}'::uuid`:''}`).join(' union all ');
const data=query(`select jsonb_agg(x order by tbl) as result from (${tableSql}) x`)[0].result;
const same=(a,b)=>JSON.stringify(a,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([x],[y])=>x.localeCompare(y))):v)===JSON.stringify(b,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([x],[y])=>x.localeCompare(y))):v);
for(const t of data){const old=baseline.tables.find(x=>x.tbl===t.tbl);if(!same(t,old))throw new Error(`Cambio en tabla ${t.tbl}`);}
const version=query('select version from supabase_migrations.schema_migrations order by version').map(r=>r.version);
const expected=[...baseline.migrations,...(['before','lockdown_unregistered'].includes(phase)?[]:['lockdown','restored_unregistered'].includes(phase)?['202612010005']:['202612010005','202612010006'])];
if(!same(version,expected))throw new Error('Historial de migraciones no coincide');
const roles=query("select rolname as name,rolcanlogin as login,rolsuper as superuser,rolbypassrls as bypassrls from pg_roles where rolname in ('anon','authenticated','service_role','authenticator','supabase_auth_admin','supabase_admin','radarrisas_automation','radarrisas_verifier') order by rolname");
if(!same(roles,baseline.roles))throw new Error('Roles cambiaron');
const grants=query("select parent.rolname as granted_role,member.rolname as member,grantor.rolname as grantor,m.admin_option,m.inherit_option,m.set_option from pg_auth_members m join pg_roles parent on parent.oid=m.roleid join pg_roles member on member.oid=m.member join pg_roles grantor on grantor.oid=m.grantor where parent.rolname in ('anon','authenticated','service_role','radarrisas_automation','radarrisas_verifier') order by 1,2,3");
if(!same(grants,memberships))throw new Error('Pertenencias de roles cambiaron');
const functions=query("select p.oid::regprocedure::text as signature,md5(pg_get_functiondef(p.oid)) as definition_md5,p.proacl::text as acl from pg_proc p join pg_namespace n on n.oid=p.pronamespace where (n.nspname='private' and p.proname in ('radarrisas_evaluation_context_v1','radarrisas_informational_v1')) or (n.nspname='public' and p.proname in ('radarrisas_publish_verified_candidate_v1','radarrisas_diagnose_informational_v1','radarrisas_set_automatic_publishing_config_v1')) order by p.oid::regprocedure::text");
for(const f of functions){const old=baseline.functions.find(x=>x.signature===f.signature);if(!old || f.acl!==old.acl || f.definition_md5!==(['lockdown','lockdown_unregistered'].includes(phase)&&f.signature.startsWith('radarrisas_publish_verified_candidate_v1(')?'10c5a73e3fdba24b0cd05f3b6a5a0032':old.definition_md5))throw new Error(`Función o ACL inesperada: ${f.signature}`);}
if(functions.length!==baseline.functions.length)throw new Error('Número de funciones inesperado');
const status=query("select (select mode||'|'||enabled::text||'|'||authorized_sources::text from public.automatic_publishing_config where singleton) config,(select count(*) from public.events where source_url like 'https://ticketplus.cl/events/qa-sandbox-%' and verified and archived_at is null) active_synthetic_events,(select count(*) from pg_trigger where not tgisinternal and tgname like 'radarrisas_b3_guard%') guard_triggers,to_regclass('private.radarrisas_b3_synthetic_allowlist') is null guard_removed")[0];
if(status.config!=='MANUAL|false|{}' || status.active_synthetic_events!==0 || status.guard_triggers!==0 || !status.guard_removed)throw new Error('Configuración o aislamiento inesperados');
console.log(JSON.stringify({phase,project,tables:data.length,functions:functions.length,roles:roles.length,memberships:grants.length,migrations:version.length,status}));
