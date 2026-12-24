-- Una ficha incompleta no se duplica al recibir un horario después.
begin;
create or replace function public.radarrisas_classify_candidate_history_v3(p_candidate jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_namespace text := nullif(btrim(p_candidate->>'source_namespace'), '');
  v_id text := nullif(btrim(p_candidate->>'source_id'), '');
  v_date date := nullif(p_candidate->>'event_date', '')::date;
  v_time time := nullif(p_candidate->>'event_time', '')::time;
  v_url text := lower(rtrim(split_part(btrim(coalesce(p_candidate->>'source_url', p_candidate->>'ticket_url', '')), '?', 1), '/'));
  v_artist text := public.radarrisas_match_text_v1(p_candidate->>'comedian');
  v_show text := public.radarrisas_match_text_v1(p_candidate->>'show');
  v_venue text := public.radarrisas_match_text_v1(p_candidate->>'venue');
  v_inferred boolean := coalesce(p_candidate->>'editorial_notes', '') ~* '(año inferido|fecha inferida|date.?status.?inferred)';
  v_exact boolean;
  v_shared boolean;
begin
  if coalesce(auth.jwt()->>'role', '') <> 'radarrisas_automation' then
    raise exception 'Acceso de automatización no autorizado' using errcode = '42501';
  end if;
  if jsonb_typeof(p_candidate) is distinct from 'object' or v_url !~ '^https://[^[:space:]]+$' or length(v_url) > 2048 then
    raise exception 'Candidato inválido' using errcode = '22023';
  end if;
  if v_namespace is null or v_id is null or coalesce((p_candidate->>'source_id_verified')::boolean, false) is not true then
    return public.radarrisas_classify_candidate_history_v2(p_candidate);
  end if;
  if length(v_namespace) > 100 or length(v_id) > 512 then raise exception 'Identidad inválida' using errcode = '22023'; end if;
  if exists (select 1 from public.event_candidates c where c.source_namespace = v_namespace and c.source_record_id = v_id
    and c.source_event_date is not distinct from v_date and c.source_event_time is not distinct from v_time
    and (c.review_status in ('rejected','duplicate') or exists (select 1 from public.events e where e.id=c.published_event_id and e.archived_at is not null)
      or exists (select 1 from public.events_archive e where e.id=c.published_event_id))) then
    return jsonb_build_object('status', 'historical_confirmed');
  end if;
  if exists (select 1 from public.event_candidates c where c.source_namespace = v_namespace and c.source_record_id = v_id
    and c.source_event_date is not distinct from v_date and c.source_event_time is not distinct from v_time) then
    return jsonb_build_object('status', 'same_source_record');
  end if;
  -- No decidir automáticamente si completar una fecha es una función nueva.
  if exists (select 1 from public.event_candidates c where c.source_namespace=v_namespace and c.source_record_id=v_id
    and (c.source_event_date is null or c.source_event_time is null)) then
    return jsonb_build_object('status','incomplete_source_record');
  end if;
  if not v_inferred and v_date is not null and v_time is not null and v_artist <> '' and v_show <> '' and v_venue <> '' and exists (
    select 1 from public.events e where e.event_date=v_date and e.event_time=v_time
      and public.radarrisas_match_text_v1(e.comedian)=v_artist and public.radarrisas_match_text_v1(e.show)=v_show
      and public.radarrisas_match_text_v1(e.venue)=v_venue and e.archived_at is null
      and not exists (select 1 from public.event_candidates origin where origin.published_event_id=e.id
        and coalesce(origin.editorial_notes,'') ~* '(año inferido|fecha inferida|date.?status.?inferred)')
  ) then return jsonb_build_object('status','confirmed_performance'); end if;
  if exists (select 1 from public.event_candidates c where c.source_namespace = v_namespace and c.source_record_id = v_id) then
    return jsonb_build_object('status', 'possible_match');
  end if;
  select exists (select 1 from (
    select source_url,ticket_url,event_date,event_time from public.event_candidates
    union all select source_url,ticket_url,event_date,event_time from public.events
    union all select source_url,ticket_url,event_date,event_time from public.events_archive
  ) x where v_url in (lower(rtrim(split_part(btrim(coalesce(x.source_url,'')), '?', 1), '/')), lower(rtrim(split_part(btrim(coalesce(x.ticket_url,'')), '?', 1), '/')))
    and x.event_date is not distinct from v_date and x.event_time is not distinct from v_time),
  exists (select 1 from (
    select source_url,ticket_url from public.event_candidates
    union all select source_url,ticket_url from public.events
    union all select source_url,ticket_url from public.events_archive
  ) x where v_url in (lower(rtrim(split_part(btrim(coalesce(x.source_url,'')), '?', 1), '/')), lower(rtrim(split_part(btrim(coalesce(x.ticket_url,'')), '?', 1), '/')))
  ) into v_exact, v_shared;
  if v_exact then return jsonb_build_object('status','shared_url'); end if;
  if v_shared then return jsonb_build_object('status','reused_url'); end if;
  return public.radarrisas_classify_candidate_history_v2(p_candidate);
end $$;
commit;
