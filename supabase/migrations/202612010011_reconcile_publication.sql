-- Local only. A missing committed decision is unknown, never permission to retry.
begin;
create function public.radarrisas_reconcile_publication_v1(p_candidate_id uuid,p_observation_id uuid,p_verification_id uuid,p_run_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare d public.automatic_publishing_decisions%rowtype;
begin
 if coalesce(auth.jwt()->>'role','') <> 'radarrisas_verifier' or auth.uid() is null
   or not exists(select 1 from private.radarrisas_verifier_principals where user_id=auth.uid() and enabled)
   or exists(select 1 from private.radarrisas_automation_principals where user_id=auth.uid() and enabled)
 then raise exception 'Acceso no autorizado' using errcode='42501'; end if;
 if p_candidate_id is null or p_observation_id is null or p_verification_id is null or p_run_id is null then raise exception 'Identificadores inválidos' using errcode='22023'; end if;
 select * into d from public.automatic_publishing_decisions where candidate_id=p_candidate_id and run_id=p_run_id;
 if not found then return jsonb_build_object('status','unknown'); end if;
 if d.evidence->>'observation_id' is distinct from p_observation_id::text or d.evidence->>'verification_id' is distinct from p_verification_id::text then
   return jsonb_build_object('status','binding_conflict');
 end if;
 return jsonb_build_object('status','confirmed','result',d.result,'decision_id',d.id,'event_id',d.event_id,'reasons',d.reasons);
end $$;
revoke all on function public.radarrisas_reconcile_publication_v1(uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;
grant execute on function public.radarrisas_reconcile_publication_v1(uuid,uuid,uuid,uuid) to radarrisas_verifier;
commit;
