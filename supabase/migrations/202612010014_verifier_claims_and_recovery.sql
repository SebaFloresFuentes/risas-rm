-- 202612010014: persistent verifier claims and read-only binding recovery.
-- Staging only until a documented production decision (see STATUS.md).
-- A claim is recorded before any verification or publication request. A pair
-- that is already claimed is only reconciled through the read-only recovery
-- functions and never resent, independently of the CI attempt or runner.
-- Nothing here authorizes publication; the engine, allowlist and historical
-- protections (including 013) remain the deciding controls.
begin;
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
commit;
