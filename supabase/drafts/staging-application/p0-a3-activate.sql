-- A3: activa el MISMO job. Uso: psql -v expected_n=<n> -v expected_md5=<md5> -f ...  (valores de la fase «eligible» vigente)
-- Exige A2b validada (marca en la función), job único e inactivo y la elegibilidad revisada por el propietario.
begin;
set local lock_timeout = '5s';
lock table public.events in share row exclusive mode;
select set_config('p0.n', :'expected_n', true), set_config('p0.md5', :'expected_md5', true) as _ \gset
do $$
declare v_id bigint; v_n integer; v_md5 text; v_fn regprocedure := to_regprocedure('private.radarrisas_archive_finished_v1(timestamp with time zone)');
begin
  if v_fn is null or not exists (select 1 from supabase_migrations.schema_migrations where version = '202612190001') then
    raise exception 'A3: 202612190001 no está aplicada y registrada' using errcode = '55000'; end if;
  if coalesce(obj_description(v_fn, 'pg_proc'), '') not like 'P0-A2B|%' then
    raise exception 'A3: A2b NO está validada (sin marca): no se activa el job' using errcode = '55000'; end if;
  if (select count(*) from cron.job) <> 1 or not exists (select 1 from cron.job where jobname = 'radarrisas-archive-expired-events' and not active
       and schedule = '*/15 * * * *' and command = 'SELECT private.radarrisas_archive_finished_v1();') then
    raise exception 'A3: el job debe existir una sola vez, inactivo y con el comando esperado' using errcode = '55000'; end if;
  select count(*), md5(coalesce(string_agg(id::text, ',' order by id), '')) into v_n, v_md5 from (
    select e.id from public.events e
   where e.archived_at is null
     and (case when e.event_time is null then ((e.event_date + 1)::timestamp at time zone 'America/Santiago')
               else ((e.event_date + e.event_time) at time zone 'America/Santiago') + interval '120 minutes' end) <= now()) q;
  if v_n <> current_setting('p0.n')::integer or v_md5 <> current_setting('p0.md5') then
    raise exception 'A3: la elegibilidad cambió desde la revisión (esperados %, actuales %): se detiene sin activar', current_setting('p0.n'), v_n using errcode = '22023'; end if;
  select jobid into v_id from cron.job where jobname = 'radarrisas-archive-expired-events';
  perform cron.alter_job(v_id, active := true);
end $$;
select 'archive_job|' || jobid || '|' || schedule || '|active=' || active || '|' || command from cron.job;
select 'a3|activado|' || to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
commit;
