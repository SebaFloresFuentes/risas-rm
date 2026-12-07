-- Etapa E (fase 2): archivado por hora de las funciones finalizadas.
--
-- Nueva RPC aditiva; no reemplaza ni modifica la v1 ni archive_expired_events().
-- Una función se considera finalizada 120 minutos después de su inicio
-- (America/Santiago); si la hora fuese nula, al terminar su día civil (00:00
-- del día siguiente). Es idempotente, nunca desarchiva, nunca borra y no toca
-- campos editoriales, comerciales ni el historial de observaciones: solo marca
-- archived_at/updated_at. La margen es fija (no es un parámetro) para que la
-- automatización no pueda adelantar el retiro.
--
-- Solo staging/local hasta su autorización; no figura en
-- supabase/production-migrations.json. Compatible con sold_out.

begin;

create function public.radarrisas_archive_finished_performances_v2()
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

revoke all on function public.radarrisas_archive_finished_performances_v2()
  from public, anon, authenticated, service_role;
grant execute on function public.radarrisas_archive_finished_performances_v2()
  to radarrisas_automation;

commit;
