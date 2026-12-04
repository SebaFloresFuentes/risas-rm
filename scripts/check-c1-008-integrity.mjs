import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const project='stckxqupsgcaifpwpshv',dir=process.env.RADARRISAS_C1_008_BACKUP_DIR,phase=process.env.RADARRISAS_C1_008_PHASE;
if(process.env.RADARRISAS_EXPECTED_SUPABASE_PROJECT!==project || !/^\/Users\/[^/]+\/Library\/Application Support\/RadarRisas\/Staging Backups\/c1-008-before-[A-Za-z0-9]+$/.test(dir??'') || !['before','unregistered','after'].includes(phase))throw new Error('Destino, respaldo o fase inválidos');
const tables=['private.radarrisas_automation_principals','private.radarrisas_verifier_principals','public.admin_users','public.automatic_publishing_config','public.automatic_publishing_config_history','public.automatic_publishing_decisions','public.candidate_identity_review','public.event_candidates','public.event_commercial_observations','public.event_evidence_links','public.event_evidence_observations','public.event_source_verifications','public.event_verified_ticket_links','public.event_verified_year_evidence','public.events','public.events_archive'];
const parts=tables.map(t=>`select '${t}' tbl,count(*) n,md5(coalesce(string_agg(md5(to_jsonb(v)::text),',' order by md5(to_jsonb(v)::text)),'')) digest from ${t} v`).join(' union all ');
const sql=`select jsonb_build_object('tables',(select jsonb_agg(x order by tbl) from (${parts}) x),'config',(select to_jsonb(c) from public.automatic_publishing_config c where singleton),'migrations',(select jsonb_agg(version order by version) from supabase_migrations.schema_migrations),'functions',(select jsonb_agg(jsonb_build_object('signature',p.oid::regprocedure::text,'definition',pg_get_functiondef(p.oid),'acl',p.proacl::text) order by p.oid::regprocedure::text) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where (n.nspname='private' and p.proname in ('radarrisas_evaluation_context_v1','radarrisas_informational_v1')) or (n.nspname='public' and p.proname in ('radarrisas_publish_verified_candidate_v1','radarrisas_diagnose_informational_v1','radarrisas_set_automatic_publishing_config_v1','radarrisas_admin_update_config_v1','radarrisas_admin_emergency_stop_v1','radarrisas_admin_diagnose_v1'))),'roles',(select jsonb_agg(jsonb_build_object('name',rolname,'login',rolcanlogin,'superuser',rolsuper,'bypassrls',rolbypassrls) order by rolname) from pg_roles where rolname in ('anon','authenticated','service_role','authenticator','supabase_auth_admin','supabase_admin','radarrisas_automation','radarrisas_verifier'))) snapshot`;
function query(q){const raw=execFileSync('supabase',['db','query',`--remote=${project}`,'--read-only',q],{encoding:'utf8',maxBuffer:4*1024*1024});return JSON.parse(raw.slice(raw.indexOf('{'))).rows;}
const current=query(sql)[0].snapshot;
current.memberships=query("select parent.rolname as granted_role,member.rolname as member,grantor.rolname as grantor,m.admin_option,m.inherit_option,m.set_option from pg_auth_members m join pg_roles parent on parent.oid=m.roleid join pg_roles member on member.oid=m.member join pg_roles grantor on grantor.oid=m.grantor where parent.rolname in ('anon','authenticated','service_role','radarrisas_automation','radarrisas_verifier') order by 1,2,3");
const canonical=x=>JSON.stringify(x,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))):v);
if(current.config?.mode!=='MANUAL'||current.config.enabled!==false||Object.keys(current.config.authorized_sources??{}).length!==0)throw new Error('Motor no está cerrado');
const file=`${dir}/manifest.json`;
if(phase==='before'){
 if(current.migrations.at(-1)!=='202612010007')throw new Error('Historial inicial inesperado');
 writeFileSync(file,JSON.stringify({project,...current},null,2)+'\n',{mode:0o600,flag:'wx'});
}else{
 const before=JSON.parse(readFileSync(file,'utf8'));
 if(before.project!==project || canonical(current.roles)!==canonical(before.roles)||canonical(current.memberships)!==canonical(before.memberships))throw new Error('Roles cambiaron');
 const expected=phase==='unregistered'?before.migrations:[...before.migrations,'202612010008'];
 if(canonical(current.migrations)!==canonical(expected))throw new Error('Historial inesperado');
 for(const f of current.functions){const old=before.functions.find(x=>x.signature===f.signature);if(!old||old.acl!==f.acl||(!f.signature.startsWith('radarrisas_admin_update_config_v1(')&&old.definition!==f.definition))throw new Error(`Función o ACL alterada: ${f.signature}`);if(f.signature.startsWith('radarrisas_admin_update_config_v1(')&&!f.definition.includes("'PT409'"))throw new Error('Corrección no instalada');}
 if(current.functions.length!==before.functions.length)throw new Error('Funciones inesperadas');
 for(const row of current.tables){if(['public.automatic_publishing_config','public.automatic_publishing_config_history'].includes(row.tbl))continue;const prior=before.tables.find(x=>x.tbl===row.tbl);if(canonical(row)!==canonical(prior))throw new Error(`Integridad alterada: ${row.tbl}`);}
}
console.log(JSON.stringify({phase,project,tables:current.tables.map(({tbl,n})=>({table:tbl,count:n})),functions:current.functions.length,migrations:current.migrations.length,mode:current.config.mode,enabled:current.config.enabled,revision:current.config.revision}));
