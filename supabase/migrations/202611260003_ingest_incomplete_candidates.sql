-- Candidatos incompletos permanecen pendientes; la publicación existente valida campos.
begin;
create or replace function public.radarrisas_ingest_incomplete_candidate_v1(p_candidate jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_key text;
  v_url text;
  v_id uuid;
  v_existing uuid;
  v_price integer;
begin
  if coalesce(auth.jwt()->>'role', '') <> 'radarrisas_automation' then
    raise exception 'Acceso de automatización no autorizado' using errcode = '42501';
  end if;
  if jsonb_typeof(p_candidate) is distinct from 'object' then
    raise exception 'Candidato inválido' using errcode = '22023';
  end if;
  v_key := nullif(btrim(p_candidate->>'idempotency_key'), '');
  v_url := nullif(btrim(p_candidate->>'source_url'), '');
  if v_key is null or length(v_key) > 256 or v_url is null or v_url !~* '^https://[^[:space:]]+$'
     or nullif(btrim(p_candidate->>'original_title'), '') is null
     or coalesce(p_candidate->>'region_status', '') <> 'rm' then
    raise exception 'Falta evidencia mínima para revisión' using errcode = '22023';
  end if;
  if nullif(p_candidate->>'ticket_url', '') is not null and p_candidate->>'ticket_url' !~* '^https://[^[:space:]]+$' then
    raise exception 'URL de entradas inválida' using errcode = '22023';
  end if;
  v_price := nullif(p_candidate->>'price_from', '')::integer;
  if v_price < 0 then raise exception 'Precio inválido' using errcode = '22023'; end if;
  perform pg_catalog.pg_advisory_xact_lock(61235, pg_catalog.hashtext(v_key));
  select id into v_existing from public.event_candidates where discovery_key = v_key limit 1;
  if v_existing is not null then return jsonb_build_object('status', 'existing_candidate', 'id', v_existing); end if;
  insert into public.event_candidates (comedian, show, event_date, event_time, venue, venue_address, comuna, price_from,
    ticket_provider, ticket_url, source_url, source_checked_at, review_status, editorial_notes, published_event_id, discovery_key)
  values (nullif(btrim(p_candidate->>'comedian'), ''), nullif(btrim(p_candidate->>'show'), ''),
    nullif(p_candidate->>'event_date', '')::date, nullif(p_candidate->>'event_time', '')::time,
    nullif(btrim(p_candidate->>'venue'), ''), nullif(btrim(p_candidate->>'venue_address'), ''),
    nullif(btrim(p_candidate->>'comuna'), ''), v_price, nullif(btrim(p_candidate->>'ticket_provider'), ''),
    nullif(btrim(p_candidate->>'ticket_url'), ''), v_url, now(), 'pending',
    left('Título original: ' || btrim(p_candidate->>'original_title') || '; ' || coalesce(p_candidate->>'editorial_notes', ''), 2000), null, v_key)
  on conflict do nothing returning id into v_id;
  if v_id is null then return jsonb_build_object('status', 'conflict_review'); end if;
  return jsonb_build_object('status', 'inserted', 'id', v_id);
end $$;
revoke all on function public.radarrisas_ingest_incomplete_candidate_v1(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.radarrisas_ingest_incomplete_candidate_v1(jsonb) to radarrisas_automation;
commit;
