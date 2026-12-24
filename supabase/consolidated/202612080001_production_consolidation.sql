-- 202612080001_production_consolidation: BORRADOR de migración productiva consolidada (NO APLICADA).
-- Generado por scripts/dev/build-production-consolidation.mjs; no editar a mano.
-- Base: producción hasta 202611250005_fix_legacy_archive_rpc.sql. Incluye 39 migraciones verbatim y la definición
-- final completa de las funciones que en staging se crearon o parchearon por
-- sustitución de texto (202612010002, 202612010003, 202612010004, 202612010013), sin parches de texto. Omite
-- el par de recuperación de C.2 (202612010005, 202612010006), de efecto neto nulo.
-- Paridad validada contra la cadena de staging en PostgreSQL aislado. Requiere
-- revisión, ensayo con respaldo de producción y autorización expresa.
-- Estado resultante del motor: MANUAL, deshabilitado y sin fuentes (falla cerrada).
begin;
set local lock_timeout = '5s';
set local statement_timeout = '300s';

-- ===== 202611260001_classify_candidate_history.sql =====
-- Clasificación conservadora: nunca expone filas, identificadores ni datos privados.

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


-- ===== 202611260002_candidate_history_alternatives.sql =====
-- El resultado sin coincidencia de URL no garantiza que sea un evento nuevo.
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


-- ===== 202611260003_ingest_incomplete_candidates.sql =====
-- Candidatos incompletos permanecen pendientes; la publicación existente valida campos.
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


-- ===== 202611260004_harden_incomplete_history.sql =====
-- El control histórico se aplica también en la frontera SQL, no solo en Node.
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


-- ===== 202611270001_cross_source_candidate_history.sql =====
-- Las coincidencias alternativas son señales editoriales, nunca fusiones.
create or replace function public.radarrisas_classify_candidate_history_v2(p_candidate jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_base jsonb;
  v_artist text := lower(btrim(coalesce(p_candidate->>'comedian', '')));
  v_venue text := lower(btrim(coalesce(p_candidate->>'venue', '')));
  v_date date := nullif(p_candidate->>'event_date', '')::date;
  v_time time := nullif(p_candidate->>'event_time', '')::time;
  v_name text := lower(btrim(coalesce(nullif(p_candidate->>'comedian', ''), nullif(p_candidate->>'original_title', ''), p_candidate->>'show', '')));
begin
  if coalesce(auth.jwt()->>'role', '') <> 'radarrisas_automation' then
    raise exception 'Acceso de automatización no autorizado' using errcode = '42501';
  end if;
  v_base := public.radarrisas_classify_candidate_history_v1(p_candidate);
  if v_base->>'status' <> 'no_url_match' then return v_base; end if;
  -- Dos palabras solo identifican una posible coincidencia; no confirman identidad.
  if v_date is not null and v_time is not null and v_name ~ '^[[:alnum:]]+[[:space:]]+[[:alnum:]]+' and exists (
    select 1 from public.event_candidates c
    where c.event_date is not null and c.event_time = v_time
      and extract(month from c.event_date) = extract(month from v_date)
      and extract(day from c.event_date) = extract(day from v_date)
      and substring(v_name from '^([[:alnum:]]+[[:space:]]+[[:alnum:]]+)') =
          substring(lower(btrim(coalesce(nullif(c.comedian, ''), nullif(c.show, ''), regexp_replace(coalesce(c.editorial_notes, ''), '^Título original:[[:space:]]*', '', 'i')))) from '^([[:alnum:]]+[[:space:]]+[[:alnum:]]+)')
  ) then return jsonb_build_object('status', 'possible_match'); end if;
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


-- ===== 202611270002_guard_candidate_publication.sql =====
-- Serializa aprobaciones y exige revisión explícita ante coincidencias dudosas.
alter function public.publish_event_candidate(uuid) rename to radarrisas_publish_candidate_internal_v1;
revoke all on function public.radarrisas_publish_candidate_internal_v1(uuid) from public, anon, authenticated, service_role, radarrisas_automation;

create function public.radarrisas_match_text_v1(value text) returns text
language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(translate(lower(coalesce(value, '')), 'áéíóúüñ', 'aeiouun'), '[^[:alnum:]]+', ' ', 'g'))
$$;
revoke all on function public.radarrisas_match_text_v1(text) from public, anon, authenticated, service_role, radarrisas_automation;

create function public.publish_event_candidate_reviewed_v1(p_candidate_id uuid, p_duplicate_reviewed boolean default false)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  c public.event_candidates%rowtype;
  v_artist text;
  v_title text;
  v_url text;
  v_inferred boolean;
  v_possible boolean;
begin
  if auth.uid() is null or not exists (select 1 from public.admin_users a where a.user_id = auth.uid()) then
    raise exception 'Acceso administrativo no autorizado' using errcode = '42501';
  end if;
  -- Todas las aprobaciones usan el mismo cerrojo transaccional, antes de leer.
  perform pg_catalog.pg_advisory_xact_lock(19771024);
  select * into c from public.event_candidates where id = p_candidate_id for update;
  if not found or c.review_status <> 'pending' then raise exception 'El candidato no está pendiente'; end if;
  v_artist := public.radarrisas_match_text_v1(c.comedian);
  v_title := public.radarrisas_match_text_v1(c.show);
  v_url := lower(rtrim(split_part(btrim(coalesce(c.ticket_url, '')), '?', 1), '/'));
  v_inferred := coalesce(c.editorial_notes, '') ~* '(año inferido|fecha inferida|date.?status.?inferred)';

  -- Identidad fuerte, con fecha explícita: URL de función o identidad editorial completa.
  if not v_inferred and exists (
    select 1 from public.events e where e.event_date = c.event_date and e.event_time = c.event_time
    and not exists (select 1 from public.event_candidates origin where origin.published_event_id = e.id
      and coalesce(origin.editorial_notes, '') ~* '(año inferido|fecha inferida|date.?status.?inferred)') and (
      (v_url <> '' and lower(rtrim(split_part(btrim(coalesce(e.ticket_url, '')), '?', 1), '/')) = v_url)
      or (v_artist <> '' and v_title <> '' and public.radarrisas_match_text_v1(c.venue) <> ''
        and public.radarrisas_match_text_v1(e.comedian) = v_artist
        and public.radarrisas_match_text_v1(e.show) = v_title
        and public.radarrisas_match_text_v1(e.venue) = public.radarrisas_match_text_v1(c.venue))
    )
  ) then raise exception 'Esta función ya existe en la cartelera'; end if;

  v_possible := coalesce(c.editorial_notes, '') ~* '(posible (duplicado|coincidencia)|possible_match)';
  if not v_possible and v_artist <> '' and c.event_date is not null and c.event_time is not null then
    select exists (
      select 1 from public.events e where e.event_time = c.event_time
        and extract(month from e.event_date) = extract(month from c.event_date)
        and extract(day from e.event_date) = extract(day from c.event_date)
        and public.radarrisas_match_text_v1(e.comedian) = v_artist
      union all
      select 1 from public.event_candidates other where other.id <> c.id and other.review_status in ('pending','approved')
        and other.event_time = c.event_time
        and extract(month from other.event_date) = extract(month from c.event_date)
        and extract(day from other.event_date) = extract(day from c.event_date)
        and (public.radarrisas_match_text_v1(other.comedian) = v_artist
          or public.radarrisas_match_text_v1(other.editorial_notes) like 'titulo original ' || v_artist || ' %')
    ) into v_possible;
  end if;
  if v_possible and not coalesce(p_duplicate_reviewed, false) then
    raise exception 'Posible duplicado: confirma explícitamente la revisión editorial';
  end if;
  return public.radarrisas_publish_candidate_internal_v1(p_candidate_id);
end $$;

-- La interfaz antigua no puede eludir la revisión explícita.
create function public.publish_event_candidate(p_candidate_id uuid) returns uuid
language sql security definer set search_path = '' as $$
  select public.publish_event_candidate_reviewed_v1(p_candidate_id, false)
$$;
revoke all on function public.publish_event_candidate_reviewed_v1(uuid, boolean) from public, anon, authenticated, service_role, radarrisas_automation;
revoke all on function public.publish_event_candidate(uuid) from public, anon, authenticated, service_role, radarrisas_automation;
grant execute on function public.publish_event_candidate_reviewed_v1(uuid, boolean) to authenticated;
grant execute on function public.publish_event_candidate(uuid) to authenticated;


-- ===== 202611270003_shared_ticket_url_is_not_identity.sql =====
-- Una URL compartida, por sí sola, no confirma una función idéntica.
create or replace function public.publish_event_candidate_reviewed_v1(p_candidate_id uuid, p_duplicate_reviewed boolean default false)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  c public.event_candidates%rowtype;
  v_artist text;
  v_title text;
  v_url text;
  v_inferred boolean;
  v_possible boolean;
begin
  if auth.uid() is null or not exists (select 1 from public.admin_users a where a.user_id = auth.uid()) then
    raise exception 'Acceso administrativo no autorizado' using errcode = '42501';
  end if;
  -- Todas las aprobaciones usan el mismo cerrojo transaccional, antes de leer.
  perform pg_catalog.pg_advisory_xact_lock(19771024);
  select * into c from public.event_candidates where id = p_candidate_id for update;
  if not found or c.review_status <> 'pending' then raise exception 'El candidato no está pendiente'; end if;
  v_artist := public.radarrisas_match_text_v1(c.comedian);
  v_title := public.radarrisas_match_text_v1(c.show);
  v_url := lower(rtrim(split_part(btrim(coalesce(c.ticket_url, '')), '?', 1), '/'));
  v_inferred := coalesce(c.editorial_notes, '') ~* '(año inferido|fecha inferida|date.?status.?inferred)';

  -- Identidad fuerte, con fecha explícita: URL de función o identidad editorial completa.
  if not v_inferred and exists (
    select 1 from public.events e where e.event_date = c.event_date and e.event_time = c.event_time
    and not exists (select 1 from public.event_candidates origin where origin.published_event_id = e.id
      and coalesce(origin.editorial_notes, '') ~* '(año inferido|fecha inferida|date.?status.?inferred)') and (
      (v_url <> '' and v_artist <> '' and public.radarrisas_match_text_v1(c.venue) <> ''
        and lower(rtrim(split_part(btrim(coalesce(e.ticket_url, '')), '?', 1), '/')) = v_url
        and public.radarrisas_match_text_v1(e.comedian) = v_artist
        and public.radarrisas_match_text_v1(e.venue) = public.radarrisas_match_text_v1(c.venue))
      or (v_artist <> '' and v_title <> '' and public.radarrisas_match_text_v1(c.venue) <> ''
        and public.radarrisas_match_text_v1(e.comedian) = v_artist
        and public.radarrisas_match_text_v1(e.show) = v_title
        and public.radarrisas_match_text_v1(e.venue) = public.radarrisas_match_text_v1(c.venue))
    )
  ) then raise exception 'Esta función ya existe en la cartelera'; end if;

  v_possible := coalesce(c.editorial_notes, '') ~* '(posible (duplicado|coincidencia)|possible_match)';
  if not v_possible and v_artist <> '' and c.event_date is not null and c.event_time is not null then
    select exists (
      select 1 from public.events e where e.event_time = c.event_time
        and extract(month from e.event_date) = extract(month from c.event_date)
        and extract(day from e.event_date) = extract(day from c.event_date)
        and public.radarrisas_match_text_v1(e.comedian) = v_artist
      union all
      select 1 from public.event_candidates other where other.id <> c.id and other.review_status in ('pending','approved')
        and other.event_time = c.event_time
        and extract(month from other.event_date) = extract(month from c.event_date)
        and extract(day from other.event_date) = extract(day from c.event_date)
        and (public.radarrisas_match_text_v1(other.comedian) = v_artist
          or public.radarrisas_match_text_v1(other.editorial_notes) like 'titulo original ' || v_artist || ' %')
    ) into v_possible;
  end if;
  if v_possible and not coalesce(p_duplicate_reviewed, false) then
    raise exception 'Posible duplicado: confirma explícitamente la revisión editorial';
  end if;
  return public.radarrisas_publish_candidate_internal_v1(p_candidate_id);
end $$;


-- ===== 202611270004_prepare_source_record_identity.sql =====
-- Preparación aditiva: todavía NO sustituye la protección de URL heredada.
-- Los registros existentes no se modifican ni se infieren sus identificadores.
alter table public.event_candidates
  add column if not exists source_namespace text,
  add column if not exists source_record_id text;

alter table public.event_candidates
  add constraint event_candidates_source_identity_pair_check check (
    (source_namespace is null and source_record_id is null)
    or (source_namespace is not null and source_record_id is not null
      and length(btrim(source_namespace)) between 1 and 100
      and length(btrim(source_record_id)) between 1 and 512)
  );

-- Identificador de origen y fecha/hora identifican la función del registro;
-- columnas nulas se tratan como iguales para evitar repetir fichas incompletas.
create unique index event_candidates_source_record_performance_idx
  on public.event_candidates (source_namespace, source_record_id, event_date, event_time)
  nulls not distinct
  where source_namespace is not null and source_record_id is not null;


-- ===== 202611270005_guard_legacy_candidate_urls.sql =====
-- Protección previa a cualquier sustitución del índice heredado.
-- No elimina el índice por URL ni cambia las RPC de ingesta.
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


-- ===== 202611270006_classify_source_record.sql =====
-- Clasificación restringida: los IDs nunca se devuelven a la automatización.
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


-- ===== 202611270007_ingest_source_candidate.sql =====
-- RPC de identidad explícita; la antigua permanece disponible para fuentes heredadas.
create function public.radarrisas_ingest_source_candidate_v1(p_candidate jsonb, p_incomplete boolean default false)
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
    and c.event_date is not distinct from v_date and c.event_time is not distinct from v_time limit 1;
  if v_id is not null then return jsonb_build_object('status', 'existing_candidate', 'id', v_id); end if;
  v_history := public.radarrisas_classify_candidate_history_v3(p_candidate);
  if coalesce(v_history->>'status', '') not in ('review_required', 'possible_match') then
    return jsonb_build_object('status', 'history_review_required');
  end if;
  insert into public.event_candidates (comedian,show,event_date,event_time,venue,venue_address,comuna,price_from,ticket_provider,ticket_url,source_url,source_checked_at,review_status,editorial_notes,published_event_id,discovery_key,source_namespace,source_record_id)
  values (nullif(btrim(p_candidate->>'comedian'), ''),nullif(btrim(p_candidate->>'show'), ''),v_date,v_time,
    nullif(btrim(p_candidate->>'venue'), ''),nullif(btrim(p_candidate->>'venue_address'), ''),nullif(btrim(p_candidate->>'comuna'), ''),v_price,
    nullif(btrim(p_candidate->>'ticket_provider'), ''),v_ticket_url,v_source_url,now(),'pending',
    left(case when p_incomplete then 'Título original: ' || btrim(p_candidate->>'original_title') || '; ' else '' end
      || coalesce(p_candidate->>'editorial_notes', '') || '; Historia: ' || (v_history->>'status'),2000),null,v_key,v_namespace,v_source_id)
  on conflict do nothing returning id into v_id;
  if v_id is null then
    select c.id into v_id from public.event_candidates c where c.source_namespace = v_namespace and c.source_record_id = v_source_id
      and c.event_date is not distinct from v_date and c.event_time is not distinct from v_time limit 1;
    if v_id is not null then return jsonb_build_object('status', 'existing_candidate', 'id', v_id); end if;
    return jsonb_build_object('status', 'conflict_review');
  end if;
  return jsonb_build_object('status', 'inserted', 'id', v_id);
end $$;
revoke all on function public.radarrisas_ingest_source_candidate_v1(jsonb, boolean) from public, anon, authenticated, service_role, radarrisas_automation;
grant execute on function public.radarrisas_ingest_source_candidate_v1(jsonb, boolean) to radarrisas_automation;


-- ===== 202611270008_classify_shared_urls.sql =====
-- Diferencia coincidencias editoriales de identidad de origen verificada.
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
    and c.event_date is not distinct from v_date and c.event_time is not distinct from v_time
    and (c.review_status in ('rejected','duplicate') or exists (select 1 from public.events e where e.id=c.published_event_id and e.archived_at is not null)
      or exists (select 1 from public.events_archive e where e.id=c.published_event_id))) then
    return jsonb_build_object('status', 'historical_confirmed');
  end if;
  if exists (select 1 from public.event_candidates c where c.source_namespace = v_namespace and c.source_record_id = v_id
    and c.event_date is not distinct from v_date and c.event_time is not distinct from v_time) then
    return jsonb_build_object('status', 'same_source_record');
  end if;
  if not v_inferred and v_date is not null and v_time is not null and v_artist <> '' and v_show <> '' and v_venue <> '' and exists (
    select 1 from public.events e where e.event_date=v_date and e.event_time=v_time
      and public.radarrisas_match_text_v1(e.comedian)=v_artist and public.radarrisas_match_text_v1(e.show)=v_show
      and public.radarrisas_match_text_v1(e.venue)=v_venue and e.archived_at is null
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


-- ===== 202611270009_ingest_shared_url_review.sql =====
-- Las coincidencias llegan a revisión, nunca se publican automáticamente.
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
    and c.event_date is not distinct from v_date and c.event_time is not distinct from v_time limit 1;
  if v_id is not null then return jsonb_build_object('status', 'existing_candidate', 'id', v_id); end if;
  v_history := public.radarrisas_classify_candidate_history_v3(p_candidate);
  if coalesce(v_history->>'status', '') not in ('review_required', 'possible_match', 'shared_url', 'reused_url', 'confirmed_performance') then
    return jsonb_build_object('status', 'history_review_required');
  end if;
  insert into public.event_candidates (comedian,show,event_date,event_time,venue,venue_address,comuna,price_from,ticket_provider,ticket_url,source_url,source_checked_at,review_status,editorial_notes,published_event_id,discovery_key,source_namespace,source_record_id)
  values (nullif(btrim(p_candidate->>'comedian'), ''),nullif(btrim(p_candidate->>'show'), ''),v_date,v_time,
    nullif(btrim(p_candidate->>'venue'), ''),nullif(btrim(p_candidate->>'venue_address'), ''),nullif(btrim(p_candidate->>'comuna'), ''),v_price,
    nullif(btrim(p_candidate->>'ticket_provider'), ''),v_ticket_url,v_source_url,now(),'pending',
    left(case when p_incomplete then 'Título original: ' || btrim(p_candidate->>'original_title') || '; ' else '' end
      || coalesce(p_candidate->>'editorial_notes', '') || '; Historia: ' || (v_history->>'status')
      || case when v_history->>'status' <> 'review_required' then '; Posible coincidencia entre fuentes: revisar antes de publicar' else '' end,2000),null,v_key,v_namespace,v_source_id)
  on conflict do nothing returning id into v_id;
  if v_id is null then
    select c.id into v_id from public.event_candidates c where c.source_namespace = v_namespace and c.source_record_id = v_source_id
      and c.event_date is not distinct from v_date and c.event_time is not distinct from v_time limit 1;
    if v_id is not null then return jsonb_build_object('status', 'existing_candidate', 'id', v_id); end if;
    return jsonb_build_object('status', 'conflict_review');
  end if;
  return jsonb_build_object('status', 'inserted', 'id', v_id);
end $$;


-- ===== 202611270010_queue_weak_identity_review.sql =====
-- Observaciones ambiguas sin ID: revisión editorial, no identidad fabricada.
create table public.candidate_identity_review (
  id uuid primary key default gen_random_uuid(),
  review_key text not null unique,
  source_namespace text not null,
  source_url text not null,
  ticket_url text,
  original_title text not null,
  event_date date,
  event_time time,
  venue text,
  reason text not null,
  review_status text not null default 'pending' check (review_status in ('pending','reviewed')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid
);
alter table public.candidate_identity_review enable row level security;
revoke all on public.candidate_identity_review from public, anon, authenticated, service_role, radarrisas_automation;
grant select on public.candidate_identity_review to authenticated;
create policy "Admins read identity review" on public.candidate_identity_review for select to authenticated
using (exists (select 1 from public.admin_users a where a.user_id = (select auth.uid())));

create function public.radarrisas_queue_weak_identity_v1(p_candidate jsonb, p_incomplete boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_url text := nullif(btrim(p_candidate->>'source_url'),'');
  v_ticket text := nullif(btrim(p_candidate->>'ticket_url'),'');
  v_title text := coalesce(nullif(btrim(p_candidate->>'original_title'),''), nullif(btrim(p_candidate->>'show'),''), nullif(btrim(p_candidate->>'comedian'),''));
  v_namespace text := public.radarrisas_match_text_v1(p_candidate->>'ticket_provider');
  v_date date := nullif(p_candidate->>'event_date','')::date;
  v_time time := nullif(p_candidate->>'event_time','')::time;
  v_key text;
  v_id uuid;
  v_existing public.event_candidates%rowtype;
begin
  if coalesce(auth.jwt()->>'role','') <> 'radarrisas_automation' then raise exception 'Acceso de automatización no autorizado' using errcode='42501'; end if;
  if jsonb_typeof(p_candidate) is distinct from 'object' or nullif(btrim(p_candidate->>'source_id'),'') is not null
    or v_namespace='' or v_url is null or v_url !~* '^https://[^[:space:]]+$' or length(v_url)>2048 or v_title is null or length(v_title)>500
    or (v_ticket is not null and v_ticket !~* '^https://[^[:space:]]+$')
    or (p_incomplete and coalesce(p_candidate->>'region_status','') <> 'rm') then raise exception 'Observación inválida' using errcode='22023'; end if;
  -- Misma observación heredada: no volver a crear ni editar la ficha conocida.
  select * into v_existing from public.event_candidates where discovery_key = nullif(p_candidate->>'idempotency_key','') limit 1;
  if found and public.radarrisas_match_text_v1(v_existing.ticket_provider)=v_namespace
    and public.radarrisas_match_text_v1(split_part(regexp_replace(coalesce(v_existing.editorial_notes,''),'^Título original:[[:space:]]*','','i'),';',1))=public.radarrisas_match_text_v1(v_title)
  then return jsonb_build_object('status','existing_observation'); end if;
  -- El hash representa una observación para revisión, no identifica una función.
  v_key := 'weak-review:v1:' || pg_catalog.md5(jsonb_build_array(v_namespace,lower(rtrim(split_part(v_url,'?',1),'/')),v_date,v_time,public.radarrisas_match_text_v1(v_title),public.radarrisas_match_text_v1(p_candidate->>'venue'))::text);
  insert into public.candidate_identity_review(review_key,source_namespace,source_url,ticket_url,original_title,event_date,event_time,venue,reason)
  values (v_key,v_namespace,v_url,v_ticket,v_title,v_date,v_time,nullif(btrim(p_candidate->>'venue'),''),'Identidad de origen no verificable; contrastar URL compartida e historial antes de crear o aprobar')
  on conflict(review_key) do nothing returning id into v_id;
  if v_id is null then return jsonb_build_object('status','existing_review'); end if;
  return jsonb_build_object('status','queued_review');
end $$;

create function public.radarrisas_resolve_weak_identity_v1(p_review_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not exists (select 1 from public.admin_users a where a.user_id=auth.uid()) then raise exception 'Acceso administrativo no autorizado' using errcode='42501'; end if;
  update public.candidate_identity_review set review_status='reviewed',reviewed_at=now(),reviewed_by=auth.uid() where id=p_review_id and review_status='pending';
  return found;
end $$;
revoke all on function public.radarrisas_queue_weak_identity_v1(jsonb, boolean) from public, anon, authenticated, service_role, radarrisas_automation;
revoke all on function public.radarrisas_resolve_weak_identity_v1(uuid) from public, anon, authenticated, service_role, radarrisas_automation;
grant execute on function public.radarrisas_queue_weak_identity_v1(jsonb, boolean) to radarrisas_automation;
grant execute on function public.radarrisas_resolve_weak_identity_v1(uuid) to authenticated;


-- ===== 202611270011_replace_legacy_url_index.sql =====
-- Se mantiene la protección heredada mediante trigger serializado y el índice
-- único por origen/función; las observaciones débiles tienen revisión manual.
do $$ begin
  if not exists (select 1 from pg_indexes where schemaname='public' and indexname='event_candidates_unique_ticket_datetime_idx')
    or not exists (select 1 from pg_index i join pg_class c on c.oid=i.indexrelid join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relname='event_candidates_source_record_performance_idx' and i.indisunique and i.indisvalid)
    or not exists (select 1 from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relname='event_candidates' and t.tgname='event_candidates_guard_legacy_url' and not t.tgisinternal and t.tgenabled <> 'D')
    or to_regprocedure('public.radarrisas_queue_weak_identity_v1(jsonb,boolean)') is null then
    raise exception 'Faltan protecciones previas: no se sustituye el índice heredado';
  end if;
end $$;
drop index public.event_candidates_unique_ticket_datetime_idx;


-- ===== 202611270012_preserve_source_performance.sql =====
-- La fecha editorial puede corregirse; la identidad conserva la fecha de origen.
alter table public.event_candidates
  add column source_event_date date,
  add column source_event_time time;
update public.event_candidates set source_event_date=event_date, source_event_time=event_time
where source_namespace is not null and source_record_id is not null;
alter table public.event_candidates add constraint event_candidates_source_performance_check
  check (source_namespace is not null or (source_event_date is null and source_event_time is null));
-- La protección nueva se crea y valida antes de retirar el índice anterior.
create unique index event_candidates_source_record_performance_v2_idx
  on public.event_candidates(source_namespace, source_record_id, source_event_date, source_event_time)
  nulls not distinct where source_namespace is not null and source_record_id is not null;
drop index public.event_candidates_source_record_performance_idx;
alter index public.event_candidates_source_record_performance_v2_idx rename to event_candidates_source_record_performance_idx;


-- ===== 202611270013_classify_original_performance.sql =====
-- La clasificación usa la fecha original, no la edición administrativa.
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
  if not v_inferred and v_date is not null and v_time is not null and v_artist <> '' and v_show <> '' and v_venue <> '' and exists (
    select 1 from public.events e where e.event_date=v_date and e.event_time=v_time
      and public.radarrisas_match_text_v1(e.comedian)=v_artist and public.radarrisas_match_text_v1(e.show)=v_show
      and public.radarrisas_match_text_v1(e.venue)=v_venue and e.archived_at is null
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


-- ===== 202611270014_ingest_original_performance.sql =====
-- No se pierden correcciones editoriales al repetir la misma fuente.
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


-- ===== 202611270015_manual_weak_identity_candidate.sql =====
-- Solo un administrador puede convertir una observación débil en candidata.
alter table public.candidate_identity_review add column candidate_id uuid references public.event_candidates(id);
create function public.radarrisas_create_candidate_from_identity_review_v1(p_review_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_review public.candidate_identity_review%rowtype; v_id uuid;
begin
  if auth.uid() is null or not exists(select 1 from public.admin_users a where a.user_id=auth.uid()) then
    raise exception 'Acceso administrativo no autorizado' using errcode='42501';
  end if;
  select * into v_review from public.candidate_identity_review where id=p_review_id for update;
  if not found then raise exception 'La observación no existe'; end if;
  if v_review.candidate_id is not null then return v_review.candidate_id; end if;
  if v_review.review_status <> 'pending' then raise exception 'La observación ya fue revisada'; end if;
  -- El UUID es una identidad administrativa interna, no un ID de ticketera.
  insert into public.event_candidates (event_date,event_time,venue,ticket_provider,ticket_url,source_url,review_status,editorial_notes,discovery_key,source_namespace,source_record_id,source_event_date,source_event_time)
  values (v_review.event_date,v_review.event_time,v_review.venue,v_review.source_namespace,v_review.ticket_url,v_review.source_url,'pending',
    left('Título original: ' || v_review.original_title || '; Posible coincidencia: identidad de origen sin verificar; creada mediante revisión administrativa',2000),
    'manual-review:' || v_review.id::text,'revision manual',v_review.id::text,v_review.event_date,v_review.event_time)
  returning id into v_id;
  update public.candidate_identity_review set review_status='reviewed',reviewed_at=now(),reviewed_by=auth.uid(),candidate_id=v_id where id=v_review.id;
  return v_id;
end $$;
revoke all on function public.radarrisas_create_candidate_from_identity_review_v1(uuid) from public, anon, authenticated, service_role, radarrisas_automation;
grant execute on function public.radarrisas_create_candidate_from_identity_review_v1(uuid) to authenticated;


-- ===== 202611270016_preserve_inferred_history_uncertainty.sql =====
-- Un año inferido en la publicación previa tampoco confirma la coincidencia.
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


-- ===== 202611270017_review_incomplete_source_identity.sql =====
-- Una ficha incompleta no se duplica al recibir un horario después.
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


-- ===== 202611270018_queue_incomplete_source_identity.sql =====
-- La bandeja admite IDs conocidos con función original incompleta.
alter table public.candidate_identity_review add column source_record_id text;
create or replace function public.radarrisas_queue_weak_identity_v1(p_candidate jsonb, p_incomplete boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_source_id text := nullif(btrim(p_candidate->>'source_id'),'');
  v_url text := nullif(btrim(p_candidate->>'source_url'),'');
  v_ticket text := nullif(btrim(p_candidate->>'ticket_url'),'');
  v_title text := coalesce(nullif(btrim(p_candidate->>'original_title'),''), nullif(btrim(p_candidate->>'show'),''), nullif(btrim(p_candidate->>'comedian'),''));
  v_namespace text := public.radarrisas_match_text_v1(p_candidate->>'ticket_provider');
  v_date date := nullif(p_candidate->>'event_date','')::date;
  v_time time := nullif(p_candidate->>'event_time','')::time;
  v_key text;
  v_id uuid;
  v_existing public.event_candidates%rowtype;
begin
  if coalesce(auth.jwt()->>'role','') <> 'radarrisas_automation' then raise exception 'Acceso de automatización no autorizado' using errcode='42501'; end if;
  if jsonb_typeof(p_candidate) is distinct from 'object'
    or v_namespace='' or v_url is null or v_url !~* '^https://[^[:space:]]+$' or length(v_url)>2048 or v_title is null or length(v_title)>500
    or (v_ticket is not null and v_ticket !~* '^https://[^[:space:]]+$')
    or (p_incomplete and coalesce(p_candidate->>'region_status','') <> 'rm') then raise exception 'Observación inválida' using errcode='22023'; end if;
  if v_source_id is not null and (coalesce((p_candidate->>'source_id_verified')::boolean,false) is not true
    or p_candidate->>'source_namespace' is distinct from v_namespace
    or not exists (select 1 from public.event_candidates c where c.source_namespace=v_namespace and c.source_record_id=v_source_id
      and (c.source_event_date is null or c.source_event_time is null))) then
    raise exception 'Identidad de origen incompleta no verificable' using errcode='22023';
  end if;
  -- Misma observación heredada: no volver a crear ni editar la ficha conocida.
  select * into v_existing from public.event_candidates where discovery_key = nullif(p_candidate->>'idempotency_key','') limit 1;
  if found and public.radarrisas_match_text_v1(v_existing.ticket_provider)=v_namespace
    and public.radarrisas_match_text_v1(split_part(regexp_replace(coalesce(v_existing.editorial_notes,''),'^Título original:[[:space:]]*','','i'),';',1))=public.radarrisas_match_text_v1(v_title)
  then return jsonb_build_object('status','existing_observation'); end if;
  -- El hash representa una observación para revisión, no identifica una función.
  v_key := 'weak-review:v1:' || pg_catalog.md5(jsonb_build_array(v_namespace,v_source_id,lower(rtrim(split_part(v_url,'?',1),'/')),v_date,v_time,public.radarrisas_match_text_v1(v_title),public.radarrisas_match_text_v1(p_candidate->>'venue'))::text);
  insert into public.candidate_identity_review(review_key,source_namespace,source_record_id,source_url,ticket_url,original_title,event_date,event_time,venue,reason)
  values (v_key,v_namespace,v_source_id,v_url,v_ticket,v_title,v_date,v_time,nullif(btrim(p_candidate->>'venue'),''),case when v_source_id is null then 'Identidad de origen no verificable; contrastar URL compartida e historial antes de crear o aprobar' else 'Registro de origen sin fecha u hora completa: contrastar si es la misma función antes de crear o aprobar' end)
  on conflict(review_key) do nothing returning id into v_id;
  if v_id is null then return jsonb_build_object('status','existing_review'); end if;
  return jsonb_build_object('status','queued_review');
end $$;


-- ===== 202611300001_structured_event_evidence.sql =====
-- Append-only source observations. This is provenance, not proof of truth or publication authority.
create table public.event_evidence_observations (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null,
  observed_at timestamptz not null,
  extractor_version text not null check (extractor_version ~ '^[a-zA-Z0-9._-]{1,80}$'),
  source text not null check (source in ('Ticketplus','PuntoTicket','Comedy Pass','Club San Miguel','Ticketealo','Palermo Teatro Bar')),
  source_record_id text check (source_record_id is null or length(source_record_id) between 1 and 512),
  origin_key text not null check (origin_key ~ '^origin:v1:[a-f0-9]{64}$'),
  performance_key text check (performance_key is null or performance_key ~ '^performance:v1:[a-f0-9]{64}$'),
  source_url text not null check (length(source_url) <= 2048 and source_url ~* '^https://[^/@[:space:]]+(/|$)'),
  ticket_url text check (ticket_url is null or (length(ticket_url) <= 2048 and ticket_url ~* '^https://[^/@[:space:]]+(/|$)')),
  normalized_date date,
  normalized_time time,
  date_status text not null check (date_status in ('confirmed','inferred','ambiguous','unknown','contradictory')),
  year_inference_method text,
  evidence jsonb not null check (jsonb_typeof(evidence) = 'object' and octet_length(evidence::text) <= 24000),
  payload_hash text not null,
  created_at timestamptz not null default now(),
  constraint evidence_inferred_method check (date_status <> 'inferred' or nullif(btrim(year_inference_method),'') is not null),
  constraint evidence_performance_complete check (performance_key is null or (normalized_date is not null and normalized_time is not null))
);
create unique index event_evidence_observation_run_identity_idx on public.event_evidence_observations
  (run_id,source,origin_key,performance_key) nulls not distinct;
create index event_evidence_source_identity_idx on public.event_evidence_observations (source,origin_key,normalized_date,normalized_time);

-- Relations are reviewed assertions, not an automatic merge of candidates.
create table public.event_evidence_links (
  observation_id uuid not null references public.event_evidence_observations(id),
  candidate_id uuid not null references public.event_candidates(id),
  relation text not null check (relation in ('same_performance','possible_match','contradictory')),
  created_at timestamptz not null default now(),
  primary key (observation_id,candidate_id)
);
alter table public.event_evidence_observations enable row level security;
alter table public.event_evidence_links enable row level security;
revoke all on public.event_evidence_observations, public.event_evidence_links from public, anon, authenticated, service_role, radarrisas_automation;
grant select on public.event_evidence_observations, public.event_evidence_links to authenticated;
create policy evidence_admin_read on public.event_evidence_observations for select to authenticated using (exists (select 1 from public.admin_users a where a.user_id = auth.uid()));
create policy evidence_links_admin_read on public.event_evidence_links for select to authenticated using (exists (select 1 from public.admin_users a where a.user_id = auth.uid()));

create function public.radarrisas_record_event_evidence_v1(p_observation jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid; v_hash text; v_existing_hash text;
  v_run uuid; v_source text; v_origin text; v_performance text;
  v_observed timestamptz; v_date date; v_time time; v_status text; v_method text;
begin
  if coalesce(auth.jwt()->>'role','') <> 'radarrisas_automation' then raise exception 'Acceso no autorizado' using errcode='42501'; end if;
  if jsonb_typeof(p_observation) is distinct from 'object' or octet_length(p_observation::text)>32000 or jsonb_typeof(p_observation->'evidence') is distinct from 'object' then raise exception 'Observación inválida' using errcode='22023'; end if;
  v_run := (p_observation->>'run_id')::uuid;
  v_source := p_observation->>'source'; v_origin := p_observation->>'origin_key';
  v_performance := nullif(p_observation->>'performance_key','');
  v_observed := (p_observation->>'observed_at')::timestamptz;
  v_date := nullif(p_observation->>'normalized_date','')::date;
  v_time := nullif(p_observation->>'normalized_time','')::time;
  v_status := p_observation->>'date_status'; v_method := nullif(p_observation->>'year_inference_method','');
  if v_run is null or v_observed is null or v_observed > now() + interval '5 minutes' or v_observed < now() - interval '7 days' then raise exception 'Fecha de observación inválida' using errcode='22023'; end if;
  if jsonb_typeof(p_observation->'evidence'->'fields') is distinct from 'object' or jsonb_typeof(p_observation->'evidence'->'conflicts') is distinct from 'array' then raise exception 'Evidencia estructurada inválida' using errcode='22023'; end if;
  if v_performance is not null and (v_date is null or v_time is null or v_performance <> 'performance:v1:' || encode(sha256(convert_to(format('["%s","%s"]',v_date::text,to_char(v_time,'HH24:MI')),'UTF8')),'hex')) then raise exception 'Identidad de función inconsistente' using errcode='22023'; end if;
  if exists (select 1 from jsonb_each(p_observation->'evidence'->'fields') f where jsonb_typeof(f.value) is distinct from 'object' or coalesce(f.value->>'status','') not in ('confirmed','inferred','unknown','contradictory') or nullif(btrim(f.value->>'provenance'),'') is null) then raise exception 'Campo de evidencia inválido' using errcode='22023'; end if;
  if exists (select 1 from jsonb_array_elements(p_observation->'evidence'->'conflicts') c where jsonb_typeof(c) <> 'string') then raise exception 'Conflictos inválidos' using errcode='22023'; end if;
  if v_status not in ('confirmed','inferred','ambiguous','unknown','contradictory') or v_status is null then raise exception 'Confianza temporal inválida' using errcode='22023'; end if;
  v_hash := pg_catalog.md5(p_observation::text);
  insert into public.event_evidence_observations(run_id,observed_at,extractor_version,source,source_record_id,origin_key,performance_key,source_url,ticket_url,normalized_date,normalized_time,date_status,year_inference_method,evidence,payload_hash)
  values(v_run,v_observed,p_observation->>'extractor_version',v_source,nullif(p_observation->>'source_record_id',''),v_origin,v_performance,p_observation->>'source_url',nullif(p_observation->>'ticket_url',''),v_date,v_time,v_status,v_method,p_observation->'evidence',v_hash)
  on conflict (run_id,source,origin_key,performance_key) do nothing returning id into v_id;
  if v_id is not null then return jsonb_build_object('status','inserted','id',v_id); end if;
  select id,payload_hash into v_id,v_existing_hash from public.event_evidence_observations where run_id=v_run and source=v_source and origin_key=v_origin and performance_key is not distinct from v_performance;
  if v_hash is distinct from v_existing_hash then raise exception 'Observación existente con contenido contradictorio' using errcode='23505'; end if;
  return jsonb_build_object('status','existing_observation','id',v_id);
end $$;
revoke all on function public.radarrisas_record_event_evidence_v1(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.radarrisas_record_event_evidence_v1(jsonb) to radarrisas_automation;


-- ===== 202611300002_evidence_date_consistency.sql =====
alter table public.event_evidence_observations
  add constraint evidence_asserted_date_present check (date_status not in ('confirmed','inferred') or normalized_date is not null),
  add constraint evidence_inference_method_length check (year_inference_method is null or length(year_inference_method) <= 120);


-- ===== 202611300003_evidence_source_association.sql =====
alter table public.event_evidence_links drop constraint event_evidence_links_relation_check;
alter table public.event_evidence_links add constraint event_evidence_links_relation_check
  check (relation in ('same_performance','same_source_record','possible_match','contradictory'));

-- Only an exact, source-specific record ID plus the original date AND time
-- establishes this link. It is not a cross-source identity or publication.
create function public.radarrisas_link_source_observation_v1(p_observation_id uuid, p_candidate_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_inserted integer;
begin
  if coalesce(auth.jwt()->>'role','') <> 'radarrisas_automation' then
    raise exception 'Acceso no autorizado' using errcode='42501';
  end if;
  if not exists (
    select 1 from public.event_evidence_observations o
    join public.event_candidates c on c.id=p_candidate_id
    where o.id=p_observation_id and c.review_status='pending'
      and o.source=c.ticket_provider and o.source_record_id is not null
      and o.source_record_id=c.source_record_id
      and o.normalized_date=c.source_event_date and o.normalized_time=c.source_event_time
  ) then raise exception 'Identidad de origen o función no verificable' using errcode='22023'; end if;
  if (select count(*) from public.event_candidates c join public.event_evidence_observations o on o.id=p_observation_id
      where c.review_status='pending' and o.source=c.ticket_provider and o.source_record_id=c.source_record_id
        and o.normalized_date=c.source_event_date and o.normalized_time=c.source_event_time) <> 1 then
    raise exception 'Identidad de origen ambigua' using errcode='22023';
  end if;
  insert into public.event_evidence_links(observation_id,candidate_id,relation)
  values(p_observation_id,p_candidate_id,'same_source_record')
  on conflict (observation_id,candidate_id) do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted=0 and not exists (select 1 from public.event_evidence_links where observation_id=p_observation_id and candidate_id=p_candidate_id and relation='same_source_record') then
    raise exception 'Relación previa diferente: requiere revisión' using errcode='23505';
  end if;
  return jsonb_build_object('status',case when v_inserted=1 then 'inserted' else 'existing' end);
end $$;
revoke all on function public.radarrisas_link_source_observation_v1(uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function public.radarrisas_link_source_observation_v1(uuid,uuid) to radarrisas_automation;


-- ===== 202611300004_automatic_publishing_controls.sql =====
-- Controls only. No publication RPC is installed by this migration.
create table public.automatic_publishing_config (
  singleton boolean primary key default true check (singleton),
  mode text not null check (mode in ('MANUAL','HYBRID','EXTENDED')),
  enabled boolean not null default false,
  policy_version text not null check (policy_version ~ '^[A-Za-z0-9._-]{1,80}$'),
  authorized_sources jsonb not null default '{}'::jsonb check (jsonb_typeof(authorized_sources)='object'),
  revision bigint not null default 1 check (revision > 0),
  changed_at timestamptz not null default now(),
  changed_by uuid
);
insert into public.automatic_publishing_config(singleton,mode,enabled,policy_version,authorized_sources)
values(true,'MANUAL',false,'a2-v1','{}'::jsonb);

create table public.automatic_publishing_config_history (
  revision bigint primary key,
  mode text not null,
  enabled boolean not null,
  policy_version text not null,
  authorized_sources jsonb not null,
  changed_at timestamptz not null,
  changed_by uuid
);
insert into public.automatic_publishing_config_history
select revision,mode,enabled,policy_version,authorized_sources,changed_at,changed_by from public.automatic_publishing_config;

create table public.automatic_publishing_decisions (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references public.event_candidates(id),
  run_id uuid not null,
  source text,
  mode text,
  policy_version text,
  config_revision bigint,
  evaluated_at timestamptz not null default now(),
  result text not null check (result in ('blocked','review','published')),
  reasons jsonb not null check (jsonb_typeof(reasons)='array'),
  evidence jsonb not null default '{}'::jsonb check (jsonb_typeof(evidence)='object'),
  performance_identity text,
  event_id uuid references public.events(id),
  unique(run_id,candidate_id)
);

alter table public.automatic_publishing_config enable row level security;
alter table public.automatic_publishing_config_history enable row level security;
alter table public.automatic_publishing_decisions enable row level security;
revoke all on public.automatic_publishing_config,public.automatic_publishing_config_history,public.automatic_publishing_decisions from public,anon,authenticated,service_role,radarrisas_automation;
grant select on public.automatic_publishing_config,public.automatic_publishing_config_history,public.automatic_publishing_decisions to authenticated;
create policy auto_config_admin_read on public.automatic_publishing_config for select to authenticated using (exists(select 1 from public.admin_users where user_id=auth.uid()));
create policy auto_config_history_admin_read on public.automatic_publishing_config_history for select to authenticated using (exists(select 1 from public.admin_users where user_id=auth.uid()));
create policy auto_decisions_admin_read on public.automatic_publishing_decisions for select to authenticated using (exists(select 1 from public.admin_users where user_id=auth.uid()));

-- The same global transaction lock is used by manual publication. Future
-- automatic publication MUST take this lock before reading the config and
-- retain it through commit, so disabling waits for earlier transactions.
create function public.radarrisas_set_automatic_publishing_config_v1(p_mode text,p_enabled boolean,p_policy_version text,p_sources jsonb)
returns bigint language plpgsql security definer set search_path='' as $$
declare v_revision bigint; v_entry record;
begin
  if auth.uid() is null or not exists(select 1 from public.admin_users where user_id=auth.uid()) then
    raise exception 'Acceso administrativo no autorizado' using errcode='42501';
  end if;
  if p_mode is null or p_mode not in ('MANUAL','HYBRID','EXTENDED') or p_enabled is null or p_policy_version is null or p_policy_version !~ '^[A-Za-z0-9._-]{1,80}$' or jsonb_typeof(p_sources) is distinct from 'object' then
    raise exception 'Configuración inválida' using errcode='22023';
  end if;
  for v_entry in select key,value from jsonb_each(p_sources) loop
    if v_entry.key not in ('Ticketplus','PuntoTicket','Comedy Pass','Club San Miguel','Ticketealo','Palermo Teatro Bar') or jsonb_typeof(v_entry.value) <> 'boolean' then
      raise exception 'Autorización de fuente inválida' using errcode='22023';
    end if;
  end loop;
  perform pg_catalog.pg_advisory_xact_lock(19771024);
  update public.automatic_publishing_config set mode=p_mode,enabled=p_enabled,policy_version=p_policy_version,authorized_sources=p_sources,revision=revision+1,changed_at=clock_timestamp(),changed_by=auth.uid() where singleton returning revision into v_revision;
  if v_revision is null then raise exception 'Configuración ausente' using errcode='55000'; end if;
  insert into public.automatic_publishing_config_history select revision,mode,enabled,policy_version,authorized_sources,changed_at,changed_by from public.automatic_publishing_config where singleton;
  return v_revision;
end $$;
revoke all on function public.radarrisas_set_automatic_publishing_config_v1(text,boolean,text,jsonb) from public,anon,authenticated,service_role,radarrisas_automation;
grant execute on function public.radarrisas_set_automatic_publishing_config_v1(text,boolean,text,jsonb) to authenticated;

-- Fail closed until a server-side evaluator can establish trustworthy
-- provenance and parity with A.2. It cannot publish or mutate any records.
create function public.radarrisas_automatic_publication_gate_v1(p_candidate_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare cfg public.automatic_publishing_config%rowtype; c public.event_candidates%rowtype; reasons jsonb := '[]'::jsonb;
begin
  if coalesce(auth.jwt()->>'role','') <> 'radarrisas_automation' then raise exception 'Acceso no autorizado' using errcode='42501'; end if;
  select * into cfg from public.automatic_publishing_config where singleton;
  if not found then return jsonb_build_object('status','blocked','reasons',jsonb_build_array('config_missing')); end if;
  if cfg.policy_version <> 'a2-v1' or exists (select 1 from jsonb_each(cfg.authorized_sources) e where e.key not in ('Ticketplus','PuntoTicket','Comedy Pass','Club San Miguel','Ticketealo','Palermo Teatro Bar') or jsonb_typeof(e.value) <> 'boolean') then
    return jsonb_build_object('status','blocked','reasons',jsonb_build_array('config_invalid'));
  end if;
  select * into c from public.event_candidates where id=p_candidate_id;
  if not found then return jsonb_build_object('status','blocked','reasons',jsonb_build_array('candidate_missing')); end if;
  if cfg.enabled is not true then reasons := reasons || jsonb_build_array('disabled'); end if;
  if cfg.mode='MANUAL' then reasons := reasons || jsonb_build_array('manual_mode'); end if;
  if coalesce(cfg.authorized_sources->>c.ticket_provider,'false') <> 'true' then reasons := reasons || jsonb_build_array('source_not_authorized'); end if;
  if c.review_status <> 'pending' then reasons := reasons || jsonb_build_array('candidate_not_pending'); end if;
  reasons := reasons || jsonb_build_array('server_evidence_verification_not_implemented');
  return jsonb_build_object('status','blocked','mode',cfg.mode,'policy_version',cfg.policy_version,'config_revision',cfg.revision,'reasons',reasons);
end $$;
revoke all on function public.radarrisas_automatic_publication_gate_v1(uuid) from public,anon,authenticated,service_role,radarrisas_automation;
grant execute on function public.radarrisas_automatic_publication_gate_v1(uuid) to radarrisas_automation;


-- ===== 202611300005_independent_source_verification.sql =====
do $$ begin
 if not exists(select 1 from pg_roles where rolname='radarrisas_verifier') then create role radarrisas_verifier nologin noinherit; end if;
end $$;
grant radarrisas_verifier to authenticator;
grant usage on schema public to radarrisas_verifier;
create table private.radarrisas_verifier_principals (
 user_id uuid primary key references auth.users(id) on delete cascade,
 label text not null,
 enabled boolean not null default true,
 created_at timestamptz not null default now()
);
alter table private.radarrisas_verifier_principals enable row level security;
revoke all on private.radarrisas_verifier_principals from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;

-- One account can never act as both ingestor and verifier. Existing admin
-- claims are preserved for users who are neither registered principal.
create or replace function public.radarrisas_custom_access_token_hook(event jsonb)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare claims jsonb := coalesce(event->'claims','{}'::jsonb); uid uuid := nullif(event->>'user_id','')::uuid; ingest boolean; verify boolean;
begin
 select exists(select 1 from private.radarrisas_automation_principals where user_id=uid and enabled) into ingest;
 select exists(select 1 from private.radarrisas_verifier_principals where user_id=uid and enabled) into verify;
 if ingest and verify then raise exception 'Identidades técnicas superpuestas'; end if;
 if ingest then claims := jsonb_set(claims,'{role}',to_jsonb('radarrisas_automation'::text),true);
 elsif verify then claims := jsonb_set(claims,'{role}',to_jsonb('radarrisas_verifier'::text),true); end if;
 return jsonb_set(event,'{claims}',claims,true);
end $$;
revoke all on function public.radarrisas_custom_access_token_hook(jsonb) from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;
grant execute on function public.radarrisas_custom_access_token_hook(jsonb) to supabase_auth_admin;

create table public.event_source_verifications (
 id uuid primary key default gen_random_uuid(),
 observation_id uuid not null references public.event_evidence_observations(id),
 observation_hash text not null,
 performance_key text,
 source text not null,
 requested_url text not null,
 fetched_url text not null,
 checked_at timestamptz not null,
 expires_at timestamptz not null,
 verifier_version text not null check(verifier_version ~ '^[A-Za-z0-9._-]{1,80}$'),
 run_id uuid not null,
 verifier_user_id uuid not null references auth.users(id),
 result text not null check(result in ('verified','mismatch','unavailable')),
 attributes jsonb not null check(jsonb_typeof(attributes)='object' and octet_length(attributes::text)<=24000),
 conflicts jsonb not null check(jsonb_typeof(conflicts)='array' and octet_length(conflicts::text)<=12000),
 created_at timestamptz not null default now(),
 unique(run_id,observation_id)
);
alter table public.event_source_verifications enable row level security;
revoke all on public.event_source_verifications from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;
grant select on public.event_source_verifications to authenticated;
create policy source_verifications_admin_read on public.event_source_verifications for select to authenticated using(exists(select 1 from public.admin_users where user_id=auth.uid()));

create function public.radarrisas_get_verification_observation_v1(p_observation_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare o public.event_evidence_observations%rowtype; uid uuid:=auth.uid();
begin
 if coalesce(auth.jwt()->>'role','') <> 'radarrisas_verifier' or uid is null or not exists(select 1 from private.radarrisas_verifier_principals where user_id=uid and enabled) or exists(select 1 from private.radarrisas_automation_principals where user_id=uid and enabled) then raise exception 'Verificador no autorizado' using errcode='42501'; end if;
 select * into o from public.event_evidence_observations where id=p_observation_id;
 if not found then raise exception 'Observación inexistente' using errcode='22023'; end if;
 return jsonb_build_object('id',o.id,'source',o.source,'source_record_id',o.source_record_id,'source_url',o.source_url,'normalized_date',o.normalized_date,'normalized_time',o.normalized_time,'date_status',o.date_status,'evidence',o.evidence);
end $$;
revoke all on function public.radarrisas_get_verification_observation_v1(uuid) from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;
grant execute on function public.radarrisas_get_verification_observation_v1(uuid) to radarrisas_verifier;

create function public.radarrisas_record_source_verification_v1(p jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare o public.event_evidence_observations%rowtype; uid uuid := auth.uid(); checked timestamptz; rid uuid; inserted uuid; existing public.event_source_verifications%rowtype; result text;
begin
 if coalesce(auth.jwt()->>'role','') <> 'radarrisas_verifier' or uid is null or not exists(select 1 from private.radarrisas_verifier_principals where user_id=uid and enabled) or exists(select 1 from private.radarrisas_automation_principals where user_id=uid and enabled) then raise exception 'Verificador no autorizado' using errcode='42501'; end if;
 if jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>40000 then raise exception 'Verificación inválida' using errcode='22023'; end if;
 select * into o from public.event_evidence_observations where id=(p->>'observation_id')::uuid;
 if not found then raise exception 'Observación inexistente' using errcode='22023'; end if;
 rid := (p->>'run_id')::uuid; checked := (p->>'checked_at')::timestamptz; result := p->>'result';
 if rid is null or checked is null or checked>clock_timestamp()+interval '5 minutes' or checked<clock_timestamp()-interval '1 hour' or result not in ('verified','mismatch','unavailable') or result is null then raise exception 'Estado o fecha inválidos' using errcode='22023'; end if;
 if p->>'requested_url' is distinct from o.source_url or coalesce(p->>'fetched_url','') !~* '^https://[^/@[:space:]]+(/|$)' or jsonb_typeof(p->'attributes') is distinct from 'object' or jsonb_typeof(p->'conflicts') is distinct from 'array' then raise exception 'Procedencia inválida' using errcode='22023'; end if;
 if not (case o.source
   when 'Ticketplus' then p->>'fetched_url' ~* '^https://(www\.)?ticketplus\.cl(/|$)'
   when 'PuntoTicket' then p->>'fetched_url' ~* '^https://(www\.)?puntoticket\.com(/|$)'
   when 'Comedy Pass' then p->>'fetched_url' ~* '^https://(www\.)?comedypass\.online(/|$)'
   when 'Club San Miguel' then p->>'fetched_url' ~* '^https://(www\.)?elclubsanmiguel\.com(/|$)' or p->>'fetched_url' = 'https://linktree-premium-production.up.railway.app/api/shows'
   when 'Ticketealo' then p->>'fetched_url' ~* '^https://(www\.)?ticketealo\.cl(/|$)'
   when 'Palermo Teatro Bar' then p->>'fetched_url' ~* '^https://(www\.)?palermoteatrobar\.cl(/|$)'
   else false end) then raise exception 'Dominio de verificación no autorizado' using errcode='22023'; end if;
 if exists(select 1 from jsonb_each(p->'attributes') x where x.key not in ('title','event_date','event_time','venue','category','source_record_id','address','commune','region','evidence_excerpt') or jsonb_typeof(x.value) not in ('string','null')) or exists(select 1 from jsonb_array_elements(p->'conflicts') x where jsonb_typeof(x)<>'string') then raise exception 'Atributos de verificación inválidos' using errcode='22023'; end if;
 if result='verified' and jsonb_array_length(p->'conflicts')>0 then raise exception 'Resultado contradictorio' using errcode='22023'; end if;
 if result='verified' and (o.normalized_date is null or o.normalized_time is null or nullif(p->'attributes'->>'title','') is null or nullif(p->'attributes'->>'venue','') is null or nullif(p->'attributes'->>'category','') is null or p->'attributes'->>'event_date' is distinct from o.normalized_date::text or p->'attributes'->>'event_time' is distinct from to_char(o.normalized_time,'HH24:MI') or public.radarrisas_match_text_v1(p->'attributes'->>'title') <> public.radarrisas_match_text_v1(o.evidence->'fields'->'title'->>'value') or (nullif(o.evidence->'fields'->'venue'->>'value','') is not null and public.radarrisas_match_text_v1(p->'attributes'->>'venue') <> public.radarrisas_match_text_v1(o.evidence->'fields'->'venue'->>'value')) or (o.source_record_id is not null and p->'attributes'->>'source_record_id' is distinct from o.source_record_id)) then raise exception 'La verificación no coincide con la función' using errcode='22023'; end if;
 insert into public.event_source_verifications(observation_id,observation_hash,performance_key,source,requested_url,fetched_url,checked_at,expires_at,verifier_version,run_id,verifier_user_id,result,attributes,conflicts)
 values(o.id,o.payload_hash,o.performance_key,o.source,o.source_url,p->>'fetched_url',checked,checked+interval '24 hours',p->>'verifier_version',rid,uid,result,p->'attributes',p->'conflicts')
 on conflict(run_id,observation_id) do nothing returning id into inserted;
 if inserted is not null then return jsonb_build_object('status','inserted','id',inserted); end if;
 select * into existing from public.event_source_verifications where run_id=rid and observation_id=o.id;
 if existing.observation_hash<>o.payload_hash or existing.verifier_user_id<>uid or existing.result<>result or existing.attributes<>p->'attributes' or existing.conflicts<>p->'conflicts' or existing.checked_at<>checked or existing.fetched_url<>p->>'fetched_url' or existing.verifier_version<>p->>'verifier_version' then raise exception 'Verificación contradictoria' using errcode='23505'; end if;
 return jsonb_build_object('status','existing','id',existing.id);
end $$;
revoke all on function public.radarrisas_record_source_verification_v1(jsonb) from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;
grant execute on function public.radarrisas_record_source_verification_v1(jsonb) to radarrisas_verifier;


-- ===== 202612010001_automatic_publication_engine.sql =====
-- Incremental staging validation only; production requires separate approval.
-- The stored hash refers to the complete original observation. Prevent even
-- privileged accidental edits from changing fields while leaving that hash.
create function public.radarrisas_reject_evidence_mutation_v1()
returns trigger language plpgsql set search_path='' as $$
begin raise exception 'Las observaciones son inmutables' using errcode='55000'; end $$;
revoke all on function public.radarrisas_reject_evidence_mutation_v1() from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;
create trigger radarrisas_observation_immutable before update or delete on public.event_evidence_observations
for each row execute function public.radarrisas_reject_evidence_mutation_v1();
-- A link claim is independently attested by the verifier and bound to the
-- exact verification; ingest-provided ticket URLs alone are insufficient.
create table public.event_verified_ticket_links (
 verification_id uuid primary key references public.event_source_verifications(id),
 ticket_url text not null check (ticket_url ~* '^https://[^/@[:space:]]+(/|$)' and length(ticket_url)<=2048),
 verifier_user_id uuid not null references auth.users(id),
 created_at timestamptz not null default now()
);
alter table public.event_verified_ticket_links enable row level security;
revoke all on public.event_verified_ticket_links from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;
grant select on public.event_verified_ticket_links to authenticated;
create policy verified_ticket_links_admin_read on public.event_verified_ticket_links for select to authenticated using(exists(select 1 from public.admin_users where user_id=auth.uid()));
create function public.radarrisas_record_verified_ticket_link_v1(p_verification_id uuid,p_ticket_url text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v public.event_source_verifications%rowtype; o public.event_evidence_observations%rowtype; n integer;
begin
 if coalesce(auth.jwt()->>'role','') <> 'radarrisas_verifier' or auth.uid() is null or not exists(select 1 from private.radarrisas_verifier_principals where user_id=auth.uid() and enabled) or exists(select 1 from private.radarrisas_automation_principals where user_id=auth.uid() and enabled) then raise exception 'Acceso no autorizado' using errcode='42501'; end if;
 select * into v from public.event_source_verifications where id=p_verification_id;
 if not found or v.result<>'verified' or v.verifier_user_id<>auth.uid() or v.expires_at<=clock_timestamp() then raise exception 'Verificación inválida' using errcode='22023'; end if;
 select * into o from public.event_evidence_observations where id=v.observation_id;
 if v.observation_hash<>o.payload_hash or p_ticket_url is distinct from o.ticket_url or p_ticket_url !~* '^https://[^/@[:space:]]+(/|$)' then raise exception 'Enlace no corresponde a observación' using errcode='22023'; end if;
 insert into public.event_verified_ticket_links(verification_id,ticket_url,verifier_user_id) values(v.id,p_ticket_url,auth.uid()) on conflict(verification_id) do nothing;
 get diagnostics n = row_count;
 if n=0 and not exists(select 1 from public.event_verified_ticket_links where verification_id=v.id and ticket_url=p_ticket_url and verifier_user_id=auth.uid()) then raise exception 'Enlace previo distinto' using errcode='23505'; end if;
 return jsonb_build_object('status',case when n=1 then 'inserted' else 'existing' end);
end $$;
revoke all on function public.radarrisas_record_verified_ticket_link_v1(uuid,text) from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;
grant execute on function public.radarrisas_record_verified_ticket_link_v1(uuid,text) to radarrisas_verifier;

-- An inferred year cannot become backed merely because a verifier echoes the
-- inferred normalized date. Require a separate, source-derived attestation.
create table public.event_verified_year_evidence (
 verification_id uuid primary key references public.event_source_verifications(id),
 method text not null check(method in ('explicit_year_from_source','active_calendar_180d')),
 verifier_user_id uuid not null references auth.users(id),
 created_at timestamptz not null default now()
);
alter table public.event_verified_year_evidence enable row level security;
revoke all on public.event_verified_year_evidence from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;
grant select on public.event_verified_year_evidence to authenticated;
create policy verified_year_admin_read on public.event_verified_year_evidence for select to authenticated using(exists(select 1 from public.admin_users where user_id=auth.uid()));
create function public.radarrisas_record_verified_year_evidence_v1(p_verification_id uuid,p_method text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v public.event_source_verifications%rowtype; o public.event_evidence_observations%rowtype; original jsonb; n integer;
begin
 if coalesce(auth.jwt()->>'role','') <> 'radarrisas_verifier' or auth.uid() is null or not exists(select 1 from private.radarrisas_verifier_principals where user_id=auth.uid() and enabled) or exists(select 1 from private.radarrisas_automation_principals where user_id=auth.uid() and enabled) then raise exception 'Acceso no autorizado' using errcode='42501'; end if;
 select * into v from public.event_source_verifications where id=p_verification_id;
 if not found or v.result<>'verified' or v.verifier_user_id<>auth.uid() or v.expires_at<=clock_timestamp() or p_method not in ('explicit_year_from_source','active_calendar_180d') or p_method is null then raise exception 'Evidencia temporal inválida' using errcode='22023'; end if;
 if p_method='active_calendar_180d' then
  select * into o from public.event_evidence_observations where id=v.observation_id;
  begin original:=(o.evidence->'fields'->'original_date'->>'value')::jsonb; exception when others then raise exception 'Fecha original inválida' using errcode='22023'; end;
  if o.date_status<>'inferred' or o.evidence->'fields'->'original_date'->>'status' is distinct from 'confirmed' or o.evidence->'fields'->'original_time'->>'status' is distinct from 'confirmed' or o.evidence->'fields'->'original_time'->>'value' is distinct from to_char(o.normalized_time,'HH24:MI') or o.evidence->'fields'->'active_upcoming_listing'->>'status' is distinct from 'confirmed' or o.evidence->'fields'->'active_upcoming_listing'->>'value' is distinct from 'specific_upcoming_performance' or o.evidence->'fields'->'active_upcoming_listing'->>'method' is distinct from 'official_active_calendar' or length(coalesce(o.evidence->'fields'->'active_upcoming_listing'->>'evidence',''))<8 or nullif(o.evidence->'fields'->'active_upcoming_listing'->>'provenance','') is null or original->>'year' is not null or original->>'day' is distinct from extract(day from o.normalized_date)::int::text or original->>'month' is distinct from extract(month from o.normalized_date)::int::text or coalesce(v.attributes->>'evidence_excerpt','') not like 'active_upcoming_calendar:%' or length(v.attributes->>'evidence_excerpt')<32 or v.checked_at<clock_timestamp()-interval '48 hours' or o.observed_at<clock_timestamp()-interval '48 hours' or o.normalized_date < (o.observed_at at time zone 'America/Santiago')::date or o.normalized_date > (o.observed_at at time zone 'America/Santiago')::date+180 then raise exception 'Cartelera activa o inferencia no comprobada' using errcode='22023'; end if;
 end if;
 insert into public.event_verified_year_evidence(verification_id,method,verifier_user_id) values(v.id,p_method,auth.uid()) on conflict(verification_id) do nothing;
 get diagnostics n = row_count;
 if n=0 and not exists(select 1 from public.event_verified_year_evidence where verification_id=v.id and method=p_method and verifier_user_id=auth.uid()) then raise exception 'Evidencia previa distinta' using errcode='23505'; end if;
 return jsonb_build_object('status',case when n=1 then 'inserted' else 'existing' end);
end $$;
revoke all on function public.radarrisas_record_verified_year_evidence_v1(uuid,text) from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;
grant execute on function public.radarrisas_record_verified_year_evidence_v1(uuid,text) to radarrisas_verifier;

create function public.radarrisas_publish_verified_candidate_v1(p_candidate_id uuid,p_run_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 cfg public.automatic_publishing_config%rowtype; c public.event_candidates%rowtype;
 o public.event_evidence_observations%rowtype; v public.event_source_verifications%rowtype;
 previous public.automatic_publishing_decisions%rowtype; reasons jsonb:='[]'::jsonb;
 event_id uuid; slug text; venue_key text; commune_key text; f jsonb; outcome text:='review';
begin
 if coalesce(auth.jwt()->>'role','') <> 'radarrisas_verifier' or auth.uid() is null or not exists(select 1 from private.radarrisas_verifier_principals where user_id=auth.uid() and enabled) or exists(select 1 from private.radarrisas_automation_principals where user_id=auth.uid() and enabled) then raise exception 'Acceso no autorizado' using errcode='42501'; end if;
 if p_candidate_id is null or p_run_id is null then raise exception 'Identificadores inválidos' using errcode='22023'; end if;
 -- Exactly the lock used by administrative approval and configuration. A
 -- successful disable cannot commit while an older publication holds it.
 perform pg_catalog.pg_advisory_xact_lock(19771024);
 select * into previous from public.automatic_publishing_decisions where candidate_id=p_candidate_id and run_id=p_run_id;
 if found then return jsonb_build_object('status',previous.result,'event_id',previous.event_id,'reasons',previous.reasons,'idempotent',true); end if;
 select * into c from public.event_candidates where id=p_candidate_id for update;
 if not found then raise exception 'Candidato inexistente' using errcode='22023'; end if;
 select * into cfg from public.automatic_publishing_config where singleton for share;
 if not found then reasons:=reasons||'"config_missing"'::jsonb;
 elsif cfg.enabled is not true then reasons:=reasons||'"disabled"'::jsonb;
 elsif cfg.mode='MANUAL' then reasons:=reasons||'"manual_mode"'::jsonb;
 elsif cfg.policy_version<>'a2-v1' or cfg.mode not in ('HYBRID','EXTENDED') or exists(select 1 from jsonb_each(cfg.authorized_sources) x where x.key not in ('Ticketplus','PuntoTicket','Comedy Pass','Club San Miguel','Ticketealo','Palermo Teatro Bar') or jsonb_typeof(x.value)<>'boolean') then reasons:=reasons||'"config_invalid"'::jsonb;
 elsif coalesce(cfg.authorized_sources->c.ticket_provider,'false'::jsonb) <> 'true'::jsonb then reasons:=reasons||'"source_not_authorized"'::jsonb; end if;
 if c.review_status <> 'pending' then reasons:=reasons||'"candidate_not_pending"'::jsonb; end if;
 if upper(coalesce(c.comedian,'')) like 'PRUEBA%' or upper(coalesce(c.show,'')) like '%NO PUBLICAR%' then reasons:=reasons||'"test_record_protected"'::jsonb; end if;
 if c.event_date is null or c.event_time is null or c.event_date+c.event_time <= (clock_timestamp() at time zone 'America/Santiago') then reasons:=reasons||'"performance_not_future"'::jsonb; end if;
 if nullif(btrim(c.comedian),'') is null or nullif(btrim(c.show),'') is null or nullif(btrim(c.venue),'') is null or nullif(btrim(c.comuna),'') is null or coalesce(c.source_url,'') !~* '^https://[^/@[:space:]]+(/|$)' or coalesce(c.ticket_url,'') !~* '^https://[^/@[:space:]]+(/|$)' or (c.price_from is not null and c.price_from<0) then reasons:=reasons||'"required_editorial_fields"'::jsonb; end if;
 if coalesce(c.editorial_notes,'') ~* '(posible (duplicado|coincidencia)|possible_match)' then reasons:=reasons||'"identity_ambiguous"'::jsonb; end if;
 if exists(select 1 from public.event_candidates x where x.id<>c.id and x.review_status in ('pending','approved') and x.event_time=c.event_time and extract(month from x.event_date)=extract(month from c.event_date) and extract(day from x.event_date)=extract(day from c.event_date) and ((public.radarrisas_match_text_v1(x.comedian)<>'' and public.radarrisas_match_text_v1(x.comedian)=public.radarrisas_match_text_v1(c.comedian)) or (public.radarrisas_match_text_v1(x.show)<>'' and public.radarrisas_match_text_v1(x.show)=public.radarrisas_match_text_v1(c.show) and (public.radarrisas_match_text_v1(x.venue)='' or public.radarrisas_match_text_v1(x.venue)=public.radarrisas_match_text_v1(c.venue))) or (x.ticket_url is not null and x.ticket_url=c.ticket_url))) then reasons:=reasons||'"identity_ambiguous"'::jsonb; end if;
 if exists(select 1 from public.events e where e.event_date=c.event_date and e.event_time=c.event_time and public.radarrisas_match_text_v1(e.comedian)=public.radarrisas_match_text_v1(c.comedian) and public.radarrisas_match_text_v1(e.show)=public.radarrisas_match_text_v1(c.show) and public.radarrisas_match_text_v1(e.venue)=public.radarrisas_match_text_v1(c.venue)) or exists(select 1 from public.events_archive e where e.event_date=c.event_date and e.event_time=c.event_time and public.radarrisas_match_text_v1(e.comedian)=public.radarrisas_match_text_v1(c.comedian) and public.radarrisas_match_text_v1(e.show)=public.radarrisas_match_text_v1(c.show) and public.radarrisas_match_text_v1(e.venue)=public.radarrisas_match_text_v1(c.venue)) then reasons:=reasons||'"historical_or_duplicate"'::jsonb; end if;
 if exists(select 1 from public.event_candidates x where x.id<>c.id and x.review_status in ('rejected','duplicate') and c.source_record_id is not null and x.source_namespace=c.source_namespace and x.source_record_id=c.source_record_id and x.source_event_date is not distinct from c.source_event_date and x.source_event_time is not distinct from c.source_event_time) then reasons:=reasons||'"historical_or_duplicate"'::jsonb; end if;
 if exists(select 1 from public.event_candidates x where x.id<>c.id and x.review_status in ('approved','rejected','duplicate') and c.source_record_id is not null and x.source_namespace=c.source_namespace and x.source_record_id=c.source_record_id and (x.source_event_date is distinct from c.source_event_date or x.source_event_time is distinct from c.source_event_time)) then reasons:=reasons||'"source_history_ambiguous"'::jsonb; end if;
 select ev.* into v from public.event_source_verifications ev join public.event_evidence_links l on l.observation_id=ev.observation_id where l.candidate_id=c.id and l.relation='same_source_record' and ev.checked_at<=clock_timestamp() order by ev.checked_at desc,case when ev.result='verified' then 1 else 0 end,ev.created_at desc,ev.id desc limit 1;
 if not found then reasons:=reasons||'"independent_verification_missing"'::jsonb;
 else
  select * into o from public.event_evidence_observations where id=v.observation_id;
  f:=o.evidence->'fields';
  if v.result<>'verified' or v.expires_at<=clock_timestamp() then reasons:=reasons||'"independent_verification_not_current"'::jsonb; end if;
  if v.observation_hash<>o.payload_hash or o.source<>c.ticket_provider or o.source_record_id is null or o.source_record_id is distinct from c.source_record_id or o.normalized_date is distinct from c.event_date or o.normalized_time is distinct from c.event_time or v.conflicts<>'[]'::jsonb or not exists(select 1 from private.radarrisas_verifier_principals where user_id=v.verifier_user_id and enabled) then reasons:=reasons||'"evidence_identity_conflict"'::jsonb; end if;
  if c.source_url is distinct from o.source_url and not exists(select 1 from public.event_verified_ticket_links t where t.verification_id=v.id and t.ticket_url=c.source_url and t.verifier_user_id=v.verifier_user_id) then reasons:=reasons||'"source_link_conflict"'::jsonb; end if;
  if not (case o.source when 'Ticketplus' then o.source_url ~* '^https://(www\.)?ticketplus\.cl(/|$)' when 'PuntoTicket' then o.source_url ~* '^https://(www\.)?puntoticket\.com(/|$)' when 'Comedy Pass' then o.source_url ~* '^https://(www\.)?comedypass\.online(/|$)' when 'Club San Miguel' then o.source_url ~* '^https://(www\.)?elclubsanmiguel\.com(/|$)' when 'Ticketealo' then o.source_url ~* '^https://(www\.)?ticketealo\.cl(/|$)' when 'Palermo Teatro Bar' then o.source_url ~* '^https://(www\.)?palermoteatrobar\.cl(/|$)' else false end) then reasons:=reasons||'"source_untrusted"'::jsonb; end if;
  if f->'title'->>'status' is distinct from 'confirmed' or length(public.radarrisas_match_text_v1(f->'title'->>'value'))<3 then reasons:=reasons||'"title_unconfirmed"'::jsonb; end if;
  if (nullif(public.radarrisas_match_text_v1(c.comedian),'') is null or position(public.radarrisas_match_text_v1(c.comedian) in public.radarrisas_match_text_v1(v.attributes->>'title'))=0) and (nullif(public.radarrisas_match_text_v1(c.show),'') is null or position(public.radarrisas_match_text_v1(c.show) in public.radarrisas_match_text_v1(v.attributes->>'title'))=0) then reasons:=reasons||'"editorial_identity_unconfirmed"'::jsonb; end if;
  if f->'comedy'->>'status' is distinct from 'confirmed' or coalesce(f->'comedy'->>'value','') !~* '(stand.?up|comedia|comedy|humor)' then reasons:=reasons||'"comedy_unconfirmed"'::jsonb; end if;
  if coalesce(v.attributes->>'category','') !~* '(stand.?up|comedia|comedy|humor)' then reasons:=reasons||'"verified_comedy_unconfirmed"'::jsonb; end if;
  if not exists(select 1 from public.event_verified_ticket_links t where t.verification_id=v.id and t.ticket_url=c.ticket_url and t.verifier_user_id=v.verifier_user_id) then reasons:=reasons||'"verified_ticket_link_missing_or_conflicting"'::jsonb; end if;
  if exists(select 1 from jsonb_array_elements_text(o.evidence->'conflicts') x where x ~* '(conflict|contradic|mismatch|discrepan)') then reasons:=reasons||'"source_conflict"'::jsonb; end if;
  venue_key:=public.radarrisas_match_text_v1(c.venue); commune_key:=public.radarrisas_match_text_v1(c.comuna);
  if public.radarrisas_match_text_v1(f->'venue'->>'value') is distinct from venue_key or public.radarrisas_match_text_v1(v.attributes->>'venue') is distinct from venue_key then reasons:=reasons||'"venue_conflict"'::jsonb; end if;
  if public.radarrisas_match_text_v1(v.attributes->>'commune') is distinct from commune_key or coalesce(v.attributes->>'region','')<>'rm' then reasons:=reasons||'"verified_geography_unconfirmed"'::jsonb; end if;
  if not ((venue_key in ('club san miguel','club de san miguel','el club san miguel') and commune_key='san miguel') or (venue_key='palermo teatro bar' and commune_key='providencia') or (f->'venue'->>'status'='confirmed' and public.radarrisas_match_text_v1(f->'venue'->>'value')=venue_key and f->'commune'->>'status'='confirmed' and public.radarrisas_match_text_v1(f->'commune'->>'value')=commune_key and f->'region'->>'value'='rm')) then reasons:=reasons||'"venue_or_geography_unconfirmed"'::jsonb; end if;
  if cfg.mode='HYBRID' and o.date_status<>'confirmed' then reasons:=reasons||'"year_inferred"'::jsonb; end if;
  if cfg.mode='EXTENDED' and o.date_status not in ('confirmed','inferred') then reasons:=reasons||'"year_ambiguous"'::jsonb; end if;
  if cfg.mode='EXTENDED' and o.date_status='inferred' and not exists(select 1 from public.event_verified_year_evidence y where y.verification_id=v.id and y.method in ('explicit_year_from_source','active_calendar_180d') and y.verifier_user_id=v.verifier_user_id) then reasons:=reasons||'"independent_year_support_missing"'::jsonb; end if;
  if cfg.mode='EXTENDED' and o.date_status='inferred' and exists(select 1 from public.event_verified_year_evidence y where y.verification_id=v.id and y.method='active_calendar_180d') and (o.observed_at<clock_timestamp()-interval '48 hours' or v.checked_at<clock_timestamp()-interval '48 hours') then reasons:=reasons||'"active_calendar_stale"'::jsonb; end if;
  if o.date_status='inferred' and exists(select 1 from (select comedian,event_date,event_time,source_url from public.events_archive union all select comedian,event_date,event_time,source_url from public.events where archived_at is not null or verified=false) h where h.event_time=c.event_time and extract(month from h.event_date)=extract(month from c.event_date) and extract(day from h.event_date)=extract(day from c.event_date) and ((public.radarrisas_match_text_v1(h.comedian)<>'' and public.radarrisas_match_text_v1(h.comedian)=public.radarrisas_match_text_v1(c.comedian)) or (h.source_url is not null and lower(rtrim(split_part(h.source_url,'?',1),'/'))=lower(rtrim(split_part(c.source_url,'?',1),'/'))))) then reasons:=reasons||'"inferred_historical_ambiguity"'::jsonb; end if;
 end if;
 if jsonb_array_length(reasons)>0 then
  if reasons ?| array['config_missing','disabled','manual_mode','config_invalid','source_not_authorized','candidate_not_pending','performance_not_future','historical_or_duplicate','test_record_protected'] then outcome:='blocked'; else outcome:='review'; end if;
  insert into public.automatic_publishing_decisions(candidate_id,run_id,source,mode,policy_version,config_revision,result,reasons,evidence,performance_identity) values(c.id,p_run_id,c.ticket_provider,cfg.mode,cfg.policy_version,cfg.revision,outcome,reasons,jsonb_build_object('observation_id',o.id,'verification_id',v.id),o.performance_key);
  return jsonb_build_object('status',outcome,'reasons',reasons,'idempotent',false);
 end if;
 slug:=trim(both '-' from lower(regexp_replace(translate(c.comedian||'-'||c.show||'-'||c.event_date::text,'ÁÉÍÓÚÜÑáéíóúüñ','AEIOUUNaeiouun'),'[^a-zA-Z0-9]+','-','g')))||'-'||left(replace(c.id::text,'-',''),8);
 insert into public.events(slug,comedian,show,event_date,event_time,venue,venue_address,comuna,price_from,ticket_provider,ticket_url,source_url,source_checked_at,featured,sold_out,verified,availability_status)
 values(slug,btrim(c.comedian),btrim(c.show),c.event_date,c.event_time,btrim(c.venue),c.venue_address,btrim(c.comuna),c.price_from,c.ticket_provider,c.ticket_url,c.source_url,c.source_checked_at,false,false,true,'unknown') returning id into event_id;
 update public.event_candidates set review_status='approved',published_event_id=event_id,updated_at=clock_timestamp() where id=c.id;
 insert into public.automatic_publishing_decisions(candidate_id,run_id,source,mode,policy_version,config_revision,result,reasons,evidence,performance_identity,event_id) values(c.id,p_run_id,c.ticket_provider,cfg.mode,cfg.policy_version,cfg.revision,'published','[]'::jsonb,jsonb_build_object('observation_id',o.id,'verification_id',v.id),o.performance_key,event_id);
 return jsonb_build_object('status','published','event_id',event_id,'reasons','[]'::jsonb,'idempotent',false);
end $$;
revoke all on function public.radarrisas_publish_verified_candidate_v1(uuid,uuid) from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;
grant execute on function public.radarrisas_publish_verified_candidate_v1(uuid,uuid) to radarrisas_verifier;


-- ===== 202612010002_shared_informational_evaluator.sql: omitida (parche por sustitución; ver definiciones finales) =====

-- ===== 202612010003_require_confirmed_original_date.sql: omitida (parche por sustitución; ver definiciones finales) =====

-- ===== 202612010004_support_verified_explicit_year.sql: omitida (parche por sustitución; ver definiciones finales) =====

-- ===== 202612010005_emergency_publish_lockdown.sql: omitida (recuperación de C.2, efecto neto nulo) =====

-- ===== 202612010006_restore_validated_publish_engine.sql: omitida (recuperación de C.2, efecto neto nulo) =====

-- ===== 202612010007_admin_control_center.sql =====
-- C.1: additive administrative adapters; no configuration is changed here.
create function public.radarrisas_admin_update_config_v1(p_expected_revision bigint,p_mode text,p_enabled boolean,p_policy_version text,p_sources jsonb)
returns bigint language plpgsql security definer set search_path='' as $$
declare current_revision bigint;
begin
 if auth.uid() is null or not exists(select 1 from public.admin_users where user_id=auth.uid()) then raise exception 'Acceso administrativo no autorizado' using errcode='42501'; end if;
 if p_expected_revision is null or p_expected_revision<1 then raise exception 'Revisión inválida' using errcode='22023'; end if;
 if p_policy_version is distinct from 'a2-v1' then raise exception 'Política no implementada' using errcode='22023'; end if;
 perform pg_catalog.pg_advisory_xact_lock(19771024);
 select revision into current_revision from public.automatic_publishing_config where singleton for update;
 if current_revision is distinct from p_expected_revision then raise exception 'La configuración cambió; vuelve a cargarla' using errcode='40001'; end if;
 return public.radarrisas_set_automatic_publishing_config_v1(p_mode,p_enabled,p_policy_version,p_sources);
end $$;

create function public.radarrisas_admin_emergency_stop_v1()
returns bigint language plpgsql security definer set search_path='' as $$
declare cfg public.automatic_publishing_config%rowtype;
begin
 if auth.uid() is null or not exists(select 1 from public.admin_users where user_id=auth.uid()) then raise exception 'Acceso administrativo no autorizado' using errcode='42501'; end if;
 perform pg_catalog.pg_advisory_xact_lock(19771024);
 select * into cfg from public.automatic_publishing_config where singleton for update;
 if not found then raise exception 'Configuración ausente' using errcode='55000'; end if;
 return public.radarrisas_set_automatic_publishing_config_v1('MANUAL',false,cfg.policy_version,'{}'::jsonb);
end $$;

create function public.radarrisas_admin_diagnose_v1(p_candidate_id uuid,p_mode text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare ctx jsonb; evaluation jsonb; verification record; observed_at timestamptz:=statement_timestamp();
begin
 if auth.uid() is null or not exists(select 1 from public.admin_users where user_id=auth.uid()) then raise exception 'Acceso administrativo no autorizado' using errcode='42501'; end if;
 if p_candidate_id is null or p_mode is null or p_mode not in ('MANUAL','HYBRID','EXTENDED') then raise exception 'Argumentos inválidos' using errcode='22023'; end if;
 ctx:=private.radarrisas_evaluation_context_v1(p_candidate_id,observed_at);
 evaluation:=private.radarrisas_informational_v1(ctx,p_mode,observed_at);
 select v.result,v.checked_at,v.expires_at into verification from public.event_source_verifications v
 join public.event_evidence_links l on l.observation_id=v.observation_id
 where l.candidate_id=p_candidate_id and l.relation='same_source_record' and v.checked_at<=observed_at
 order by v.checked_at desc,case when v.result='verified' then 1 else 0 end,v.created_at desc,v.id desc limit 1;
 return jsonb_build_object('evaluated_at',observed_at,'mode',p_mode,'evaluation',evaluation,'context',ctx,
   'verification',case when verification.checked_at is null then null else jsonb_build_object('result',verification.result,'checked_at',verification.checked_at,'expires_at',verification.expires_at) end);
end $$;

revoke all on function public.radarrisas_admin_update_config_v1(bigint,text,boolean,text,jsonb),public.radarrisas_admin_emergency_stop_v1(),public.radarrisas_admin_diagnose_v1(uuid,text) from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;
grant execute on function public.radarrisas_admin_update_config_v1(bigint,text,boolean,text,jsonb),public.radarrisas_admin_emergency_stop_v1(),public.radarrisas_admin_diagnose_v1(uuid,text) to authenticated;


-- ===== 202612010008_admin_revision_conflict.sql =====
-- Incremental fix for an administrative revision conflict.
-- Preserve the same administrative authorization, lock and revision check;
-- a revision conflict is a business conflict, not a serialization failure.
create or replace function public.radarrisas_admin_update_config_v1(p_expected_revision bigint,p_mode text,p_enabled boolean,p_policy_version text,p_sources jsonb)
returns bigint language plpgsql security definer set search_path='' as $$
declare current_revision bigint;
begin
 if auth.uid() is null or not exists(select 1 from public.admin_users where user_id=auth.uid()) then raise exception 'Acceso administrativo no autorizado' using errcode='42501'; end if;
 if p_expected_revision is null or p_expected_revision<1 then raise exception 'Revisión inválida' using errcode='22023'; end if;
 if p_policy_version is distinct from 'a2-v1' then raise exception 'Política no implementada' using errcode='22023'; end if;
 perform pg_catalog.pg_advisory_xact_lock(19771024);
 select revision into current_revision from public.automatic_publishing_config where singleton for update;
 if current_revision is distinct from p_expected_revision then raise sqlstate 'PT409' using message='La configuración cambió; vuelve a cargarla'; end if;
 return public.radarrisas_set_automatic_publishing_config_v1(p_mode,p_enabled,p_policy_version,p_sources);
end $$;
revoke all on function public.radarrisas_admin_update_config_v1(bigint,text,boolean,text,jsonb) from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;
grant execute on function public.radarrisas_admin_update_config_v1(bigint,text,boolean,text,jsonb) to authenticated;


-- ===== 202612010009_resolve_source_observation.sql =====
-- Local validation only. Staging and production require separate authorization.
create function public.radarrisas_resolve_source_observation_v1(p_run_id uuid, p_observation_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o public.event_evidence_observations%rowtype; candidate uuid; matches integer; result jsonb;
begin
  if coalesce(auth.jwt()->>'role','') <> 'radarrisas_automation' or auth.uid() is null
     or not exists(select 1 from private.radarrisas_automation_principals p where p.user_id=auth.uid() and p.enabled)
     or exists(select 1 from private.radarrisas_verifier_principals p where p.user_id=auth.uid() and p.enabled) then
    raise exception 'Acceso no autorizado' using errcode='42501';
  end if;
  if p_run_id is null or p_observation_id is null then raise exception 'Identificadores inválidos' using errcode='22023'; end if;
  -- Coordinate with publication before locking candidates: a concurrent insert
  -- must not turn a uniquely matched observation into an ambiguous link.
  perform pg_catalog.pg_advisory_xact_lock(19771024);
  lock table public.event_candidates in share mode;
  select * into o from public.event_evidence_observations where id=p_observation_id and run_id=p_run_id;
  if not found then return jsonb_build_object('status','not_found'); end if;
  if o.source_record_id is null or o.normalized_date is null or o.normalized_time is null or o.performance_key is null
     or o.date_status in ('unknown','ambiguous','contradictory') then
    return jsonb_build_object('status','review_required');
  end if;
  select count(*), (array_agg(c.id order by c.id))[1] into matches,candidate
  from public.event_candidates c where c.review_status='pending' and c.ticket_provider=o.source
    and c.source_record_id=o.source_record_id and c.source_event_date=o.normalized_date and c.source_event_time=o.normalized_time;
  if matches=0 then return jsonb_build_object('status','unmatched'); end if;
  if matches<>1 then return jsonb_build_object('status','ambiguous'); end if;
  -- The existing RPC rechecks persisted identity and preserves existing links.
  result := public.radarrisas_link_source_observation_v1(o.id,candidate);
  return jsonb_build_object('status',result->>'status','candidate_id',candidate,'observation_id',o.id);
end $$;
revoke all on function public.radarrisas_resolve_source_observation_v1(uuid,uuid) from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;
grant execute on function public.radarrisas_resolve_source_observation_v1(uuid,uuid) to radarrisas_automation;


-- ===== 202612010010_publish_bound_verification.sql =====
-- Local validation only; no staging or production application is authorized.
create function public.radarrisas_publish_bound_verification_v1(p_candidate_id uuid,p_observation_id uuid,p_verification_id uuid,p_run_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.event_candidates%rowtype; o public.event_evidence_observations%rowtype; v public.event_source_verifications%rowtype; latest uuid;
begin
 if coalesce(auth.jwt()->>'role','') <> 'radarrisas_verifier' or auth.uid() is null
   or not exists(select 1 from private.radarrisas_verifier_principals where user_id=auth.uid() and enabled)
   or exists(select 1 from private.radarrisas_automation_principals where user_id=auth.uid() and enabled)
 then raise exception 'Acceso no autorizado' using errcode='42501'; end if;
 if p_candidate_id is null or p_observation_id is null or p_verification_id is null or p_run_id is null then raise exception 'Identificadores inválidos' using errcode='22023'; end if;
 -- Serialize with the existing publication/approval/configuration transaction.
 perform pg_catalog.pg_advisory_xact_lock(19771024);
 -- Existing append RPCs do not acquire that lock. Prevent a newer verification
 -- or a link change from racing the engine's selection during this transaction.
 lock table public.event_evidence_links, public.event_source_verifications,
   private.radarrisas_verifier_principals, private.radarrisas_automation_principals in share mode;
 select * into c from public.event_candidates where id=p_candidate_id for update;
 select * into o from public.event_evidence_observations where id=p_observation_id;
 select * into v from public.event_source_verifications where id=p_verification_id;
 if c.id is null or o.id is null or v.id is null
   or not exists(select 1 from public.event_evidence_links l where l.observation_id=o.id and l.candidate_id=c.id and l.relation='same_source_record')
   or o.source is distinct from c.ticket_provider or o.source_record_id is null or o.source_record_id is distinct from c.source_record_id
   or o.normalized_date is distinct from c.source_event_date or o.normalized_time is distinct from c.source_event_time
   or v.observation_id is distinct from o.id or v.observation_hash is distinct from o.payload_hash
   or v.result is distinct from 'verified' or v.expires_at<=clock_timestamp() or v.checked_at>clock_timestamp()
   or v.conflicts is distinct from '[]'::jsonb
   or not exists(select 1 from private.radarrisas_verifier_principals p where p.user_id=v.verifier_user_id and p.enabled)
 then raise exception 'Vinculación o verificación no válida' using errcode='22023'; end if;
 select ev.id into latest from public.event_source_verifications ev
 join public.event_evidence_links l on l.observation_id=ev.observation_id
 where l.candidate_id=c.id and l.relation='same_source_record' and ev.checked_at<=clock_timestamp()
 order by ev.checked_at desc,case when ev.result='verified' then 1 else 0 end,ev.created_at desc,ev.id desc limit 1;
 if latest is distinct from v.id then raise exception 'La verificación ya no es la vigente para el motor' using errcode='22023'; end if;
 -- Final policy, contradictions, history and audit stay in the existing engine.
 return public.radarrisas_publish_verified_candidate_v1(c.id,p_run_id);
end $$;
revoke all on function public.radarrisas_publish_bound_verification_v1(uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;
grant execute on function public.radarrisas_publish_bound_verification_v1(uuid,uuid,uuid,uuid) to radarrisas_verifier;


-- ===== 202612010011_reconcile_publication.sql =====
-- Local only. A missing committed decision is unknown, never permission to retry.
create function public.radarrisas_reconcile_publication_v1(p_candidate_id uuid,p_observation_id uuid,p_verification_id uuid,p_run_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare d public.automatic_publishing_decisions%rowtype;
begin
 if coalesce(auth.jwt()->>'role','') <> 'radarrisas_verifier' or auth.uid() is null
   or not exists(select 1 from private.radarrisas_verifier_principals where user_id=auth.uid() and enabled)
   or exists(select 1 from private.radarrisas_automation_principals where user_id=auth.uid() and enabled)
 then raise exception 'Acceso no autorizado' using errcode='42501'; end if;
 if p_candidate_id is null or p_observation_id is null or p_verification_id is null or p_run_id is null then raise exception 'Identificadores inválidos' using errcode='22023'; end if;
 select * into d from public.automatic_publishing_decisions where candidate_id=p_candidate_id and run_id=p_run_id;
 if not found then return jsonb_build_object('status','unknown'); end if;
 if d.evidence->>'observation_id' is distinct from p_observation_id::text or d.evidence->>'verification_id' is distinct from p_verification_id::text then
   return jsonb_build_object('status','binding_conflict');
 end if;
 return jsonb_build_object('status','confirmed','result',d.result,'decision_id',d.id,'event_id',d.event_id,'reasons',d.reasons);
end $$;
revoke all on function public.radarrisas_reconcile_publication_v1(uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;
grant execute on function public.radarrisas_reconcile_publication_v1(uuid,uuid,uuid,uuid) to radarrisas_verifier;


-- ===== 202612010012_reconcile_verification.sql =====
-- Read-only lookup for the exact operation. Missing rows remain unknown.
create function public.radarrisas_reconcile_verification_v1(p_observation_id uuid,p_run_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v public.event_source_verifications%rowtype; o public.event_evidence_observations%rowtype; uid uuid:=auth.uid();
begin
 if coalesce(auth.jwt()->>'role','') <> 'radarrisas_verifier' or uid is null
   or not exists(select 1 from private.radarrisas_verifier_principals where user_id=uid and enabled)
   or exists(select 1 from private.radarrisas_automation_principals where user_id=uid and enabled)
 then raise exception 'Acceso no autorizado' using errcode='42501'; end if;
 if p_observation_id is null or p_run_id is null then raise exception 'Identificadores inválidos' using errcode='22023'; end if;
 select * into v from public.event_source_verifications where observation_id=p_observation_id and run_id=p_run_id;
 if not found then return jsonb_build_object('status','unknown'); end if;
 select * into o from public.event_evidence_observations where id=p_observation_id;
 if v.verifier_user_id is distinct from uid or o.id is null or v.observation_hash is distinct from o.payload_hash then
   return jsonb_build_object('status','binding_conflict');
 end if;
 return jsonb_build_object('status','confirmed','verification_id',v.id,'result',v.result,'expires_at',v.expires_at);
end $$;
revoke all on function public.radarrisas_reconcile_verification_v1(uuid,uuid) from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;
grant execute on function public.radarrisas_reconcile_verification_v1(uuid,uuid) to radarrisas_verifier;


-- ===== 202612010013_hold_inferred_publication.sql: omitida (parche por sustitución; ver definiciones finales) =====

-- ===== 202612010014_verifier_claims_and_recovery.sql =====
-- 202612010014: persistent verifier claims and read-only binding recovery.
-- Staging only until a documented production decision (see STATUS.md).
-- A claim is recorded before any verification or publication request. A pair
-- that is already claimed is only reconciled through the read-only recovery
-- functions and never resent, independently of the CI attempt or runner.
-- Nothing here authorizes publication; the engine, allowlist and historical
-- protections (including 013) remain the deciding controls.
create table private.radarrisas_verifier_claims (
 pipeline_run_id uuid not null,
 observation_id uuid not null references public.event_evidence_observations(id) on delete restrict,
 candidate_id uuid not null references public.event_candidates(id) on delete restrict,
 claimed_by uuid not null,
 claimed_at timestamptz not null default now(),
 primary key (pipeline_run_id, observation_id)
);
alter table private.radarrisas_verifier_claims enable row level security;
revoke all on private.radarrisas_verifier_claims from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;

create function public.radarrisas_claim_verification_v1(p_pipeline_run_id uuid,p_candidate_id uuid,p_observation_id uuid)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare o public.event_evidence_observations%rowtype; c private.radarrisas_verifier_claims%rowtype; uid uuid:=auth.uid(); inserted int;
begin
 if coalesce(auth.jwt()->>'role','') <> 'radarrisas_verifier' or uid is null
   or not exists(select 1 from private.radarrisas_verifier_principals where user_id=uid and enabled)
   or exists(select 1 from private.radarrisas_automation_principals where user_id=uid and enabled)
 then raise exception 'Acceso no autorizado' using errcode='42501'; end if;
 if p_pipeline_run_id is null or p_candidate_id is null or p_observation_id is null then raise exception 'Identificadores inválidos' using errcode='22023'; end if;
 select * into o from public.event_evidence_observations where id=p_observation_id and run_id=p_pipeline_run_id;
 if o.id is null or not exists(select 1 from public.event_evidence_links l where l.observation_id=o.id and l.candidate_id=p_candidate_id and l.relation='same_source_record') then
   return jsonb_build_object('status','binding_conflict');
 end if;
 insert into private.radarrisas_verifier_claims(pipeline_run_id,observation_id,candidate_id,claimed_by)
 values(p_pipeline_run_id,o.id,p_candidate_id,uid) on conflict do nothing;
 get diagnostics inserted = row_count;
 if inserted = 0 then
   select * into c from private.radarrisas_verifier_claims where pipeline_run_id=p_pipeline_run_id and observation_id=o.id;
   if c.candidate_id is distinct from p_candidate_id then return jsonb_build_object('status','binding_conflict'); end if;
   return jsonb_build_object('status','already_claimed');
 end if;
 -- Any earlier verification of this observation or decision for this run's
 -- candidate means a request may already have been sent: never send again.
 if exists(select 1 from public.event_source_verifications v where v.observation_id=o.id)
   or exists(select 1 from public.automatic_publishing_decisions d where d.candidate_id=p_candidate_id and d.run_id=p_pipeline_run_id) then
   return jsonb_build_object('status','already_claimed');
 end if;
 return jsonb_build_object('status','claimed');
end $$;
revoke all on function public.radarrisas_claim_verification_v1(uuid,uuid,uuid) from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;
grant execute on function public.radarrisas_claim_verification_v1(uuid,uuid,uuid) to radarrisas_verifier;

create function public.radarrisas_recover_publication_binding_v1(p_pipeline_run_id uuid,p_candidate_id uuid,p_observation_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare d public.automatic_publishing_decisions%rowtype; o public.event_evidence_observations%rowtype; v public.event_source_verifications%rowtype; uid uuid:=auth.uid();
begin
 if coalesce(auth.jwt()->>'role','') <> 'radarrisas_verifier' or uid is null
   or not exists(select 1 from private.radarrisas_verifier_principals where user_id=uid and enabled)
   or exists(select 1 from private.radarrisas_automation_principals where user_id=uid and enabled)
 then raise exception 'Acceso no autorizado' using errcode='42501'; end if;
 if p_pipeline_run_id is null or p_candidate_id is null or p_observation_id is null then raise exception 'Identificadores inválidos' using errcode='22023'; end if;
 select * into o from public.event_evidence_observations where id=p_observation_id and run_id=p_pipeline_run_id;
 if o.id is null or not exists(select 1 from public.event_evidence_links l where l.observation_id=o.id and l.candidate_id=p_candidate_id and l.relation='same_source_record') then return jsonb_build_object('status','binding_conflict'); end if;
 select * into d from public.automatic_publishing_decisions where candidate_id=p_candidate_id and run_id=p_pipeline_run_id;
 if not found then return jsonb_build_object('status','unknown'); end if;
 if d.evidence->>'observation_id' is distinct from o.id::text then return jsonb_build_object('status','binding_conflict'); end if;
 select * into v from public.event_source_verifications where id::text=d.evidence->>'verification_id';
 if v.id is null or v.observation_id is distinct from o.id or v.observation_hash is distinct from o.payload_hash or v.verifier_user_id is distinct from uid then return jsonb_build_object('status','binding_conflict'); end if;
 return jsonb_build_object('status','confirmed','result',d.result,'decision_id',d.id,'event_id',d.event_id,'verification_id',v.id);
end $$;
revoke all on function public.radarrisas_recover_publication_binding_v1(uuid,uuid,uuid) from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;
grant execute on function public.radarrisas_recover_publication_binding_v1(uuid,uuid,uuid) to radarrisas_verifier;

create function public.radarrisas_recover_verification_binding_v1(p_pipeline_run_id uuid,p_candidate_id uuid,p_observation_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare o public.event_evidence_observations%rowtype; v public.event_source_verifications%rowtype; n bigint; uid uuid:=auth.uid();
begin
 if coalesce(auth.jwt()->>'role','') <> 'radarrisas_verifier' or uid is null
   or not exists(select 1 from private.radarrisas_verifier_principals where user_id=uid and enabled)
   or exists(select 1 from private.radarrisas_automation_principals where user_id=uid and enabled)
 then raise exception 'Acceso no autorizado' using errcode='42501'; end if;
 if p_pipeline_run_id is null or p_candidate_id is null or p_observation_id is null then raise exception 'Identificadores inválidos' using errcode='22023'; end if;
 select * into o from public.event_evidence_observations where id=p_observation_id and run_id=p_pipeline_run_id;
 if o.id is null or not exists(select 1 from public.event_evidence_links l where l.observation_id=o.id and l.candidate_id=p_candidate_id and l.relation='same_source_record') then
   return jsonb_build_object('status','binding_conflict');
 end if;
 select count(*) into n from public.event_source_verifications where observation_id=o.id;
 if n=0 then return jsonb_build_object('status','unknown'); end if;
 if n<>1 then return jsonb_build_object('status','ambiguous'); end if;
 select * into v from public.event_source_verifications where observation_id=o.id;
 if v.verifier_user_id is distinct from uid or v.observation_hash is distinct from o.payload_hash then
   return jsonb_build_object('status','binding_conflict');
 end if;
 return jsonb_build_object('status','confirmed','verification_id',v.id,'result',v.result,'expires_at',v.expires_at);
end $$;
revoke all on function public.radarrisas_recover_verification_binding_v1(uuid,uuid,uuid) from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;
grant execute on function public.radarrisas_recover_verification_binding_v1(uuid,uuid,uuid) to radarrisas_verifier;


-- ===== 202612070001_candidate_enrichment_suggestions.sql =====
-- Enriquecimiento de candidatas pendientes por sugerencias (etapa D).
-- Validación solo local en PostgreSQL aislado. Staging y producción requieren
-- autorización separada; no forma parte de supabase/production-migrations.json.
--
-- Principios:
-- - La automatización nunca modifica event_candidates: solo registra
--   sugerencias inmutables con procedencia.
-- - Solo candidatas pendientes y sin evento publicado; solo campos vacíos en el
--   momento de la sugerencia; solo evidencia confirmada (lo inferido no entra).
-- - Un administrador acepta o descarta. Aceptar exige que el campo siga igual
--   que cuando se registró la sugerencia; si el editor lo cambió, la sugerencia
--   queda superada y la corrección editorial se conserva.
-- - Idempotente: la misma candidata, campo y valor se registran una sola vez,
--   también si ya se descartaron. Aceptar no cambia review_status ni publica.

create table public.event_candidate_suggestions (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references public.event_candidates(id) on delete cascade,
  field text not null check (field in ('comedian', 'show', 'venue', 'venue_address', 'comuna', 'ticket_url')),
  suggested_value text not null check (length(btrim(suggested_value)) between 1 and 300 and suggested_value = btrim(suggested_value)),
  value_key text not null,
  baseline_value text,
  evidence_status text not null check (evidence_status = 'confirmed'),
  provenance text not null check (length(btrim(provenance)) between 1 and 200),
  identity_strength text not null check (identity_strength in ('source_record', 'discovery_key')),
  run_id text check (run_id is null or length(run_id) <= 100),
  source_url text check (source_url is null or (length(source_url) <= 2000 and source_url ~* '^https://[^[:space:]]+$')),
  status text not null default 'open' check (status in ('open', 'accepted', 'dismissed', 'superseded')),
  created_at timestamptz not null default now(),
  created_by uuid,
  resolved_at timestamptz,
  resolved_by uuid,
  resolution text check (resolution is null or length(resolution) <= 500),
  constraint event_candidate_suggestions_once unique (candidate_id, field, value_key),
  constraint event_candidate_suggestions_resolution check ((status = 'open') = (resolved_at is null))
);
create index event_candidate_suggestions_open on public.event_candidate_suggestions (candidate_id) where status = 'open';

alter table public.event_candidate_suggestions enable row level security;
revoke all on table public.event_candidate_suggestions from public, anon, authenticated, service_role, radarrisas_automation, radarrisas_verifier;
grant select on table public.event_candidate_suggestions to authenticated;
create policy event_candidate_suggestions_admin_read on public.event_candidate_suggestions
  for select to authenticated using (exists (select 1 from public.admin_users a where a.user_id = auth.uid()));

-- Valor de un campo enriquecible; el nombre provisional del espectáculo cuenta como vacío.
create function private.radarrisas_candidate_field_v1(c public.event_candidates, p_field text)
returns text language sql stable set search_path = '' as $$
  select case
    when p_field not in ('comedian', 'show', 'venue', 'venue_address', 'comuna', 'ticket_url') then null
    when nullif(btrim(pg_catalog.to_jsonb(c)->>p_field), '') is null then null
    when p_field = 'show' and btrim(c.show) = 'Stand-up comedy' then null
    else pg_catalog.to_jsonb(c)->>p_field end
$$;
revoke all on function private.radarrisas_candidate_field_v1(public.event_candidates, text) from public, anon, authenticated, service_role, radarrisas_automation, radarrisas_verifier;

create function public.radarrisas_suggest_candidate_enrichment_v1(p_suggestion jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_field text := p_suggestion->>'field';
  v_value text := btrim(coalesce(p_suggestion->>'value', ''));
  v_provenance text := btrim(coalesce(p_suggestion->>'provenance', ''));
  v_namespace text := nullif(btrim(p_suggestion->>'source_namespace'), '');
  v_source_id text := nullif(btrim(p_suggestion->>'source_id'), '');
  v_discovery_key text := nullif(btrim(p_suggestion->>'discovery_key'), '');
  v_date date;
  v_time time;
  v_matches integer;
  v_candidate public.event_candidates%rowtype;
  v_strength text;
  v_current text;
  v_id uuid;
begin
  if coalesce(auth.jwt()->>'role', '') <> 'radarrisas_automation' or auth.uid() is null
     or not exists (select 1 from private.radarrisas_automation_principals p where p.user_id = auth.uid() and p.enabled)
     or exists (select 1 from private.radarrisas_verifier_principals p where p.user_id = auth.uid() and p.enabled) then
    raise exception 'Acceso no autorizado' using errcode = '42501';
  end if;
  if jsonb_typeof(p_suggestion) is distinct from 'object'
     or v_field is null or v_field not in ('comedian', 'show', 'venue', 'venue_address', 'comuna', 'ticket_url')
     or length(v_value) not between 1 and 300 or length(v_provenance) not between 1 and 200
     or (v_field = 'show' and v_value = 'Stand-up comedy')
     or (v_field = 'ticket_url' and v_value !~* '^https://[^[:space:]]+$')
     or (p_suggestion ? 'source_url' and coalesce(p_suggestion->>'source_url', '') !~* '^https://[^[:space:]]+$') then
    raise exception 'Sugerencia inválida' using errcode = '22023';
  end if;
  -- Una inferencia nunca se convierte en sugerencia: solo evidencia confirmada.
  if p_suggestion->>'evidence_status' is distinct from 'confirmed' then
    raise exception 'Solo se admite evidencia confirmada' using errcode = '22023';
  end if;
  begin
    v_date := nullif(p_suggestion->>'event_date', '')::date;
    v_time := nullif(p_suggestion->>'event_time', '')::time;
  exception when others then raise exception 'Fecha u hora inválidas' using errcode = '22023';
  end;

  -- Misma serialización que la ingesta y la edición: bloqueo de la candidata.
  if v_namespace is not null and v_source_id is not null then
    if v_date is null or v_time is null then raise exception 'Identidad de función incompleta' using errcode = '22023'; end if;
    select count(*) into v_matches from public.event_candidates c
      where c.source_namespace = v_namespace and c.source_record_id = v_source_id
        and c.source_event_date = v_date and c.source_event_time = v_time;
    if v_matches = 1 then
      select * into v_candidate from public.event_candidates c
        where c.source_namespace = v_namespace and c.source_record_id = v_source_id
          and c.source_event_date = v_date and c.source_event_time = v_time for update;
    end if;
    v_strength := 'source_record';
  elsif v_discovery_key is not null and v_namespace is null and v_source_id is null then
    select count(*) into v_matches from public.event_candidates c where c.discovery_key = v_discovery_key;
    if v_matches = 1 then
      select * into v_candidate from public.event_candidates c where c.discovery_key = v_discovery_key for update;
      -- La clave de descubrimiento incluye fecha y hora; si se envían, deben coincidir.
      if (v_date is not null and v_candidate.event_date is distinct from v_date)
         or (v_time is not null and v_candidate.event_time is distinct from v_time) then
        return jsonb_build_object('status', 'identity_mismatch');
      end if;
    end if;
    v_strength := 'discovery_key';
  else
    raise exception 'Identidad requerida' using errcode = '22023';
  end if;
  if v_matches = 0 then return jsonb_build_object('status', 'candidate_not_found'); end if;
  if v_matches > 1 then return jsonb_build_object('status', 'ambiguous_identity'); end if;

  if v_candidate.review_status <> 'pending' or v_candidate.published_event_id is not null then
    return jsonb_build_object('status', 'candidate_not_pending', 'candidate_id', v_candidate.id);
  end if;
  v_current := private.radarrisas_candidate_field_v1(v_candidate, v_field);
  if v_current is not null then
    -- Nunca se propone sobre un valor existente (editorial o de la ingesta).
    return jsonb_build_object('status', 'field_not_empty', 'candidate_id', v_candidate.id);
  end if;

  insert into public.event_candidate_suggestions (candidate_id, field, suggested_value, value_key, baseline_value, evidence_status,
    provenance, identity_strength, run_id, source_url, created_by)
  values (v_candidate.id, v_field, v_value, pg_catalog.lower(v_value), pg_catalog.to_jsonb(v_candidate)->>v_field, 'confirmed',
    v_provenance, v_strength, left(nullif(btrim(p_suggestion->>'run_id'), ''), 100), nullif(p_suggestion->>'source_url', ''), auth.uid())
  on conflict on constraint event_candidate_suggestions_once do nothing
  returning id into v_id;
  if v_id is null then
    select s.id into v_id from public.event_candidate_suggestions s
      where s.candidate_id = v_candidate.id and s.field = v_field and s.value_key = pg_catalog.lower(v_value);
    return jsonb_build_object('status', 'existing_suggestion', 'id', v_id, 'candidate_id', v_candidate.id);
  end if;
  return jsonb_build_object('status', 'recorded', 'id', v_id, 'candidate_id', v_candidate.id, 'identity_strength', v_strength);
end $$;

create function public.radarrisas_admin_resolve_candidate_suggestion_v1(p_suggestion_id uuid, p_decision text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s public.event_candidate_suggestions%rowtype;
  c public.event_candidates%rowtype;
begin
  if auth.uid() is null or not exists (select 1 from public.admin_users a where a.user_id = auth.uid()) then
    raise exception 'Acceso administrativo no autorizado' using errcode = '42501';
  end if;
  if p_suggestion_id is null or p_decision is null or p_decision not in ('accept', 'dismiss') or length(coalesce(p_note, '')) > 500 then
    raise exception 'Decisión inválida' using errcode = '22023';
  end if;
  select * into s from public.event_candidate_suggestions where id = p_suggestion_id;
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  -- Orden de bloqueo: candidata y luego sugerencia.
  select * into c from public.event_candidates where id = s.candidate_id for update;
  select * into s from public.event_candidate_suggestions where id = p_suggestion_id for update;
  if s.status <> 'open' then return jsonb_build_object('status', 'already_resolved', 'resolution', s.status); end if;

  if p_decision = 'dismiss' then
    update public.event_candidate_suggestions set status = 'dismissed', resolved_at = now(), resolved_by = auth.uid(), resolution = p_note where id = s.id;
    return jsonb_build_object('status', 'dismissed');
  end if;
  if c.review_status <> 'pending' or c.published_event_id is not null then
    update public.event_candidate_suggestions set status = 'superseded', resolved_at = now(), resolved_by = auth.uid(), resolution = 'candidate_not_pending' where id = s.id;
    return jsonb_build_object('status', 'candidate_not_pending');
  end if;
  if (pg_catalog.to_jsonb(c)->>s.field) is distinct from s.baseline_value then
    -- El editor cambió el campo después de la sugerencia: se conserva su valor.
    update public.event_candidate_suggestions set status = 'superseded', resolved_at = now(), resolved_by = auth.uid(), resolution = 'editorial_change' where id = s.id;
    return jsonb_build_object('status', 'superseded_by_editorial_change');
  end if;
  execute pg_catalog.format('update public.event_candidates set %I = $1 where id = $2 and review_status = ''pending''', s.field) using s.suggested_value, c.id;
  update public.event_candidate_suggestions set status = 'accepted', resolved_at = now(), resolved_by = auth.uid(), resolution = p_note where id = s.id;
  update public.event_candidate_suggestions set status = 'superseded', resolved_at = now(), resolved_by = auth.uid(), resolution = 'other_value_accepted'
    where candidate_id = c.id and field = s.field and status = 'open';
  return jsonb_build_object('status', 'accepted', 'candidate_id', c.id, 'field', s.field);
end $$;

revoke all on function public.radarrisas_suggest_candidate_enrichment_v1(jsonb) from public, anon, authenticated, service_role, radarrisas_automation, radarrisas_verifier;
revoke all on function public.radarrisas_admin_resolve_candidate_suggestion_v1(uuid, text, text) from public, anon, authenticated, service_role, radarrisas_automation, radarrisas_verifier;
grant execute on function public.radarrisas_suggest_candidate_enrichment_v1(jsonb) to radarrisas_automation;
grant execute on function public.radarrisas_admin_resolve_candidate_suggestion_v1(uuid, text, text) to authenticated;


-- ===== 202612070002_source_identity_transition.sql =====
-- D5 (etapa D): transición hacia identificadores estables de origen
-- (ID del producto principal de Comedy Pass, productID de Ticketplus).
-- Validación solo local en PostgreSQL aislado. No aplicar en staging ni en
-- producción sin autorización separada; no forma parte de
-- supabase/production-migrations.json.
--
-- Problema: las candidatas existentes de esas fuentes se identifican por la
-- clave heredada «url|<url>|<fecha>|<hora>» (discovery_key). Si la ingesta
-- pasara a enviar el ID estable, radarrisas_ingest_source_candidate_v1 no las
-- encontraría (buscan por source_namespace/source_record_id) y el disparador
-- de URL heredada no lo impide cuando hay identidad de origen: se crearían
-- duplicados pendientes.
--
-- Diseño:
-- - Las candidatas no se modifican: ni su discovery_key, ni su estado, ni sus
--   campos editoriales. La identidad nueva se registra en una tabla de
--   vínculos de solo inserción (candidata ↔ fuente, ID, fecha y hora
--   originales), con la clave heredada que la justificó.
-- - Una función por fecha y hora: varias funciones del mismo producto son
--   vínculos distintos; nunca se fusionan.
-- - radarrisas_ingest_source_candidate_v2 serializa con el mismo cerrojo que
--   la v1, resuelve primero la identidad (columnas de la candidata o
--   vínculo), después intenta vincular la candidata heredada y solo si no
--   existe delega en la v1 (inserción con revisión histórica).
-- - Vincular exige una única candidata heredada coincidente por clave exacta
--   y por URL, fecha y hora; cualquier ambigüedad o identidad distinta queda
--   en revisión sin escribir. Rechazadas, aprobadas o archivadas se
--   reconocen sin reactivarse.
-- - Recuperación: un administrador puede revocar un vínculo (queda
--   registrado); un vínculo revocado bloquea la vinculación automática y la
--   inserción para esa función hasta revisión manual.

create table public.event_candidate_identity_links (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references public.event_candidates(id) on delete restrict,
  source_namespace text not null check (source_namespace ~ '^[a-z0-9][a-z0-9 -]*$' and length(source_namespace) <= 100),
  source_record_id text not null check (length(btrim(source_record_id)) between 1 and 512 and source_record_id = btrim(source_record_id)),
  source_event_date date,
  source_event_time time,
  legacy_key text not null check (length(legacy_key) between 1 and 2048),
  matched_by text not null check (matched_by in ('legacy_key_and_url')),
  run_id text check (run_id is null or length(run_id) <= 100),
  created_at timestamptz not null default now(),
  created_by uuid,
  revoked_at timestamptz,
  revoked_by uuid,
  revocation_reason text check (revocation_reason is null or length(btrim(revocation_reason)) between 1 and 500),
  constraint event_candidate_identity_links_revocation check ((revoked_at is null) = (revoked_by is null) and (revoked_at is null) = (revocation_reason is null))
);
-- Una identidad (fuente, ID, función) apunta a una sola candidata, también si
-- se revocó: la revocación bloquea en lugar de liberar la identidad.
create unique index event_candidate_identity_links_identity
  on public.event_candidate_identity_links (source_namespace, source_record_id, source_event_date, source_event_time) nulls not distinct;
-- Una candidata recibe como mucho una identidad estable por fuente.
create unique index event_candidate_identity_links_candidate
  on public.event_candidate_identity_links (candidate_id, source_namespace);

alter table public.event_candidate_identity_links enable row level security;
revoke all on table public.event_candidate_identity_links from public, anon, authenticated, service_role, radarrisas_automation, radarrisas_verifier;
grant select on table public.event_candidate_identity_links to authenticated;
create policy event_candidate_identity_links_admin_read on public.event_candidate_identity_links
  for select to authenticated using (exists (select 1 from public.admin_users a where a.user_id = auth.uid()));

-- Solo inserción y revocación; nunca se borran ni se reescriben.
create function private.radarrisas_identity_links_immutable_v1()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'Los vínculos de identidad no se eliminan' using errcode = '42501'; end if;
  if old.revoked_at is not null
    or (new.id, new.candidate_id, new.source_namespace, new.source_record_id, new.source_event_date, new.source_event_time, new.legacy_key, new.matched_by, new.run_id, new.created_at, new.created_by)
       is distinct from
       (old.id, old.candidate_id, old.source_namespace, old.source_record_id, old.source_event_date, old.source_event_time, old.legacy_key, old.matched_by, old.run_id, old.created_at, old.created_by)
  then raise exception 'Vínculo de identidad inmutable' using errcode = '42501'; end if;
  return new;
end $$;
revoke all on function private.radarrisas_identity_links_immutable_v1() from public, anon, authenticated, service_role, radarrisas_automation, radarrisas_verifier;
create trigger event_candidate_identity_links_immutable
  before update or delete on public.event_candidate_identity_links
  for each row execute function private.radarrisas_identity_links_immutable_v1();

-- URL normalizada igual que el disparador de URL heredada (202611270005).
create function private.radarrisas_legacy_url_v1(p_url text)
returns text language sql immutable set search_path = '' as $$
  select nullif(lower(rtrim(split_part(btrim(coalesce(p_url, '')), '?', 1), '/')), '')
$$;
revoke all on function private.radarrisas_legacy_url_v1(text) from public, anon, authenticated, service_role, radarrisas_automation, radarrisas_verifier;

create function public.radarrisas_ingest_source_candidate_v2(p_candidate jsonb, p_incomplete boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_namespace text := nullif(btrim(p_candidate->>'source_namespace'), '');
  v_source_id text := nullif(btrim(p_candidate->>'source_id'), '');
  v_date date := nullif(p_candidate->>'event_date', '')::date;
  v_time time := nullif(p_candidate->>'event_time', '')::time;
  v_legacy_key text := nullif(btrim(p_candidate->>'legacy_key'), '');
  v_url text := private.radarrisas_legacy_url_v1(p_candidate->>'ticket_url');
  v_provider text := nullif(btrim(p_candidate->>'ticket_provider'), '');
  v_run text := left(nullif(btrim(p_candidate->>'run_id'), ''), 100);
  v_key text;
  v_link public.event_candidate_identity_links;
  v_id uuid;
  v_by_key uuid[];
  v_by_url uuid[];
  v_all uuid[];
  v_candidate public.event_candidates;
begin
  if coalesce(auth.jwt()->>'role', '') <> 'radarrisas_automation' then raise exception 'Acceso de automatización no autorizado' using errcode = '42501'; end if;
  if jsonb_typeof(p_candidate) is distinct from 'object' or v_namespace is null or v_source_id is null
    or v_namespace !~ '^[a-z0-9][a-z0-9 -]*$' or length(v_namespace) > 100 or length(v_source_id) > 512
    or coalesce((p_candidate->>'source_id_verified')::boolean, false) is not true
    or (v_legacy_key is not null and length(v_legacy_key) > 2048) then
    raise exception 'Identidad o candidato inválido' using errcode = '22023';
  end if;
  -- Mismo cerrojo que la v1: serializa con cualquier ingesta de esta función.
  v_key := 'source:v1:' || pg_catalog.md5(jsonb_build_array(v_namespace, v_source_id, v_date, v_time)::text);
  perform pg_catalog.pg_advisory_xact_lock(61235, pg_catalog.hashtext(v_key));
  -- Y el de la URL heredada, para no competir con una ingesta por URL.
  if v_url is not null and v_date is not null and v_time is not null then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_url || '|' || v_date::text || '|' || v_time::text, 0));
  end if;

  -- 1. Identidad ya conocida: columnas de la candidata o vínculo.
  select c.id into v_id from public.event_candidates c
  where c.source_namespace = v_namespace and c.source_record_id = v_source_id
    and c.source_event_date is not distinct from v_date and c.source_event_time is not distinct from v_time limit 1;
  if v_id is not null then return jsonb_build_object('status', 'existing_candidate', 'id', v_id, 'identity', 'source_record'); end if;
  select * into v_link from public.event_candidate_identity_links l
  where l.source_namespace = v_namespace and l.source_record_id = v_source_id
    and l.source_event_date is not distinct from v_date and l.source_event_time is not distinct from v_time;
  if found then
    if v_link.revoked_at is not null then return jsonb_build_object('status', 'identity_review_required', 'reason', 'revoked_link'); end if;
    return jsonb_build_object('status', 'existing_candidate', 'id', v_link.candidate_id, 'identity', 'linked');
  end if;

  -- 2. Candidata heredada: clave exacta y URL, fecha y hora, sin identidad de origen.
  if v_legacy_key is not null then
    select coalesce(array_agg(c.id order by c.id), '{}') into v_by_key from public.event_candidates c where c.discovery_key = v_legacy_key;
  else
    v_by_key := '{}';
  end if;
  if v_url is not null and v_date is not null and v_time is not null then
    select coalesce(array_agg(c.id order by c.id), '{}') into v_by_url from public.event_candidates c
    where private.radarrisas_legacy_url_v1(c.ticket_url) = v_url and c.event_date = v_date and c.event_time = v_time;
  else
    v_by_url := '{}';
  end if;
  select coalesce(array_agg(distinct x order by x), '{}') into v_all from unnest(v_by_key || v_by_url) as x;
  if cardinality(v_all) > 1 then return jsonb_build_object('status', 'identity_review_required', 'reason', 'ambiguous_legacy_candidates'); end if;
  if cardinality(v_all) = 1 then
    select * into v_candidate from public.event_candidates c where c.id = v_all[1];
    if v_candidate.source_namespace is not null or v_candidate.source_record_id is not null then
      return jsonb_build_object('status', 'identity_review_required', 'reason', 'different_source_identity');
    end if;
    if v_provider is null or v_candidate.ticket_provider is distinct from v_provider then
      return jsonb_build_object('status', 'identity_review_required', 'reason', 'provider_mismatch');
    end if;
    -- Ambas pruebas deben coincidir: la clave exacta conserva la función
    -- original aunque el editor haya corregido la fecha, pero entonces la URL,
    -- fecha y hora ya no la confirman y queda en revisión.
    if cardinality(v_by_key) <> 1 or cardinality(v_by_url) <> 1 then
      return jsonb_build_object('status', 'identity_review_required', 'reason', 'partial_legacy_match');
    end if;
    if exists (select 1 from public.event_candidate_identity_links l where l.candidate_id = v_candidate.id and l.source_namespace = v_namespace) then
      return jsonb_build_object('status', 'identity_review_required', 'reason', 'candidate_already_linked');
    end if;
    insert into public.event_candidate_identity_links (candidate_id, source_namespace, source_record_id, source_event_date, source_event_time, legacy_key, matched_by, run_id, created_by)
    values (v_candidate.id, v_namespace, v_source_id, v_date, v_time, v_legacy_key, 'legacy_key_and_url', v_run, auth.uid());
    return jsonb_build_object('status', 'existing_candidate', 'id', v_candidate.id, 'identity', 'linked_now', 'review_status', v_candidate.review_status);
  end if;

  -- 3. Sin candidata: ingesta normal con revisión histórica (v1).
  return public.radarrisas_ingest_source_candidate_v1(p_candidate - 'legacy_key' - 'run_id', p_incomplete);
end $$;

create function public.radarrisas_admin_revoke_identity_link_v1(p_link_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_reason text := nullif(btrim(p_reason), '');
begin
  if auth.uid() is null or not exists (select 1 from public.admin_users a where a.user_id = auth.uid()) then
    raise exception 'Acceso administrativo requerido' using errcode = '42501';
  end if;
  if v_reason is null or length(v_reason) > 500 then raise exception 'Motivo obligatorio' using errcode = '22023'; end if;
  update public.event_candidate_identity_links set revoked_at = now(), revoked_by = auth.uid(), revocation_reason = v_reason
  where id = p_link_id and revoked_at is null;
  if not found then
    if exists (select 1 from public.event_candidate_identity_links where id = p_link_id) then return jsonb_build_object('status', 'already_revoked'); end if;
    return jsonb_build_object('status', 'not_found');
  end if;
  return jsonb_build_object('status', 'revoked');
end $$;

revoke all on function public.radarrisas_ingest_source_candidate_v2(jsonb, boolean) from public, anon, authenticated, service_role, radarrisas_automation, radarrisas_verifier;
revoke all on function public.radarrisas_admin_revoke_identity_link_v1(uuid, text) from public, anon, authenticated, service_role, radarrisas_automation, radarrisas_verifier;
grant execute on function public.radarrisas_ingest_source_candidate_v2(jsonb, boolean) to radarrisas_automation;
grant execute on function public.radarrisas_admin_revoke_identity_link_v1(uuid, text) to authenticated;



-- ===== 202612070003_archive_finished_performances.sql =====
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



-- ===== 202612070004_public_archived_event_page.sql =====
-- Etapa E (fase 2): conservación pública de las fichas archivadas.
--
-- La RLS de events sigue igual (anon/authenticated ven solo verified y no
-- archivados) y la cartelera no cambia. Esta RPC devuelve UNA ficha verificada
-- por slug, archivada o no, con columnas públicas limitadas (sin organizador,
-- fuentes, evidencia ni notas), para que la URL de una función finalizada siga
-- respondiendo con «Función finalizada» en lugar de 404.
--
-- Solo staging/local hasta su autorización; no figura en
-- supabase/production-migrations.json.


create function public.radarrisas_public_event_v1(p_slug text)
returns table (
  id uuid,
  slug text,
  comedian text,
  show text,
  event_date date,
  event_time time,
  venue text,
  venue_address text,
  comuna text,
  price_from integer,
  ticket_provider text,
  ticket_url text,
  image_url text,
  featured boolean,
  sold_out boolean,
  availability_status text,
  availability_verified_at timestamptz,
  verified boolean,
  archived_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select e.id, e.slug, e.comedian, e.show, e.event_date, e.event_time, e.venue, e.venue_address, e.comuna,
         e.price_from, e.ticket_provider, e.ticket_url, e.image_url, e.featured, e.sold_out,
         e.availability_status, e.availability_verified_at, e.verified, e.archived_at
  from public.events e
  where p_slug is not null
    and length(p_slug) between 1 and 200
    and e.slug = p_slug
    and e.verified is true
  order by e.id
  limit 1
$$;

revoke all on function public.radarrisas_public_event_v1(text)
  from public, anon, authenticated, service_role, radarrisas_automation;
grant execute on function public.radarrisas_public_event_v1(text)
  to anon, authenticated;



-- ===== Definiciones finales de funciones parcheadas en staging por sustitución =====
CREATE OR REPLACE FUNCTION private.radarrisas_evaluation_context_v1(p_candidate_id uuid, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 c public.event_candidates%rowtype; o public.event_evidence_observations%rowtype;
 v public.event_source_verifications%rowtype; f jsonb; original jsonb;
 venue_key text; commune_key text; identity_state text := 'unknown'; history_state text := 'clear';
begin
 if p_candidate_id is null or p_at is null then raise exception 'Argumentos inválidos' using errcode='22023'; end if;
 select * into c from public.event_candidates where id=p_candidate_id;
 if not found then raise exception 'Candidato inexistente' using errcode='22023'; end if;
 select ev.* into v from public.event_source_verifications ev
 join public.event_evidence_links l on l.observation_id=ev.observation_id
 where l.candidate_id=c.id and l.relation='same_source_record' and ev.checked_at<=p_at
 order by ev.checked_at desc,case when ev.result='verified' then 1 else 0 end,ev.created_at desc,ev.id desc limit 1;
 if v.id is not null then select * into o from public.event_evidence_observations where id=v.observation_id; end if;
 f:=coalesce(o.evidence->'fields','{}'::jsonb);
 if f->'original_date'->>'status'='confirmed' then
  begin original:=(f->'original_date'->>'value')::jsonb; exception when invalid_text_representation then original:=null; end;
 else original:=null; end if;
 venue_key:=public.radarrisas_match_text_v1(c.venue); commune_key:=public.radarrisas_match_text_v1(c.comuna);
 if o.id is not null and o.source=c.ticket_provider and o.source_record_id is not null and o.source_record_id=c.source_record_id and o.normalized_date=c.event_date and o.normalized_time=c.event_time then identity_state:='source_record'; end if;
 if coalesce(c.editorial_notes,'') ~* '(posible (duplicado|coincidencia)|possible_match)' or exists(
  select 1 from public.event_candidates x where x.id<>c.id and x.review_status in ('pending','approved') and x.event_time=c.event_time and extract(month from x.event_date)=extract(month from c.event_date) and extract(day from x.event_date)=extract(day from c.event_date) and
  ((public.radarrisas_match_text_v1(x.comedian)<>'' and public.radarrisas_match_text_v1(x.comedian)=public.radarrisas_match_text_v1(c.comedian)) or
   (public.radarrisas_match_text_v1(x.show)<>'' and public.radarrisas_match_text_v1(x.show)=public.radarrisas_match_text_v1(c.show) and (public.radarrisas_match_text_v1(x.venue)='' or public.radarrisas_match_text_v1(x.venue)=venue_key)) or (x.ticket_url is not null and x.ticket_url=c.ticket_url))
 ) then identity_state:='ambiguous'; end if;
 if exists(select 1 from public.events e where e.event_date=c.event_date and e.event_time=c.event_time and public.radarrisas_match_text_v1(e.comedian)=public.radarrisas_match_text_v1(c.comedian) and public.radarrisas_match_text_v1(e.show)=public.radarrisas_match_text_v1(c.show) and public.radarrisas_match_text_v1(e.venue)=venue_key)
 or exists(select 1 from public.events_archive e where e.event_date=c.event_date and e.event_time=c.event_time and public.radarrisas_match_text_v1(e.comedian)=public.radarrisas_match_text_v1(c.comedian) and public.radarrisas_match_text_v1(e.show)=public.radarrisas_match_text_v1(c.show) and public.radarrisas_match_text_v1(e.venue)=venue_key)
 or exists(select 1 from public.event_candidates x where x.id<>c.id and x.review_status in ('rejected','duplicate') and c.source_record_id is not null and x.source_namespace=c.source_namespace and x.source_record_id=c.source_record_id and x.source_event_date is not distinct from c.source_event_date and x.source_event_time is not distinct from c.source_event_time) then history_state:='historical_confirmed';
 elsif exists(select 1 from public.event_candidates x where x.id<>c.id and x.review_status in ('approved','rejected','duplicate') and c.source_record_id is not null and x.source_namespace=c.source_namespace and x.source_record_id=c.source_record_id and (x.source_event_date is distinct from c.source_event_date or x.source_event_time is distinct from c.source_event_time)) then history_state:='ambiguous'; end if;
 if history_state='clear' and o.date_status='inferred' and exists(select 1 from (select comedian,event_date,event_time,source_url from public.events_archive union all select comedian,event_date,event_time,source_url from public.events where archived_at is not null or verified=false) h where h.event_time=c.event_time and extract(month from h.event_date)=extract(month from c.event_date) and extract(day from h.event_date)=extract(day from c.event_date) and ((public.radarrisas_match_text_v1(h.comedian)<>'' and public.radarrisas_match_text_v1(h.comedian)=public.radarrisas_match_text_v1(c.comedian)) or (h.source_url is not null and lower(rtrim(split_part(h.source_url,'?',1),'/'))=lower(rtrim(split_part(c.source_url,'?',1),'/'))))) then history_state:='ambiguous'; end if;
 return jsonb_build_object(
  'event_date',c.event_date,'event_time',c.event_time,'date_status',o.date_status,'original_date',original,
  'identity',identity_state,'history',history_state,
  'source_competent',case o.source when 'Ticketplus' then o.source_url ~* '^https://(www\.)?ticketplus\.cl(/|$)' when 'PuntoTicket' then o.source_url ~* '^https://(www\.)?puntoticket\.com(/|$)' when 'Comedy Pass' then o.source_url ~* '^https://(www\.)?comedypass\.online(/|$)' when 'Club San Miguel' then o.source_url ~* '^https://(www\.)?elclubsanmiguel\.com(/|$)' when 'Ticketealo' then o.source_url ~* '^https://(www\.)?ticketealo\.cl(/|$)' when 'Palermo Teatro Bar' then o.source_url ~* '^https://(www\.)?palermoteatrobar\.cl(/|$)' else false end,
  'title_confirmed',f->'title'->>'status'='confirmed' and length(public.radarrisas_match_text_v1(f->'title'->>'value'))>=3,
  'comedy_confirmed',f->'comedy'->>'status'='confirmed' and coalesce(f->'comedy'->>'value','') ~* '(stand.?up|comedia|comedy|humor)',
  'editorial_identity',(nullif(public.radarrisas_match_text_v1(c.comedian),'') is not null and position(public.radarrisas_match_text_v1(c.comedian) in public.radarrisas_match_text_v1(f->'title'->>'value'))>0) or (nullif(public.radarrisas_match_text_v1(c.show),'') is not null and position(public.radarrisas_match_text_v1(c.show) in public.radarrisas_match_text_v1(f->'title'->>'value'))>0),
  'performance_identity',identity_state='source_record','venue_confirmed',nullif(venue_key,'') is not null and public.radarrisas_match_text_v1(f->'venue'->>'value')=venue_key,
  'geography_confirmed',(venue_key in ('club san miguel','club de san miguel','el club san miguel') and commune_key='san miguel') or (venue_key='palermo teatro bar' and commune_key='providencia') or (f->'venue'->>'status'='confirmed' and public.radarrisas_match_text_v1(f->'venue'->>'value')=venue_key and f->'commune'->>'status'='confirmed' and public.radarrisas_match_text_v1(f->'commune'->>'value')=commune_key and f->'region'->>'value'='rm'),
  'official_link',coalesce(o.ticket_url,o.source_url) ~* '^https://[^/@[:space:]]+(/|$)',
  'no_conflicts',(not exists(select 1 from (select regexp_match(public.radarrisas_match_text_v1(f->'title'->>'value'), E'\\m(lunes|martes|miercoles|jueves|viernes|sabado|domingo)\\s+([0-9]{1,2})\\M') as m) weekday where o.date_status='inferred' and weekday.m is not null and (weekday.m)[2]::integer=extract(day from c.event_date)::integer and (weekday.m)[1]<>(array['domingo','lunes','martes','miercoles','jueves','viernes','sabado'])[extract(dow from c.event_date)::integer+1])) and (o.id is null or jsonb_typeof(o.evidence->'conflicts')='array') and not (nullif(commune_key,'') is not null and ((venue_key in ('club san miguel','club de san miguel','el club san miguel') and commune_key<>'san miguel') or (venue_key='palermo teatro bar' and commune_key<>'providencia'))) and not exists(select 1 from jsonb_array_elements_text(case when jsonb_typeof(o.evidence->'conflicts')='array' then o.evidence->'conflicts' else '[]'::jsonb end) x where x ~* '(conflict|contradic|mismatch|discrepan)') and (f->'original_time'->>'status' is distinct from 'confirmed' or f->'original_time'->>'value' is not distinct from to_char(c.event_time,'HH24:MI')),
  'verified_explicit_year',coalesce(v.result='verified' and v.checked_at<=p_at and v.expires_at>p_at and v.observation_hash=o.payload_hash and v.conflicts='[]'::jsonb and v.attributes->>'event_date'=c.event_date::text and v.attributes->>'event_time'=to_char(c.event_time,'HH24:MI') and exists(select 1 from private.radarrisas_verifier_principals vp where vp.user_id=v.verifier_user_id and vp.enabled) and exists(select 1 from public.event_verified_year_evidence y where y.verification_id=v.id and y.verifier_user_id=v.verifier_user_id and y.method='explicit_year_from_source'),false),
  'upcoming_evidence',f->'active_upcoming_listing'->>'status'='confirmed' and f->'active_upcoming_listing'->>'value'='specific_upcoming_performance' and length(coalesce(f->'active_upcoming_listing'->>'evidence',''))>=8 and nullif(f->'active_upcoming_listing'->>'provenance','') is not null
 );
end $function$
;
revoke all on function private.radarrisas_evaluation_context_v1(uuid,timestamp with time zone) from public, anon, authenticated, service_role, radarrisas_automation, radarrisas_verifier;
CREATE OR REPLACE FUNCTION private.radarrisas_informational_v1(p_context jsonb, p_mode text, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare
  d date; t time; local_now timestamp; expected date; y integer;
  reasons jsonb := '[]'::jsonb; blocked boolean := false;
  required_key text; original jsonb;
begin
  if p_mode not in ('MANUAL','HYBRID','EXTENDED') or p_mode is null or p_at is null or jsonb_typeof(p_context) is distinct from 'object' then
    raise exception 'Contexto inválido' using errcode='22023';
  end if;
  local_now := p_at at time zone 'America/Santiago';
  begin
    d := (p_context->>'event_date')::date;
    t := (p_context->>'event_time')::time;
  exception when invalid_datetime_format or datetime_field_overflow then
    d := null; t := null;
  end;
  if d is null or t is null then
    reasons:=reasons||'"fecha_hora_validas"'::jsonb;
  elsif d+t <= local_now then
    reasons:=reasons||'"funcion_iniciada_o_finalizada"'::jsonb; blocked:=true;
  end if;
  if p_context->>'history' in ('historical_confirmed','duplicate_confirmed') or p_context->>'identity'='duplicate_confirmed' then
    reasons:=reasons||'"historico_o_duplicado"'::jsonb; blocked:=true;
  elsif p_context->>'history' is distinct from 'clear' then
    reasons:=reasons||'"historial_despejado"'::jsonb;
  end if;
  if coalesce(p_context->>'identity','unknown') not in ('source_record','corroborated') then
    reasons:=reasons||'"identidad_sin_ambiguedad"'::jsonb;
  end if;
  foreach required_key in array array['source_competent','comedy_confirmed','title_confirmed','editorial_identity','performance_identity','venue_confirmed','geography_confirmed','official_link','no_conflicts'] loop
    if p_context->required_key is distinct from 'true'::jsonb then reasons:=reasons||to_jsonb(required_key); end if;
  end loop;
  if p_context->>'date_status'='inferred' then
    original:=p_context->'original_date';
    if p_context->'verified_explicit_year'='true'::jsonb then null;
    elsif d is not null and jsonb_typeof(original)='object' and original->>'year' is null and original->>'day'=extract(day from d)::int::text and original->>'month'=extract(month from d)::int::text and p_context->'upcoming_evidence'='true'::jsonb then
      y:=extract(year from local_now)::int;
      begin expected:=make_date(y,extract(month from d)::int,extract(day from d)::int); exception when datetime_field_overflow then expected:=null; end;
      if expected is null or expected < local_now::date then
        begin expected:=make_date(y+1,extract(month from d)::int,extract(day from d)::int); exception when datetime_field_overflow then expected:=null; end;
      end if;
      if expected is distinct from d then reasons:=reasons||'"anio_admisible"'::jsonb; end if;
    else reasons:=reasons||'"anio_admisible"'::jsonb; end if;
  elsif p_context->>'date_status' is distinct from 'confirmed' then
    reasons:=reasons||'"anio_admisible"'::jsonb;
  end if;
  if p_mode='MANUAL' then reasons:=reasons||'"modo_manual"'::jsonb; end if;
  return jsonb_build_object('classification',case when blocked then 'blocked' when jsonb_array_length(reasons)>0 then 'review' else 'eligible' end,'reasons',reasons);
end $function$
;
revoke all on function private.radarrisas_informational_v1(jsonb,text,timestamp with time zone) from public, anon, authenticated, service_role, radarrisas_automation, radarrisas_verifier;
CREATE OR REPLACE FUNCTION public.radarrisas_diagnose_informational_v1(p_candidate_id uuid, p_mode text, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if coalesce(auth.jwt()->>'role','') <> 'radarrisas_verifier' or auth.uid() is null or not exists(select 1 from private.radarrisas_verifier_principals where user_id=auth.uid() and enabled) or exists(select 1 from private.radarrisas_automation_principals where user_id=auth.uid() and enabled) then raise exception 'Acceso no autorizado' using errcode='42501'; end if;
 return private.radarrisas_informational_v1(private.radarrisas_evaluation_context_v1(p_candidate_id,p_at),p_mode,p_at);
end $function$
;
revoke all on function public.radarrisas_diagnose_informational_v1(uuid,text,timestamp with time zone) from public, anon, authenticated, service_role, radarrisas_automation, radarrisas_verifier;
grant execute on function public.radarrisas_diagnose_informational_v1(uuid,text,timestamp with time zone) to radarrisas_verifier;
CREATE OR REPLACE FUNCTION public.radarrisas_publish_verified_candidate_v1(p_candidate_id uuid, p_run_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 cfg public.automatic_publishing_config%rowtype; c public.event_candidates%rowtype;
 o public.event_evidence_observations%rowtype; v public.event_source_verifications%rowtype;
 previous public.automatic_publishing_decisions%rowtype; reasons jsonb:='[]'::jsonb;
 event_id uuid; slug text; venue_key text; commune_key text; f jsonb; outcome text:='review'; shared_evaluation jsonb;
begin
 if coalesce(auth.jwt()->>'role','') <> 'radarrisas_verifier' or auth.uid() is null or not exists(select 1 from private.radarrisas_verifier_principals where user_id=auth.uid() and enabled) or exists(select 1 from private.radarrisas_automation_principals where user_id=auth.uid() and enabled) then raise exception 'Acceso no autorizado' using errcode='42501'; end if;
 if p_candidate_id is null or p_run_id is null then raise exception 'Identificadores inválidos' using errcode='22023'; end if;
 -- Exactly the lock used by administrative approval and configuration. A
 -- successful disable cannot commit while an older publication holds it.
 perform pg_catalog.pg_advisory_xact_lock(19771024);
 select * into previous from public.automatic_publishing_decisions where candidate_id=p_candidate_id and run_id=p_run_id;
 if found then return jsonb_build_object('status',previous.result,'event_id',previous.event_id,'reasons',previous.reasons,'idempotent',true); end if;
 select * into c from public.event_candidates where id=p_candidate_id for update;
 if not found then raise exception 'Candidato inexistente' using errcode='22023'; end if;
 select * into cfg from public.automatic_publishing_config where singleton for share;
 if not found then reasons:=reasons||'"config_missing"'::jsonb;
 elsif cfg.enabled is not true then reasons:=reasons||'"disabled"'::jsonb;
 elsif cfg.mode='MANUAL' then reasons:=reasons||'"manual_mode"'::jsonb;
 elsif cfg.policy_version<>'a2-v1' or cfg.mode not in ('HYBRID','EXTENDED') or exists(select 1 from jsonb_each(cfg.authorized_sources) x where x.key not in ('Ticketplus','PuntoTicket','Comedy Pass','Club San Miguel','Ticketealo','Palermo Teatro Bar') or jsonb_typeof(x.value)<>'boolean') then reasons:=reasons||'"config_invalid"'::jsonb;
 elsif coalesce(cfg.authorized_sources->c.ticket_provider,'false'::jsonb) <> 'true'::jsonb then reasons:=reasons||'"source_not_authorized"'::jsonb; end if;
 if c.review_status <> 'pending' then reasons:=reasons||'"candidate_not_pending"'::jsonb; end if;
 if upper(coalesce(c.comedian,'')) like 'PRUEBA%' or upper(coalesce(c.show,'')) like '%NO PUBLICAR%' then reasons:=reasons||'"test_record_protected"'::jsonb; end if;
 if c.event_date is null or c.event_time is null or c.event_date+c.event_time <= (clock_timestamp() at time zone 'America/Santiago') then reasons:=reasons||'"performance_not_future"'::jsonb; end if;
 if nullif(btrim(c.comedian),'') is null or nullif(btrim(c.show),'') is null or nullif(btrim(c.venue),'') is null or nullif(btrim(c.comuna),'') is null or coalesce(c.source_url,'') !~* '^https://[^/@[:space:]]+(/|$)' or coalesce(c.ticket_url,'') !~* '^https://[^/@[:space:]]+(/|$)' or (c.price_from is not null and c.price_from<0) then reasons:=reasons||'"required_editorial_fields"'::jsonb; end if;

 select ev.* into v from public.event_source_verifications ev join public.event_evidence_links l on l.observation_id=ev.observation_id where l.candidate_id=c.id and l.relation='same_source_record' and ev.checked_at<=clock_timestamp() order by ev.checked_at desc,case when ev.result='verified' then 1 else 0 end,ev.created_at desc,ev.id desc limit 1;
 if not found then reasons:=reasons||'"independent_verification_missing"'::jsonb;
 else
  select * into o from public.event_evidence_observations where id=v.observation_id;
  f:=o.evidence->'fields';
  if o.date_status is distinct from 'confirmed' then reasons:=reasons||'"mvp_date_not_confirmed"'::jsonb; end if;
  if v.result<>'verified' or v.expires_at<=clock_timestamp() then reasons:=reasons||'"independent_verification_not_current"'::jsonb; end if;
  if v.observation_hash<>o.payload_hash or o.source<>c.ticket_provider or o.source_record_id is null or o.source_record_id is distinct from c.source_record_id or o.normalized_date is distinct from c.event_date or o.normalized_time is distinct from c.event_time or v.conflicts<>'[]'::jsonb or not exists(select 1 from private.radarrisas_verifier_principals where user_id=v.verifier_user_id and enabled) then reasons:=reasons||'"evidence_identity_conflict"'::jsonb; end if;
  if c.source_url is distinct from o.source_url and not exists(select 1 from public.event_verified_ticket_links t where t.verification_id=v.id and t.ticket_url=c.source_url and t.verifier_user_id=v.verifier_user_id) then reasons:=reasons||'"source_link_conflict"'::jsonb; end if;
  if not (case o.source when 'Ticketplus' then o.source_url ~* '^https://(www\.)?ticketplus\.cl(/|$)' when 'PuntoTicket' then o.source_url ~* '^https://(www\.)?puntoticket\.com(/|$)' when 'Comedy Pass' then o.source_url ~* '^https://(www\.)?comedypass\.online(/|$)' when 'Club San Miguel' then o.source_url ~* '^https://(www\.)?elclubsanmiguel\.com(/|$)' when 'Ticketealo' then o.source_url ~* '^https://(www\.)?ticketealo\.cl(/|$)' when 'Palermo Teatro Bar' then o.source_url ~* '^https://(www\.)?palermoteatrobar\.cl(/|$)' else false end) then reasons:=reasons||'"source_untrusted"'::jsonb; end if;
  if (nullif(public.radarrisas_match_text_v1(c.comedian),'') is null or position(public.radarrisas_match_text_v1(c.comedian) in public.radarrisas_match_text_v1(v.attributes->>'title'))=0) and (nullif(public.radarrisas_match_text_v1(c.show),'') is null or position(public.radarrisas_match_text_v1(c.show) in public.radarrisas_match_text_v1(v.attributes->>'title'))=0) then reasons:=reasons||'"editorial_identity_unconfirmed"'::jsonb; end if;
  if coalesce(v.attributes->>'category','') !~* '(stand.?up|comedia|comedy|humor)' then reasons:=reasons||'"verified_comedy_unconfirmed"'::jsonb; end if;
  if not exists(select 1 from public.event_verified_ticket_links t where t.verification_id=v.id and t.ticket_url=c.ticket_url and t.verifier_user_id=v.verifier_user_id) then reasons:=reasons||'"verified_ticket_link_missing_or_conflicting"'::jsonb; end if;
  if exists(select 1 from jsonb_array_elements_text(o.evidence->'conflicts') x where x ~* '(conflict|contradic|mismatch|discrepan)') then reasons:=reasons||'"source_conflict"'::jsonb; end if;
  venue_key:=public.radarrisas_match_text_v1(c.venue); commune_key:=public.radarrisas_match_text_v1(c.comuna);
  if public.radarrisas_match_text_v1(v.attributes->>'venue') is distinct from venue_key then reasons:=reasons||'"venue_conflict"'::jsonb; end if;
  if public.radarrisas_match_text_v1(v.attributes->>'commune') is distinct from commune_key or coalesce(v.attributes->>'region','')<>'rm' then reasons:=reasons||'"verified_geography_unconfirmed"'::jsonb; end if;
  if not ((venue_key in ('club san miguel','club de san miguel','el club san miguel') and commune_key='san miguel') or (venue_key='palermo teatro bar' and commune_key='providencia') or (f->'venue'->>'status'='confirmed' and public.radarrisas_match_text_v1(f->'venue'->>'value')=venue_key and f->'commune'->>'status'='confirmed' and public.radarrisas_match_text_v1(f->'commune'->>'value')=commune_key and f->'region'->>'value'='rm')) then reasons:=reasons||'"venue_or_geography_unconfirmed"'::jsonb; end if;
 end if;

 if cfg.mode in ('MANUAL','HYBRID','EXTENDED') then
  shared_evaluation:=private.radarrisas_informational_v1(private.radarrisas_evaluation_context_v1(c.id,clock_timestamp()),cfg.mode,clock_timestamp());
  if shared_evaluation->'reasons' ? 'identidad_sin_ambiguedad' then reasons:=reasons||'"identity_ambiguous"'::jsonb; end if;
  if shared_evaluation->'reasons' ? 'historico_o_duplicado' then reasons:=reasons||'"historical_or_duplicate"'::jsonb; end if;
  if shared_evaluation->'reasons' ? 'historial_despejado' then reasons:=reasons||'"source_history_ambiguous"'::jsonb; end if;
  if shared_evaluation->>'classification' <> 'eligible' then
   reasons:=reasons||'"informational_review"'::jsonb;
  end if;
 end if;
 if jsonb_array_length(reasons)>0 then
  if reasons ?| array['config_missing','disabled','manual_mode','config_invalid','source_not_authorized','candidate_not_pending','performance_not_future','historical_or_duplicate','test_record_protected'] then outcome:='blocked'; else outcome:='review'; end if;
  insert into public.automatic_publishing_decisions(candidate_id,run_id,source,mode,policy_version,config_revision,result,reasons,evidence,performance_identity) values(c.id,p_run_id,c.ticket_provider,cfg.mode,cfg.policy_version,cfg.revision,outcome,reasons,jsonb_build_object('observation_id',o.id,'verification_id',v.id),o.performance_key);
  return jsonb_build_object('status',outcome,'reasons',reasons,'idempotent',false);
 end if;
 slug:=trim(both '-' from lower(regexp_replace(translate(c.comedian||'-'||c.show||'-'||c.event_date::text,'ÁÉÍÓÚÜÑáéíóúüñ','AEIOUUNaeiouun'),'[^a-zA-Z0-9]+','-','g')))||'-'||left(replace(c.id::text,'-',''),8);
 insert into public.events(slug,comedian,show,event_date,event_time,venue,venue_address,comuna,price_from,ticket_provider,ticket_url,source_url,source_checked_at,featured,sold_out,verified,availability_status)
 values(slug,btrim(c.comedian),btrim(c.show),c.event_date,c.event_time,btrim(c.venue),c.venue_address,btrim(c.comuna),c.price_from,c.ticket_provider,c.ticket_url,c.source_url,c.source_checked_at,false,false,true,'unknown') returning id into event_id;
 update public.event_candidates set review_status='approved',published_event_id=event_id,updated_at=clock_timestamp() where id=c.id;
 insert into public.automatic_publishing_decisions(candidate_id,run_id,source,mode,policy_version,config_revision,result,reasons,evidence,performance_identity,event_id) values(c.id,p_run_id,c.ticket_provider,cfg.mode,cfg.policy_version,cfg.revision,'published','[]'::jsonb,jsonb_build_object('observation_id',o.id,'verification_id',v.id),o.performance_key,event_id);
 return jsonb_build_object('status','published','event_id',event_id,'reasons','[]'::jsonb,'idempotent',false);
end $function$
;
revoke all on function public.radarrisas_publish_verified_candidate_v1(uuid,uuid) from public, anon, authenticated, service_role, radarrisas_automation, radarrisas_verifier;
grant execute on function public.radarrisas_publish_verified_candidate_v1(uuid,uuid) to radarrisas_verifier;

-- ===== Comprobaciones finales (cualquier desviación revierte todo) =====
do $guard$ begin
  if (select count(*) from public.automatic_publishing_config where mode = 'MANUAL' and enabled = false and authorized_sources = '{}') <> 1
     or (select count(*) from public.automatic_publishing_config) <> 1 then raise exception 'consolidada: el motor no queda MANUAL, deshabilitado y sin fuentes'; end if;
  if position('mvp_date_not_confirmed' in pg_get_functiondef('public.radarrisas_publish_verified_candidate_v1(uuid,uuid)'::regprocedure)) = 0 then raise exception 'consolidada: falta la retención del año inferido'; end if;
end $guard$;
commit;
