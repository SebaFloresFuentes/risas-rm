-- v1.0.1 (incremental sobre 202612240001): vigencia de los candidatos.
-- Cuando Discovery vuelve a encontrar un candidato se anota en una tabla aparte:
-- event_candidates no se escribe, así que created_at, correcciones editoriales,
-- identificadores y guardas quedan intactos. No publica ni crea candidatos.
begin;

create table if not exists public.radarrisas_candidate_sightings (
  candidate_id uuid primary key references public.event_candidates(id) on delete cascade,
  last_seen_at timestamptz not null default now(),
  seen_count integer not null default 1,
  observed jsonb not null default '{}',   -- lo último que dijo la fuente
  changes jsonb not null default '{}',    -- campos en que la fuente se contradijo con lecturas anteriores
  changed_at timestamptz
);
alter table public.radarrisas_candidate_sightings enable row level security;
revoke all on table public.radarrisas_candidate_sightings from public, anon, authenticated, service_role;

-- Restaura lo apartado por la reversión, si existe.
do $$ begin
  if to_regclass('public.radarrisas_v101_backup_sightings') is not null then
    insert into public.radarrisas_candidate_sightings select * from public.radarrisas_v101_backup_sightings on conflict do nothing;
    drop table public.radarrisas_v101_backup_sightings;
  end if;
end $$;

create or replace function public.radarrisas_record_sightings_v1(p_items jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  item jsonb; v_ids uuid[]; v_data jsonb; v_old jsonb; v_diff jsonb;
  v_seen integer := 0; v_changed integer := 0; v_unmatched integer := 0; v_ambiguous integer := 0;
  v_date date; v_time time; v_ns text; v_sid text;
begin
  if coalesce(auth.jwt()->>'role', '') <> 'radarrisas_automation' then
    raise exception 'Acceso de automatización no autorizado' using errcode = '42501';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) > 500 then
    raise exception 'Se esperan hasta 500 observaciones' using errcode = '22023';
  end if;
  for item in select value from jsonb_array_elements(p_items) loop
    v_date := nullif(item->>'event_date', '')::date;
    v_time := nullif(item->>'event_time', '')::time;
    v_ns := nullif(btrim(item->>'source_namespace'), '');
    v_sid := case when item->>'source_id_verified' = 'true' then nullif(btrim(item->>'source_id'), '') end;
    v_ids := null;
    if v_ns is not null and v_sid is not null then
      select array_agg(c.id) into v_ids from public.event_candidates c
       where c.source_namespace = v_ns and c.source_record_id = v_sid
         and c.event_date is not distinct from v_date and c.event_time is not distinct from v_time;
    end if;
    -- Candidatos antiguos sin identificador: misma ficha, fecha y hora, y una sola coincidencia.
    if v_ids is null then
      select array_agg(c.id) into v_ids from public.event_candidates c
       where c.source_url = nullif(btrim(item->>'source_url'), '')
         and c.event_date is not distinct from v_date and c.event_time is not distinct from v_time
         and (v_sid is null or c.source_record_id is null or c.source_record_id = v_sid);
    end if;
    if v_ids is null then v_unmatched := v_unmatched + 1; continue; end if;
    if cardinality(v_ids) > 1 then v_ambiguous := v_ambiguous + 1; continue; end if;
    -- Un dato que la lectura no trae no borra el anterior ni cuenta como cambio.
    select coalesce(jsonb_object_agg(key, value), '{}') into v_data from jsonb_each_text(item)
     where key in ('comedian','show','venue','comuna','ticket_url','price_from') and nullif(btrim(value), '') is not null;
    select observed into v_old from public.radarrisas_candidate_sightings where candidate_id = v_ids[1] for update;
    select coalesce(jsonb_object_agg(n.key, jsonb_build_object('antes', v_old->>n.key, 'ahora', n.value)), '{}') into v_diff
      from jsonb_each_text(v_data) n where v_old ? n.key and v_old->>n.key is distinct from n.value;
    insert into public.radarrisas_candidate_sightings as s (candidate_id, observed)
    values (v_ids[1], v_data)
    on conflict (candidate_id) do update set last_seen_at = now(), seen_count = s.seen_count + 1,
      observed = s.observed || excluded.observed, changes = s.changes || v_diff,
      changed_at = case when v_diff <> '{}' then now() else s.changed_at end;
    v_seen := v_seen + 1;
    if v_diff <> '{}' then v_changed := v_changed + 1; end if;
  end loop;
  return jsonb_build_object('recorded', v_seen, 'changed', v_changed, 'unmatched', v_unmatched, 'ambiguous', v_ambiguous);
end $$;
revoke all on function public.radarrisas_record_sightings_v1(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.radarrisas_record_sightings_v1(jsonb) to radarrisas_automation;

create or replace function public.radarrisas_shadow_evaluate_v1()
returns integer language plpgsql security definer set search_path = '' as $$
declare v_count integer; v_today date := (now() at time zone 'America/Santiago')::date;
begin
  if coalesce(auth.jwt()->>'role', '') <> 'radarrisas_automation'
     and (auth.uid() is null or not exists (select 1 from public.admin_users a where a.user_id = auth.uid())) then
    raise exception 'Acceso no autorizado' using errcode = '42501';
  end if;
  insert into public.radarrisas_shadow_decisions (candidate_id, evaluated_on, reasons, would_publish, would_publish_if_year_accepted)
  select c.id, v_today, r.reasons, cardinality(r.reasons) = 0, cardinality(array_remove(r.reasons, 'year_inferred')) = 0
  from public.event_candidates c
  left join public.radarrisas_candidate_sightings s on s.candidate_id = c.id
  cross join lateral (select array_remove(array[
    case when nullif(btrim(c.comedian), '') is null or nullif(btrim(c.venue), '') is null or nullif(btrim(c.comuna), '') is null
           or c.event_date is null or c.event_time is null then 'missing_fields' end,
    -- Sin título comercial basta «Comediante en recinto»: solo frena si tampoco hay comediante identificado.
    case when coalesce(btrim(c.show), '') in ('', 'Stand-up comedy')
           and (public.radarrisas_match_text_v1(c.comedian) = ''
             or public.radarrisas_match_text_v1(c.comedian) ~ '^(stand ?up|open ?mic|noche|show|comedia|comedy|humor|varios|elenco|artistas)( |$)')
         then 'show_not_identified' end,
    case when c.event_date is not null and c.event_date <= v_today then 'not_upcoming' end,
    case when coalesce(c.ticket_url, '') !~* '^https://(www\.)?(comedypass\.online|puntoticket\.com|ticketplus\.cl|passline\.com|ticketmaster\.cl|ticketealo\.cl|clubsanmiguel\.cl|palermoteatrobar\.cl)/' then 'unofficial_link' end,
    -- Vigencia: vale la lectura más reciente, sea la del alta o una observación posterior.
    case when coalesce(greatest(c.source_checked_at, s.last_seen_at), '-infinity') < now() - interval '24 hours' then 'stale_source' end,
    -- La fuente cambió un dato material y el candidato todavía no coincide con lo que dice ahora.
    case when exists (select 1 from jsonb_object_keys(s.changes) k where k in ('comedian','show','venue','comuna','ticket_url')
           and public.radarrisas_match_text_v1(to_jsonb(c)->>k) is distinct from public.radarrisas_match_text_v1(s.observed->>k))
         then 'source_changed' end,
    case when c.year_inferred then 'year_inferred' end,
    case when cardinality(c.review_flags) > 0 then 'review_flag' end,
    case when coalesce(c.history_classification, '') not in ('', 'review_required') then 'history_match' end,
    case when coalesce(c.editorial_notes, '') ~* '(posible (duplicado|coincidencia)|possible_match)' then 'possible_duplicate' end,
    case when exists (select 1 from public.events e where e.event_date = c.event_date and e.event_time = c.event_time
           and (public.radarrisas_match_text_v1(e.comedian) = public.radarrisas_match_text_v1(c.comedian)
             or public.radarrisas_match_text_v1(e.venue) = public.radarrisas_match_text_v1(c.venue))) then 'slot_already_published' end,
    case when not exists (select 1 from public.event_source_verifications v
           join public.event_evidence_observations o on o.id = v.observation_id
           where o.ticket_url = c.ticket_url and o.normalized_date::text = c.event_date::text
           and o.normalized_time::text like to_char(c.event_time, 'HH24:MI') || '%'
           and v.result = 'verified' and v.expires_at > now()) then 'not_independently_verified' end
  ]::text[], null) as reasons) r
  where c.review_status = 'pending'
  -- La decisión del día refleja la última evaluación; solo cuenta si cambió.
  on conflict (candidate_id, evaluated_on) do update set reasons = excluded.reasons,
    would_publish = excluded.would_publish, would_publish_if_year_accepted = excluded.would_publish_if_year_accepted, created_at = now()
    where radarrisas_shadow_decisions.reasons is distinct from excluded.reasons;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

commit;
