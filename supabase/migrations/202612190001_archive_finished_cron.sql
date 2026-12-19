-- Etapa E (fase 2): regla de archivado de 120 minutos también para pg_cron.
--
-- BORRADOR LOCAL: no aplicado, no figura en supabase/production-migrations.json.
-- Requiere 202612070003 (RPC v2). Diagnóstico de producción (solo lectura,
-- 2026-12-19): un único trabajo pg_cron «radarrisas-archive-expired-events»
-- ('5 * * * *', postgres, activo) ejecuta «SELECT public.archive_expired_events();»,
-- que archiva por «event_date < hoy» (una función de las 23:30 queda archivada a
-- las 00:05). Esta migración:
--   1. concentra la regla (inicio + 120 min, America/Santiago; sin hora: fin del
--      día civil) en UNA función interna del esquema private, sin EXECUTE para
--      ningún rol de la API;
--   2. hace que la RPC v2, la v1 y archive_expired_events() deleguen en ella
--      (misma firma, mismo propietario y mismos permisos que antes);
--   3. reprograma el MISMO trabajo (por nombre; sin duplicados) cada 15 minutos
--      con un comando sin credenciales.
-- Aplicarla NO archiva nada: solo define funciones y reprograma el trabajo; el primer
-- archivado lo hace el trabajo en su siguiente ejecución.
-- Orden: 202612070004 (independiente) y 202612070003 antes que esta.
-- Nunca borra, nunca desarchiva y solo escribe archived_at/updated_at.
-- Reversión: supabase/rollback/202612190001_archive_finished_cron_rollback.sql.

begin;

-- Dependencias (falla cerrada): requiere 202612070003 (v2) y las funciones heredadas de
-- producción. Aplicarla antes de 202612070003 haría fallar a esta última; por eso se exige.
do $$ begin
  if to_regprocedure('public.radarrisas_archive_finished_performances_v2()') is null
     or to_regprocedure('public.radarrisas_archive_expired_events_v1()') is null
     or to_regprocedure('public.archive_expired_events()') is null
     or to_regnamespace('cron') is null
  then raise exception '202612190001 requiere 202612070003, las funciones de archivado heredadas y pg_cron'; end if;
end $$;

create schema if not exists private;

-- La regla, en un solo lugar. p_now existe solo para probar los cambios de
-- horario; la función no es ejecutable por ningún rol de la API ni por
-- radarrisas_automation, así que el margen y el instante no son controlables.
create function private.radarrisas_archive_finished_v1(p_now timestamptz default now())
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.events e
  set archived_at = p_now, updated_at = p_now
  where e.archived_at is null
    and (case
           when e.event_time is null
             then ((e.event_date + 1)::timestamp at time zone 'America/Santiago')
           else ((e.event_date + e.event_time) at time zone 'America/Santiago') + interval '120 minutes'
         end) <= p_now;

  get diagnostics v_count = row_count;
  return v_count;
end
$$;

revoke all on function private.radarrisas_archive_finished_v1(timestamptz)
  from public, anon, authenticated, service_role, radarrisas_automation;

-- RPC v2 (0003): conserva la verificación del claim y delega la regla.
create or replace function public.radarrisas_archive_finished_performances_v2()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(auth.jwt()->>'role', '') <> 'radarrisas_automation' then
    raise exception 'Acceso de automatización no autorizado' using errcode = '42501';
  end if;
  return private.radarrisas_archive_finished_v1(now());
end
$$;

-- RPC v1 heredada (respaldo del verificador si faltase la v2): misma regla.
create or replace function public.radarrisas_archive_expired_events_v1()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(auth.jwt()->>'role', '') <> 'radarrisas_automation' then
    raise exception 'Acceso de automatización no autorizado' using errcode = '42501';
  end if;
  return private.radarrisas_archive_finished_v1(now());
end
$$;

-- Función heredada (la usaba el trabajo): ahora delega; SECURITY DEFINER para
-- poder llamar a private sin dar acceso a service_role (que conserva solo su EXECUTE).
create or replace function public.archive_expired_events()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
begin
  return private.radarrisas_archive_finished_v1(now());
end
$$;

-- Los permisos no cambian respecto de producción; se reafirman.
revoke all on function public.radarrisas_archive_finished_performances_v2() from public, anon, authenticated, service_role;
grant execute on function public.radarrisas_archive_finished_performances_v2() to radarrisas_automation;
revoke all on function public.radarrisas_archive_expired_events_v1() from public, anon, authenticated, service_role;
grant execute on function public.radarrisas_archive_expired_events_v1() to radarrisas_automation;
revoke all on function public.archive_expired_events() from public, anon, authenticated, radarrisas_automation;
grant execute on function public.archive_expired_events() to service_role;

-- Mismo trabajo, por nombre (cron.schedule con un nombre existente lo actualiza):
-- cada 15 minutos, sin credenciales en el comando, ejecutado por el propietario del trabajo.
select cron.schedule(
  'radarrisas-archive-expired-events',
  '*/15 * * * *',
  'SELECT private.radarrisas_archive_finished_v1();'
);

-- Falla cerrada: exactamente un trabajo de archivado, activo y con el comando esperado.
do $$ begin
  if (select count(*) from cron.job where jobname = 'radarrisas-archive-expired-events') <> 1
     or exists (select 1 from cron.job where command ilike '%archive%' and jobname <> 'radarrisas-archive-expired-events')
     or not exists (select 1 from cron.job where jobname = 'radarrisas-archive-expired-events' and active
                    and schedule = '*/15 * * * *' and command = 'SELECT private.radarrisas_archive_finished_v1();')
  then raise exception 'archivado: el trabajo programado no quedó como se esperaba'; end if;
end $$;

commit;
