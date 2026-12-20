-- SOLO LECTURA. Comprobaciones específicas de PRODUCCIÓN tras la cadena completa (estado P5). Complementa a p0-catalogue-check.sql.
begin read only;
with c(name, ok) as (
  select 'estado: 6 migraciones originales + 5 de v1.0 registradas', (select count(*) = 11 from supabase_migrations.schema_migrations where version in ('202611240000','202611250001','202611250002','202611250003','202611250004','202611250005','202612080001','202612190001','202612200001','202612200002','202612200003'))
  union all select 'RPC directa de configuración: ningún rol de API ni de automatización puede ejecutarla', (select not exists (select 1 from unnest(array['anon','authenticated','service_role','radarrisas_automation','radarrisas_verifier']) r where has_function_privilege(r, 'public.radarrisas_set_automatic_publishing_config_v1(text,boolean,text,jsonb)', 'execute')))
  union all select 'RPC administrativa de configuración: solo authenticated', (select has_function_privilege('authenticated', 'public.radarrisas_admin_update_config_v1(bigint,text,boolean,text,jsonb)', 'execute') and not has_function_privilege('anon', 'public.radarrisas_admin_update_config_v1(bigint,text,boolean,text,jsonb)', 'execute'))
  union all select 'anon no ejecuta ninguna RPC radarrisas_admin_*', (select not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'radarrisas\_admin\_%' escape '\' and has_function_privilege('anon', p.oid, 'execute')))
  union all select 'anon no ejecuta funciones de publicación, ingesta ni verificación', (select not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like '%publish%' or p.proname like '%ingest%' or p.proname like '%verif%') and has_function_privilege('anon', p.oid, 'execute')))
  union all select 'job heredado ausente: un único job de archivado */15', (select count(*) = 1 from cron.job where jobname = 'radarrisas-archive-expired-events' and schedule = '*/15 * * * *' and active and command = 'SELECT private.radarrisas_archive_finished_v1();') and (select count(*) = 1 from cron.job)
  union all select 'rol verificador sin inicio de sesión y sin atributos privilegiados', (select count(*) = 1 and bool_and(not rolcanlogin and not rolsuper and not rolbypassrls) from pg_roles where rolname = 'radarrisas_verifier')
  union all select 'automatización: ningún trabajo cron ni función publica sin MANUAL', (select mode = 'MANUAL' and not enabled and authorized_sources = '{}'::jsonb from public.automatic_publishing_config)
  union all select 'sin decisiones automáticas ni verificaciones', (select count(*) = 0 from public.automatic_publishing_decisions)
  union all select 'RLS activa en todas las tablas de public', (select bool_and(relrowsecurity) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r')
)
select 'check|' || name || '|ok|' || coalesce(ok, false)::text from c
union all select 'postcheck_ok|' || bool_and(coalesce(ok, false))::text from c;
rollback;
