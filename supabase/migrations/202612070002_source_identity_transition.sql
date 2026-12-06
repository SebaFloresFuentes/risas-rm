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
begin;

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

commit;
