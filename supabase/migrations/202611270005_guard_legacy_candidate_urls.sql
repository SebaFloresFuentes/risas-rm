-- Protección previa a cualquier sustitución del índice heredado.
-- No elimina el índice por URL ni cambia las RPC de ingesta.
begin;
create function public.radarrisas_guard_legacy_candidate_url_v1()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_url text;
begin
  v_url := lower(rtrim(split_part(btrim(coalesce(new.ticket_url, '')), '?', 1), '/'));
  if v_url = '' or new.event_date is null or new.event_time is null then return new; end if;
  -- La clave serializa tanto la escritura antigua como la de origen explícito.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_url || '|' || new.event_date::text || '|' || new.event_time::text, 0));
  if new.source_namespace is null and new.source_record_id is null and exists (
    select 1 from public.event_candidates c
    where c.id is distinct from new.id and c.event_date = new.event_date and c.event_time = new.event_time
      and lower(rtrim(split_part(btrim(coalesce(c.ticket_url, '')), '?', 1), '/')) = v_url
  ) then
    raise exception 'URL y función existente sin identidad de origen verificable' using errcode = '23505';
  end if;
  return new;
end $$;
revoke all on function public.radarrisas_guard_legacy_candidate_url_v1() from public, anon, authenticated, service_role, radarrisas_automation;
create trigger event_candidates_guard_legacy_url
  before insert or update of ticket_url, event_date, event_time, source_namespace, source_record_id
  on public.event_candidates for each row execute function public.radarrisas_guard_legacy_candidate_url_v1();
commit;
