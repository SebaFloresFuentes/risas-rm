-- Local validation only. Staging and production require separate authorization.
begin;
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
commit;
