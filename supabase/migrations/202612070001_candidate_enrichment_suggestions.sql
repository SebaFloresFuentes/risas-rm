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
begin;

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
commit;
