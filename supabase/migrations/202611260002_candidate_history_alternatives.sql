-- El resultado sin coincidencia de URL no garantiza que sea un evento nuevo.
begin;
create or replace function public.radarrisas_classify_candidate_history_v2(p_candidate jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_base jsonb;
  v_artist text := lower(btrim(coalesce(p_candidate->>'comedian', '')));
  v_venue text := lower(btrim(coalesce(p_candidate->>'venue', '')));
  v_date date := nullif(p_candidate->>'event_date', '')::date;
begin
  if coalesce(auth.jwt()->>'role', '') <> 'radarrisas_automation' then
    raise exception 'Acceso de automatización no autorizado' using errcode = '42501';
  end if;
  v_base := public.radarrisas_classify_candidate_history_v1(p_candidate);
  if v_base->>'status' <> 'no_url_match' then return v_base; end if;
  if v_artist = '' or v_venue = '' or v_date is null then
    return jsonb_build_object('status', 'possible_match');
  end if;
  if exists (
    select 1 from (
      select comedian, venue, event_date from public.events
      union all select comedian, venue, event_date from public.events_archive
      union all select comedian, venue, event_date from public.event_candidates
    ) h where lower(btrim(coalesce(h.comedian, ''))) = v_artist
      and lower(btrim(coalesce(h.venue, ''))) = v_venue
      and extract(month from h.event_date) = extract(month from v_date)
      and extract(day from h.event_date) = extract(day from v_date)
  ) then return jsonb_build_object('status', 'possible_match'); end if;
  return jsonb_build_object('status', 'review_required');
end $$;
revoke all on function public.radarrisas_classify_candidate_history_v2(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.radarrisas_classify_candidate_history_v2(jsonb) to radarrisas_automation;
commit;
