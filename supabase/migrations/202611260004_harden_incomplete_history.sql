-- El control histórico se aplica también en la frontera SQL, no solo en Node.
begin;
alter function public.radarrisas_ingest_incomplete_candidate_v1(jsonb) rename to radarrisas_ingest_incomplete_candidate_internal_v1;
revoke all on function public.radarrisas_ingest_incomplete_candidate_internal_v1(jsonb) from public, anon, authenticated, service_role, radarrisas_automation;
create function public.radarrisas_ingest_incomplete_candidate_v1(p_candidate jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_key text; v_existing uuid; v_history jsonb;
begin
  if coalesce(auth.jwt()->>'role', '') <> 'radarrisas_automation' then
    raise exception 'Acceso de automatización no autorizado' using errcode = '42501';
  end if;
  v_key := nullif(btrim(p_candidate->>'idempotency_key'), '');
  if v_key is null or length(v_key) > 256 then raise exception 'Clave inválida' using errcode = '22023'; end if;
  if coalesce(p_candidate->>'region_status', '') <> 'rm' or nullif(btrim(p_candidate->>'original_title'), '') is null then
    raise exception 'Falta evidencia mínima para revisión' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(61235, pg_catalog.hashtext(v_key));
  select id into v_existing from public.event_candidates where discovery_key = v_key limit 1;
  if v_existing is not null then return jsonb_build_object('status', 'existing_candidate', 'id', v_existing); end if;
  v_history := public.radarrisas_classify_candidate_history_v2(p_candidate);
  if coalesce(v_history->>'status', '') not in ('review_required', 'possible_match') then
    return jsonb_build_object('status', 'history_review_required');
  end if;
  return public.radarrisas_ingest_incomplete_candidate_internal_v1(p_candidate || jsonb_build_object('editorial_notes', left(coalesce(p_candidate->>'editorial_notes', '') || '; Historia: ' || (v_history->>'status'), 1500)));
end $$;
revoke all on function public.radarrisas_ingest_incomplete_candidate_v1(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.radarrisas_ingest_incomplete_candidate_v1(jsonb) to radarrisas_automation;
commit;
