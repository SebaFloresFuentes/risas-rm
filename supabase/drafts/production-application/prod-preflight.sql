-- SOLO LECTURA. Línea base de PRODUCCIÓN (o de su copia restaurada) antes y después de cada fase. Una línea «clave|valor» por dato.
-- Se ejecuta dentro de una transacción de solo lectura; no crea objetos ni escribe. Las huellas excluyen los datos que escriben
-- los flujos comerciales (precio, estado de disponibilidad, archivado) para que antes/después sean comparables entre fases.
begin read only;
select 'db|' || current_database();
select 'read_only|' || current_setting('transaction_read_only');
select 'server|' || current_setting('server_version_num');
select 'now_utc|' || to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') || '|minuto=' || extract(minute from now() at time zone 'utc')::int;
select 'migrations|' || count(*) || '|' || coalesce(max(version), '-') from supabase_migrations.schema_migrations;
select 'migrations_list|' || coalesce(string_agg(version, ',' order by version), '') from supabase_migrations.schema_migrations;
select 'mig_cols|' || string_agg(column_name || ':' || data_type, ',' order by column_name) from information_schema.columns where table_schema = 'supabase_migrations' and table_name = 'schema_migrations';
select 'role|' || current_user || '|super=' || (select rolsuper::text from pg_roles where rolname = current_user);
select 'cron|' || coalesce((select extversion from pg_extension where extname = 'pg_cron'), 'no');
select 'cron_job|' || jobid || '|' || jobname || '|' || schedule || '|active=' || active || '|' || command from cron.job order by jobid;
select 'cron_jobs|' || count(*) from cron.job;
select 'cron_runs|' || count(*) filter (where status = 'succeeded') || '/' || count(*) || '|' || coalesce(max(start_time)::text, '-') from cron.job_run_details;
select 'obj_consolidada|' || (to_regclass('public.automatic_publishing_config') is not null)::text;
select 'obj_archivado|' || (to_regprocedure('private.radarrisas_archive_finished_v1(timestamptz)') is not null)::text;
select 'obj_cerrojo|' || (to_regclass('private.radarrisas_engine_lock_v1') is not null)::text;
select 'obj_d5sync|' || (to_regclass('public.event_candidate_identity_syncs') is not null)::text;
select 'setter_acl|' || coalesce((select coalesce(p.proacl::text, 'default') from pg_proc p where p.oid = to_regprocedure('public.radarrisas_set_automatic_publishing_config_v1(text,boolean,text,jsonb)')), 'absent');
select 'engine|' || case when to_regclass('public.automatic_publishing_config') is null then 'absent' else
  (xpath('/row/v/text()', query_to_xml('select mode || ''|'' || enabled::text || ''|'' || authorized_sources::text || ''|rev'' || revision as v from public.automatic_publishing_config', false, true, '')))[1]::text end;
select 'lock|' || case when to_regclass('private.radarrisas_engine_lock_v1') is null then 'absent' else
  (xpath('/row/v/text()', query_to_xml('select ''released='' || released::text as v from private.radarrisas_engine_lock_v1', false, true, '')))[1]::text end;
select 'counts|events=' || (select count(*) from public.events) || '|archived=' || (select count(*) from public.events where archived_at is not null)
  || '|candidates=' || (select count(*) from public.event_candidates) || '|admins=' || (select count(*) from public.admin_users)
  || '|principals=' || (select count(*) from private.radarrisas_automation_principals);
-- Huellas protegidas (estables entre fases)
select 'fp_events_editorial|' || count(*) || '|' || md5(coalesce(string_agg((select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from jsonb_each(to_jsonb(e)) as x(k, v)
  where k = any(array['id','comedian','show','event_date','event_time','venue','venue_address','comuna','ticket_provider','ticket_url','source_url','slug','image_url','featured','verified','organizer','description']))::text, chr(10) order by e.id), '')) from public.events e;
select 'fp_events_archive_state|' || count(*) filter (where archived_at is not null) || '|' || md5(coalesce(string_agg(e.id::text || ':' || coalesce(e.archived_at::text, '-'), '|' order by e.id), '')) from public.events e;
-- Solo las 19 columnas de producción antes de la consolidada (esta añade columnas de identidad de origen)
select 'fp_candidates|' || count(*) || '|' || md5(coalesce(string_agg((select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from jsonb_each(to_jsonb(c)) as x(k, v)
  where k = any(array['id','comedian','show','event_date','event_time','venue','venue_address','comuna','price_from','ticket_provider','ticket_url','source_url','source_checked_at','review_status','editorial_notes','published_event_id','created_at','updated_at','discovery_key']))::text, chr(10) order by c.id), '')) from public.event_candidates c;
select 'fp_events_archive|' || count(*) || '|' || md5(coalesce(string_agg(t::text, chr(10) order by t::text), '')) from public.events_archive t;
select 'fp_admin_users|' || count(*) || '|' || md5(coalesce(string_agg(t::text, chr(10) order by t::text), '')) from public.admin_users t;
select 'fp_principals|' || count(*) || '|' || md5(coalesce(string_agg(t::text, chr(10) order by t::text), '')) from private.radarrisas_automation_principals t;
select 'fp_migrations|' || count(*) || '|' || md5(coalesce(string_agg(version || ':' || coalesce(name, ''), '|' order by version), '')) from supabase_migrations.schema_migrations;
select 'fp_commercial_rows|' || count(*) from public.event_commercial_observations;
-- Protección de TODAS las tablas de public y private (incluidas las que creen las fases posteriores): contenido completo por tabla
select 'fp_all_tables|' || count(*) || '|' || md5(coalesce(string_agg(c.oid::regclass::text || ':' || (xpath('/row/h/text()', query_to_xml(format('select md5(coalesce(string_agg(t::text, chr(10) order by t::text), '''')) as h from %s t', c.oid::regclass), false, true, '')))[1]::text, '|' order by c.oid::regclass::text), '')) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public', 'private') and c.relkind = 'r';
-- Contenido comercial completo (no solo recuentos): columnas comerciales de events (sin updated_at: lo mueve el archivado) y las 14 columnas de producción de cada observación
select 'fp_events_commercial|' || count(*) || '|' || md5(coalesce(string_agg((select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from jsonb_each(to_jsonb(e)) as x(k, v)
  where k = any(array['price_from','sold_out','source_checked_at','availability_status','availability_source','availability_evidence','availability_last_attempt_at','availability_verified_at']))::text || ':' || e.id::text, chr(10) order by e.id), '')) from public.events e;
select 'fp_commercial_content|' || count(*) || '|' || md5(coalesce(string_agg((select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from jsonb_each(to_jsonb(o)) as x(k, v)
  where k = any(array['id','observation_key','event_id','provider','source_url','price_from','price_currency','availability_status','availability_source','availability_evidence','attempted_at','verified_at','error_code','created_at']))::text, chr(10) order by o.id), '')) from public.event_commercial_observations o;
-- Elegibles del archivado en el SIGUIENTE ciclo (regla de 120 minutos; el siguiente cruce de */15 puede ocurrir hasta 15 min después)
select 'archive_eligible|' || count(*) || '|' || md5(coalesce(string_agg(e.id::text, ',' order by e.id), ''))
  from public.events e where e.archived_at is null
   and ((e.event_date + e.event_time) at time zone 'America/Santiago') + interval '120 minutes' <= now() + interval '16 minutes';
select 'events_time_nullable|' || (select is_nullable from information_schema.columns where table_schema = 'public' and table_name = 'events' and column_name = 'event_time');
rollback;
