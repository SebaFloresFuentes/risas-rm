-- Reversión de 202612240001. Elimina columnas y tablas nuevas: exportar antes radarrisas_event_admin_history
-- y radarrisas_shadow_decisions si tienen filas. No toca eventos ni candidatos existentes.
begin;
CREATE OR REPLACE FUNCTION public.publish_event_candidate_reviewed_v1(p_candidate_id uuid, p_duplicate_reviewed boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;
drop trigger if exists radarrisas_candidate_structured_v1 on public.event_candidates;
drop trigger if exists radarrisas_events_manual_fields_v1 on public.events;
drop function if exists public.radarrisas_derive_candidate_fields_v1();
drop function if exists public.radarrisas_keep_manual_fields_v1();
drop function if exists public.radarrisas_set_candidate_identifiers_v1(uuid, jsonb);
drop function if exists public.radarrisas_admin_publish_candidates_v1(uuid[], uuid[]);
drop function if exists public.radarrisas_admin_list_events_v1(text, text, integer, integer);
drop function if exists public.radarrisas_admin_update_event_v1(uuid, timestamptz, jsonb);
drop function if exists public.radarrisas_shadow_evaluate_v1();
drop function if exists public.radarrisas_admin_shadow_report_v1();
drop table if exists public.radarrisas_shadow_decisions;
drop table if exists public.radarrisas_event_admin_history;
alter table public.events drop column if exists manual_fields;
alter table public.event_candidates drop column if exists original_title, drop column if exists source_product_id,
  drop column if exists year_inferred, drop column if exists history_classification, drop column if exists review_flags;
commit;
