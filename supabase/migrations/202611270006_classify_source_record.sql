-- Clasificación restringida: los IDs nunca se devuelven a la automatización.
begin;
create function public.radarrisas_classify_candidate_history_v3(p_candidate jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_namespace text := nullif(btrim(p_candidate->>'source_namespace'), '');
  v_id text := nullif(btrim(p_candidate->>'source_id'), '');
  v_date date := nullif(p_candidate->>'event_date', '')::date;
  v_time time := nullif(p_candidate->>'event_time', '')::time;
  v_url text := lower(rtrim(split_part(btrim(coalesce(p_candidate->>'source_url', p_candidate->>'ticket_url', '')), '?', 1), '/'));
  v_other_date boolean;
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
    and c.event_date is not distinct from v_date and c.event_time is not distinct from v_time) then
    return jsonb_build_object('status', 'same_source_record');
  end if;
  select exists (select 1 from public.event_candidates c where c.source_namespace = v_namespace and c.source_record_id = v_id) into v_other_date;
  if v_other_date or exists (
    select 1 from public.event_candidates c where v_url in (lower(rtrim(split_part(btrim(coalesce(c.source_url, '')), '?', 1), '/')), lower(rtrim(split_part(btrim(coalesce(c.ticket_url, '')), '?', 1), '/')))
    union all select 1 from public.events e where v_url in (lower(rtrim(split_part(btrim(coalesce(e.source_url, '')), '?', 1), '/')), lower(rtrim(split_part(btrim(coalesce(e.ticket_url, '')), '?', 1), '/')))
    union all select 1 from public.events_archive e where v_url in (lower(rtrim(split_part(btrim(coalesce(e.source_url, '')), '?', 1), '/')), lower(rtrim(split_part(btrim(coalesce(e.ticket_url, '')), '?', 1), '/')))
  ) then return jsonb_build_object('status', 'possible_match'); end if;
  return public.radarrisas_classify_candidate_history_v2(p_candidate);
end $$;
revoke all on function public.radarrisas_classify_candidate_history_v3(jsonb) from public, anon, authenticated, service_role, radarrisas_automation;
grant execute on function public.radarrisas_classify_candidate_history_v3(jsonb) to radarrisas_automation;
commit;
