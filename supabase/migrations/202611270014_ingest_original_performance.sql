-- No se pierden correcciones editoriales al repetir la misma fuente.
begin;
create or replace function public.radarrisas_ingest_source_candidate_v1(p_candidate jsonb, p_incomplete boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_namespace text := nullif(btrim(p_candidate->>'source_namespace'), '');
  v_source_id text := nullif(btrim(p_candidate->>'source_id'), '');
  v_source_url text := nullif(btrim(p_candidate->>'source_url'), '');
  v_ticket_url text := nullif(btrim(p_candidate->>'ticket_url'), '');
  v_date date := nullif(p_candidate->>'event_date', '')::date;
  v_time time := nullif(p_candidate->>'event_time', '')::time;
  v_price integer := nullif(p_candidate->>'price_from', '')::integer;
  v_key text;
  v_history jsonb;
  v_id uuid;
begin
  if coalesce(auth.jwt()->>'role', '') <> 'radarrisas_automation' then raise exception 'Acceso de automatización no autorizado' using errcode = '42501'; end if;
  if jsonb_typeof(p_candidate) is distinct from 'object' or v_namespace is null or v_source_id is null
    or length(v_namespace) > 100 or length(v_source_id) > 512 or v_namespace !~ '^[a-z0-9][a-z0-9 -]*$'
    or coalesce((p_candidate->>'source_id_verified')::boolean, false) is not true
    or v_source_url is null or v_source_url !~* '^https://[^[:space:]]+$'
    or (v_ticket_url is not null and v_ticket_url !~* '^https://[^[:space:]]+$')
    or (v_price is not null and v_price < 0) then raise exception 'Identidad o candidato inválido' using errcode = '22023'; end if;
  if p_incomplete then
    if coalesce(p_candidate->>'region_status', '') <> 'rm' or nullif(btrim(p_candidate->>'original_title'), '') is null then
      raise exception 'Falta evidencia mínima para revisión' using errcode = '22023';
    end if;
  elsif nullif(btrim(p_candidate->>'comedian'), '') is null or nullif(btrim(p_candidate->>'show'), '') is null
    or nullif(btrim(p_candidate->>'venue'), '') is null or nullif(btrim(p_candidate->>'comuna'), '') is null
    or v_ticket_url is null or v_date is null or v_time is null then
    raise exception 'Faltan campos obligatorios' using errcode = '22023';
  end if;
  v_key := 'source:v1:' || pg_catalog.md5(jsonb_build_array(v_namespace, v_source_id, v_date, v_time)::text);
  perform pg_catalog.pg_advisory_xact_lock(61235, pg_catalog.hashtext(v_key));
  select c.id into v_id from public.event_candidates c where c.source_namespace = v_namespace and c.source_record_id = v_source_id
    and c.source_event_date is not distinct from v_date and c.source_event_time is not distinct from v_time limit 1;
  if v_id is not null then return jsonb_build_object('status', 'existing_candidate', 'id', v_id); end if;
  v_history := public.radarrisas_classify_candidate_history_v3(p_candidate);
  if coalesce(v_history->>'status', '') not in ('review_required', 'possible_match', 'shared_url', 'reused_url', 'confirmed_performance') then
    return jsonb_build_object('status', 'history_review_required');
  end if;
  insert into public.event_candidates (comedian,show,event_date,event_time,venue,venue_address,comuna,price_from,ticket_provider,ticket_url,source_url,source_checked_at,review_status,editorial_notes,published_event_id,discovery_key,source_namespace,source_record_id,source_event_date,source_event_time)
  values (nullif(btrim(p_candidate->>'comedian'), ''),nullif(btrim(p_candidate->>'show'), ''),v_date,v_time,
    nullif(btrim(p_candidate->>'venue'), ''),nullif(btrim(p_candidate->>'venue_address'), ''),nullif(btrim(p_candidate->>'comuna'), ''),v_price,
    nullif(btrim(p_candidate->>'ticket_provider'), ''),v_ticket_url,v_source_url,now(),'pending',
    left(case when p_incomplete then 'Título original: ' || btrim(p_candidate->>'original_title') || '; ' else '' end
      || coalesce(p_candidate->>'editorial_notes', '') || '; Historia: ' || (v_history->>'status')
      || case when v_history->>'status' <> 'review_required' then '; Posible coincidencia entre fuentes: revisar antes de publicar' else '' end,2000),null,v_key,v_namespace,v_source_id,v_date,v_time)
  on conflict do nothing returning id into v_id;
  if v_id is null then
    select c.id into v_id from public.event_candidates c where c.source_namespace = v_namespace and c.source_record_id = v_source_id
      and c.source_event_date is not distinct from v_date and c.source_event_time is not distinct from v_time limit 1;
    if v_id is not null then return jsonb_build_object('status', 'existing_candidate', 'id', v_id); end if;
    return jsonb_build_object('status', 'conflict_review');
  end if;
  return jsonb_build_object('status', 'inserted', 'id', v_id);
end $$;
commit;
