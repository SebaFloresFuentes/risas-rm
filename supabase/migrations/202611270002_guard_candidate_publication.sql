-- Serializa aprobaciones y exige revisión explícita ante coincidencias dudosas.
begin;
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
commit;
