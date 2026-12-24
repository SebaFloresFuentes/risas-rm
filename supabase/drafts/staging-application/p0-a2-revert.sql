-- REVERSIÓN de A2/A3 en STAGING (solo con autorización expresa). No desarchiva eventos. Una transacción.
-- Difiere del rollback de producción solo en el job: en staging NO existía un job previo, así que se DESPROGRAMA (en producción se reprograma el heredado).
-- Los pasos 2–4 son idénticos, byte a byte, a supabase/rollback/202612190001_archive_finished_cron_rollback.sql (lo comprueba una prueba).
begin;
set local lock_timeout = '5s';
do $$ begin
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '202612190001') then raise exception 'reversión: 202612190001 no está registrada' using errcode = '55000'; end if;
  if exists (select 1 from cron.job where jobname <> 'radarrisas-archive-expired-events') then raise exception 'reversión: hay otros jobs' using errcode = '55000'; end if;
end $$;
select cron.unschedule('radarrisas-archive-expired-events');
-- 2. Funciones como estaban en producción.
create or replace function public.archive_expired_events()
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.events
  set archived_at = now(), updated_at = now()
  where archived_at is null
    and event_date < (now() at time zone 'America/Santiago')::date;

  get diagnostics v_count = row_count;
  return v_count;
end
$$;

create or replace function public.radarrisas_archive_expired_events_v1()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if coalesce(auth.jwt()->>'role', '') <> 'radarrisas_automation' then
    raise exception 'Acceso de automatización no autorizado' using errcode = '42501';
  end if;

  update public.events
  set archived_at = now(), updated_at = now()
  where archived_at is null
    and event_date < (now() at time zone 'America/Santiago')::date;

  get diagnostics v_count = row_count;
  return v_count;
end
$$;

-- La v2 vuelve a la definición de 202612070003 (regla inline).
create or replace function public.radarrisas_archive_finished_performances_v2()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if coalesce(auth.jwt()->>'role', '') <> 'radarrisas_automation' then
    raise exception 'Acceso de automatización no autorizado' using errcode = '42501';
  end if;

  update public.events e
  set archived_at = now(), updated_at = now()
  where e.archived_at is null
    and (case
           when e.event_time is null
             then ((e.event_date + 1)::timestamp at time zone 'America/Santiago')
           else ((e.event_date + e.event_time) at time zone 'America/Santiago') + interval '120 minutes'
         end) <= now();

  get diagnostics v_count = row_count;
  return v_count;
end
$$;

-- 3. Permisos como estaban (ACL de producción: postgres + service_role / radarrisas_automation).
revoke all on function public.archive_expired_events() from public, anon, authenticated, radarrisas_automation;
grant execute on function public.archive_expired_events() to service_role;
revoke all on function public.radarrisas_archive_expired_events_v1() from public, anon, authenticated, service_role;
grant execute on function public.radarrisas_archive_expired_events_v1() to radarrisas_automation;
revoke all on function public.radarrisas_archive_finished_performances_v2() from public, anon, authenticated, service_role;
grant execute on function public.radarrisas_archive_finished_performances_v2() to radarrisas_automation;

-- 4. Retira la función interna (ya nada la usa).
drop function private.radarrisas_archive_finished_v1(timestamptz);

delete from supabase_migrations.schema_migrations where version = '202612190001';
do $$ begin
  if exists (select 1 from cron.job) then raise exception 'reversión: quedó algún job' using errcode = '55000'; end if;
  if to_regprocedure('private.radarrisas_archive_finished_v1(timestamp with time zone)') is not null then raise exception 'reversión: la función interna sigue presente' using errcode = '55000'; end if;
end $$;
select 'a2_revert|ok';
commit;
