-- Revierte 202612260002. Ejecutar ANTES de las reversiones de 202612260001 y 202612240001.
begin;
create table if not exists public.radarrisas_v101_backup_performance_status as select * from public.radarrisas_performance_status;
alter table public.radarrisas_v101_backup_performance_status enable row level security;
revoke all on table public.radarrisas_v101_backup_performance_status from public, anon, authenticated, service_role;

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

drop function public.radarrisas_record_source_checks_v1(jsonb);
drop function public.radarrisas_trusted_domain_v1(text);
drop table public.radarrisas_link_checks, public.radarrisas_performance_status, public.radarrisas_trusted_domains;
commit;
