begin;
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
commit;
