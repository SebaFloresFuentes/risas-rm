-- Clasificación conservadora: nunca expone filas, identificadores ni datos privados.
begin;

create or replace function public.radarrisas_classify_candidate_history_v1(p_candidate jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_url text;
  v_date date;
  v_time time;
begin
  if coalesce(auth.jwt()->>'role', '') <> 'radarrisas_automation' then
    raise exception 'Acceso de automatización no autorizado' using errcode = '42501';
  end if;
  v_url := lower(rtrim(split_part(btrim(coalesce(p_candidate->>'source_url', p_candidate->>'ticket_url', '')), '?', 1), '/'));
  if v_url !~ '^https://[^[:space:]]+$' or length(v_url) > 2048 then
    raise exception 'URL inválida' using errcode = '22023';
  end if;
  v_date := nullif(p_candidate->>'event_date', '')::date;
  v_time := nullif(p_candidate->>'event_time', '')::time;

  if exists (select 1 from public.events_archive e where v_url in (
       lower(rtrim(split_part(btrim(coalesce(e.source_url, '')), '?', 1), '/')),
       lower(rtrim(split_part(btrim(coalesce(e.ticket_url, '')), '?', 1), '/'))))
     or exists (select 1 from public.events e where e.archived_at is not null and v_url in (
       lower(rtrim(split_part(btrim(coalesce(e.source_url, '')), '?', 1), '/')),
       lower(rtrim(split_part(btrim(coalesce(e.ticket_url, '')), '?', 1), '/')))) then
    return jsonb_build_object('status', 'archived_or_review');
  end if;
  if exists (select 1 from public.event_candidates c where c.review_status in ('rejected', 'duplicate') and v_url in (
       lower(rtrim(split_part(btrim(coalesce(c.source_url, '')), '?', 1), '/')),
       lower(rtrim(split_part(btrim(coalesce(c.ticket_url, '')), '?', 1), '/')))) then
    return jsonb_build_object('status', 'rejected_or_review');
  end if;
  if exists (select 1 from public.event_candidates c where c.review_status = 'approved' and v_url in (
       lower(rtrim(split_part(btrim(coalesce(c.source_url, '')), '?', 1), '/')),
       lower(rtrim(split_part(btrim(coalesce(c.ticket_url, '')), '?', 1), '/')))) then
    return jsonb_build_object('status', 'approved_or_review');
  end if;
  if exists (select 1 from public.events e where v_url in (
       lower(rtrim(split_part(btrim(coalesce(e.source_url, '')), '?', 1), '/')),
       lower(rtrim(split_part(btrim(coalesce(e.ticket_url, '')), '?', 1), '/'))))
     or exists (select 1 from public.event_candidates c where v_url in (
       lower(rtrim(split_part(btrim(coalesce(c.source_url, '')), '?', 1), '/')),
       lower(rtrim(split_part(btrim(coalesce(c.ticket_url, '')), '?', 1), '/')))) then
    return jsonb_build_object('status', 'existing_or_review');
  end if;
  -- Sin URL coincidente no hay prueba de identidad; los campos incompletos son ambiguos.
  if v_date is null or v_time is null then return jsonb_build_object('status', 'possible_match'); end if;
  return jsonb_build_object('status', 'no_url_match');
end $$;

revoke all on function public.radarrisas_classify_candidate_history_v1(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.radarrisas_classify_candidate_history_v1(jsonb) to radarrisas_automation;
commit;
