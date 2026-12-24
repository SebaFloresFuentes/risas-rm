-- Compensating emergency lockdown. No candidate, event or audit data is changed.
-- A DBA must first disable the engine through the authorized configuration RPC.
do $$
begin
  perform pg_catalog.pg_advisory_xact_lock(19771024);
  if not exists (select 1 from public.automatic_publishing_config
                 where singleton and mode = 'MANUAL' and not enabled and authorized_sources = '{}'::jsonb)
  then raise exception 'Recovery requires MANUAL, disabled and no authorized sources'; end if;
  if md5(pg_get_functiondef('public.radarrisas_publish_verified_candidate_v1(uuid,uuid)'::regprocedure)) <> '8bc65d6a553b05b1604edbdb798ad37f'
     or md5(pg_get_functiondef('private.radarrisas_evaluation_context_v1(uuid,timestamptz)'::regprocedure)) <> 'a47df5a03ee006b3b6867b850a3ac980'
     or md5(pg_get_functiondef('private.radarrisas_informational_v1(jsonb,text,timestamptz)'::regprocedure)) <> '06311762373c19b94688a2765fdacfc9'
  then raise exception 'Unexpected motor definitions; stop and review a new compensating migration'; end if;
  -- One SQL statement retains the advisory transaction lock through replacement
  -- and permission changes even if a migration runner does not wrap the file.
  execute $ddl$
    create or replace function public.radarrisas_publish_verified_candidate_v1(p_candidate_id uuid,p_run_id uuid)
    returns jsonb language plpgsql security definer set search_path = '' as $body$
    begin
      raise exception 'Automatic publication is locked down for recovery' using errcode = '55000';
    end $body$
  $ddl$;
  revoke all on function public.radarrisas_publish_verified_candidate_v1(uuid,uuid) from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;
  grant execute on function public.radarrisas_publish_verified_candidate_v1(uuid,uuid) to radarrisas_verifier;
end $$;
