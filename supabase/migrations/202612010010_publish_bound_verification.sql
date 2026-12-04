-- Local validation only; no staging or production application is authorized.
begin;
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
commit;
