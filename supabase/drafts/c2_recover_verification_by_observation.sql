-- Local draft only. Missing rows remain unknown; this never authorizes publication.
begin;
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
