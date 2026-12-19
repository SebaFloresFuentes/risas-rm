-- SOLO LECTURA. Línea base y comprobaciones de entorno del procedimiento P0 de staging. Salida: clave|valor.
-- Huellas de contenido editorial SEPARADAS de las de estado de archivado.
select 'engine|' || mode || '|' || enabled || '|' || authorized_sources::text || '|rev' || revision from public.automatic_publishing_config;
select 'fp_events_editorial|' || count(*) || '|' || md5(coalesce(string_agg((to_jsonb(e) - 'archived_at' - 'updated_at')::text, '|' order by e.id), '')) from public.events e;
select 'fp_events_archive_state|' || count(*) filter (where archived_at is not null) || '|' || md5(coalesce(string_agg(e.id::text || ':' || coalesce(e.archived_at::text, '-') || ':' || e.updated_at::text, '|' order by e.id), '')) from public.events e;
select 'fp_events_archive_table|' || count(*) || '|' || md5(coalesce(string_agg(t::text, '|' order by t::text), '')) from public.events_archive t;
select 'fp_candidates|' || count(*) || '|' || md5(coalesce(string_agg(to_jsonb(c)::text, '|' order by c.id), '')) from public.event_candidates c;
select 'fp_identity_links|' || count(*) || '|' || md5(coalesce(string_agg(to_jsonb(l)::text, '|' order by l.id), '')) from public.event_candidate_identity_links l;
select 'fp_identity_syncs|' || count(*) || '|' || md5(coalesce(string_agg(to_jsonb(s)::text, '|' order by s.id), '')) from public.event_candidate_identity_syncs s;
select 'fp_decisions|' || count(*) || '|' || md5(coalesce(string_agg(to_jsonb(d)::text, '|' order by d.id), '')) from public.automatic_publishing_decisions d;
select 'fp_config|' || count(*) || '|' || md5(coalesce(string_agg(to_jsonb(c)::text, '|'), '')) from public.automatic_publishing_config c;
select 'fp_config_history|' || count(*) || '|' || md5(coalesce(string_agg(to_jsonb(h)::text, '|' order by h.revision), '')) from public.automatic_publishing_config_history h;
select 'fp_schema_migrations|' || count(*) || '|' || md5(string_agg(version, '|' order by version)) from supabase_migrations.schema_migrations;
select 'migration_present|' || v || '|' || exists (select 1 from supabase_migrations.schema_migrations where version = v)::text from unnest(array['202612190001','202612200001','202612200002','202612070003','202612070004','20261213013840']) v;
-- pg_cron, propietarios y permisos
select 'pg_cron_available|' || coalesce((select default_version from pg_available_extensions where name = 'pg_cron'), 'no');
select 'pg_cron_installed|' || coalesce((select extversion from pg_extension where extname = 'pg_cron'), 'no');
select 'pg_cron_preloaded|' || (current_setting('shared_preload_libraries') ~ 'pg_cron')::text;
select 'cron_database|' || coalesce(current_setting('cron.database_name', true), 'n/a');
select 'cron_schema|' || (to_regnamespace('cron') is not null)::text;
select 'cron_jobs|' || case when to_regclass('cron.job') is null then 'n/a' else (xpath('/row/c/text()', query_to_xml('select count(*) as c from cron.job', false, true, '')))[1]::text end;
select 'role|' || current_user || '|super=' || (select rolsuper::text from pg_roles where rolname = current_user) || '|dbcreate=' || has_database_privilege(current_user, current_database(), 'create')::text;
select 'archive_fn|' || p.oid::regprocedure::text || '|' || pg_get_userbyid(p.proowner) || '|secdef=' || p.prosecdef::text || '|' || coalesce(p.proacl::text, 'null')
  from pg_proc p where p.proname in ('archive_expired_events', 'radarrisas_archive_expired_events_v1', 'radarrisas_archive_finished_performances_v2', 'radarrisas_archive_finished_v1') order by 1;
select 'db_size|' || pg_size_pretty(pg_database_size(current_database()));
-- Elegibilidad del primer ciclo (regla de 202612190001, America/Santiago, +120 min; sin hora: fin del día civil)
select 'archive_eligible_now|' || count(*) from public.events e where e.archived_at is null and (case when e.event_time is null then ((e.event_date + 1)::timestamp at time zone 'America/Santiago') else ((e.event_date + e.event_time) at time zone 'America/Santiago') + interval '120 minutes' end) <= now();
select 'archive_next_eligible_utc|' || coalesce(min(case when e.event_time is null then ((e.event_date + 1)::timestamp at time zone 'America/Santiago') else ((e.event_date + e.event_time) at time zone 'America/Santiago') + interval '120 minutes' end)::text, 'ninguno') from public.events e where e.archived_at is null;
-- Máquina de estados del archivado (A1/A2a/A2b/A3): sonda de solo lectura
select 'archive_probe|cron=' || coalesce((select extversion from pg_extension where extname = 'pg_cron'), 'no')
  || '|jobs=' || case when to_regclass('cron.job') is null then 'na' else (xpath('/row/c/text()', query_to_xml('select count(*) as c from cron.job', false, true, '')))[1]::text end
  || '|named=' || case when to_regclass('cron.job') is null then 'na' else (xpath('/row/c/text()', query_to_xml($q$select count(*) as c from cron.job where jobname = 'radarrisas-archive-expired-events'$q$, false, true, '')))[1]::text end
  || '|registered=' || exists (select 1 from supabase_migrations.schema_migrations where version = '202612190001')::text
  || '|fn=' || (to_regprocedure('private.radarrisas_archive_finished_v1(timestamp with time zone)') is not null)::text
  || '|marker=' || (coalesce(obj_description(to_regprocedure('private.radarrisas_archive_finished_v1(timestamp with time zone)'), 'pg_proc'), '') like 'P0-A2B|%')::text
  || '|runs_ok=' || case when to_regclass('cron.job_run_details') is null then 'na' else (xpath('/row/c/text()', query_to_xml($q$select count(*) as c from cron.job_run_details where status = 'succeeded'$q$, false, true, '')))[1]::text end;
select x::text from unnest(case when to_regclass('cron.job') is null then array[]::xml[] else xpath('/table/row/c/text()', query_to_xml($q$select 'archive_job|' || jobid || '|' || schedule || '|active=' || active || '|' || command as c from cron.job where jobname = 'radarrisas-archive-expired-events'$q$, false, false, '')) end) x;
select 'archive_marker|' || coalesce(nullif(obj_description(to_regprocedure('private.radarrisas_archive_finished_v1(timestamp with time zone)'), 'pg_proc'), ''), 'none');
select 'archive_eligible_md5|' || md5(coalesce(string_agg(e.id::text, ',' order by e.id), '')) from public.events e where e.archived_at is null and (case when e.event_time is null then ((e.event_date + 1)::timestamp at time zone 'America/Santiago') else ((e.event_date + e.event_time) at time zone 'America/Santiago') + interval '120 minutes' end) <= now();
select 'fp_archive_legacy_defs|' || md5(coalesce(string_agg(pg_get_functiondef(p.oid) || pg_get_userbyid(p.proowner), '|' order by p.proname), '')) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('archive_expired_events', 'radarrisas_archive_expired_events_v1', 'radarrisas_archive_finished_performances_v2');
select 'archive_legacy_acl|' || coalesce(string_agg(p.proname || '=' || coalesce(p.proacl::text, 'null'), ';' order by p.proname), '') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('archive_expired_events', 'radarrisas_archive_expired_events_v1', 'radarrisas_archive_finished_performances_v2');
-- Objetos de las migraciones nuevas (antes de aplicar: ausentes salvo D5-sync)
select 'lock_table_present|' || (to_regclass('private.radarrisas_engine_lock_v1') is not null)::text;
select 'lock_status_fn_present|' || (to_regprocedure('public.radarrisas_engine_lock_status_v1()') is not null)::text;
select 'archive_rule_fn_present|' || (to_regprocedure('private.radarrisas_archive_finished_v1(timestamp with time zone)') is not null)::text;
select 'd5sync_fingerprint|' || count(*) || '|' || md5(string_agg(line, E'\n' order by line collate "C")) from (
select kind || '|' || name || '|' || h as line from (
  select 'function' kind, p.oid::regprocedure::text name,
         md5(pg_get_functiondef(p.oid) || '|' || p.prosecdef::text || '|' || coalesce(p.proconfig::text, '') || '|' || coalesce(p.proacl::text, '') || '|' || pg_get_userbyid(p.proowner)) h
    from pg_proc p where p.pronamespace = 'private'::regnamespace
     and p.proname in ('radarrisas_identity_syncs_immutable_v1','radarrisas_apply_identity_sync_v1','radarrisas_withdraw_identity_sync_v1','radarrisas_identity_links_sync_trigger_v1','radarrisas_evidence_link_identity_guard_v1','radarrisas_backfill_identity_columns_v1','radarrisas_rollback_identity_sync_v1')
  union all
  select 'trigger', t.tgrelid::regclass::text || '.' || t.tgname, md5(pg_get_triggerdef(t.oid) || '|' || t.tgenabled::text)
    from pg_trigger t where not t.tgisinternal
     and t.tgname in ('event_candidate_identity_links_sync_ins','event_candidate_identity_links_sync_rev','event_evidence_links_identity_guard','event_candidate_identity_syncs_immutable')
  union all
  select 'column', a.attname, md5(format_type(a.atttypid, a.atttypmod) || '|' || a.attnotnull::text || '|' || coalesce(pg_get_expr(d.adbin, d.adrelid), ''))
    from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
   where a.attrelid = to_regclass('public.event_candidate_identity_syncs') and a.attnum > 0 and not a.attisdropped
  union all
  select 'constraint', c.conname, md5(pg_get_constraintdef(c.oid)) from pg_constraint c where c.conrelid = to_regclass('public.event_candidate_identity_syncs')
  union all
  select 'index', i.indexname, md5(i.indexdef) from pg_indexes i where i.schemaname = 'public' and i.tablename = 'event_candidate_identity_syncs'
  union all
  select 'policy', p.policyname, md5(p.roles::text || '|' || p.cmd || '|' || coalesce(p.qual, '') || '|' || coalesce(p.with_check, '')) from pg_policies p where p.schemaname = 'public' and p.tablename = 'event_candidate_identity_syncs'
  union all
  select 'table', c.relname, md5(c.relrowsecurity::text || '|' || coalesce(c.relacl::text, '') || '|' || pg_get_userbyid(c.relowner)) from pg_class c where c.oid = to_regclass('public.event_candidate_identity_syncs')
) q
) fp;
