-- SIMULACIÓN DE ARCHIVADO (fase «plan»): SOLO LECTURA. Calcula, sin escribir, los parámetros que revisa el propietario
-- antes de la fase «run»: el primer evento sin archivar, la hora de referencia (fin de la función + 60 s) y los eventos que
-- serían elegibles a esa hora. Una transacción de solo lectura: cualquier intento de escritura falla (25006).
begin read only;
set local statement_timeout = '15s';
set local lock_timeout = '3s';
with u as (
  select e.id, e.event_date, e.event_time,
         (case when e.event_time is null then ((e.event_date + 1)::timestamp at time zone 'America/Santiago')
               else ((e.event_date + e.event_time) at time zone 'America/Santiago') + interval '120 minutes' end) as fin
    from public.events e where e.archived_at is null),
p as (select min(fin) as primer_fin from u),
r as (select primer_fin, (primer_fin + interval '60 seconds') as ref from p)
select 'sim_plan|ref_utc=' || to_char(r.ref at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
       || '|primer_fin_utc=' || to_char(r.primer_fin at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
       || '|elegibles_a_ref=' || (select count(*) from u where u.fin <= r.ref)
       || '|ids_md5=' || (select md5(coalesce(string_agg(u.id::text, ',' order by u.id), '')) from u where u.fin <= r.ref)
       || '|sin_hora=' || (select count(*) from u where u.event_time is null)
       || '|sin_archivar=' || (select count(*) from u)
       || '|ahora_utc=' || to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
  from r;
select 'sim_estado|job=' || (select count(*) from cron.job where jobname = 'radarrisas-archive-expired-events' and active and schedule = '*/15 * * * *' and command = 'SELECT private.radarrisas_archive_finished_v1();')
       || '|motor=' || (select mode || '/' || enabled::text || '/' || authorized_sources::text || '/rev' || revision from public.automatic_publishing_config)
       || '|cerrojo_liberado=' || (select released::text from private.radarrisas_engine_lock_v1)
       || '|migraciones=' || (select count(*) from supabase_migrations.schema_migrations)
       || '|minuto_ciclo=' || (extract(minute from now())::int % 15)
       || '|segundo=' || extract(second from now())::int;
rollback;
