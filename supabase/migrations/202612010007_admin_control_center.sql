-- C.1: additive administrative adapters; no configuration is changed here.
begin;
create function public.radarrisas_admin_update_config_v1(p_expected_revision bigint,p_mode text,p_enabled boolean,p_policy_version text,p_sources jsonb)
returns bigint language plpgsql security definer set search_path='' as $$
declare current_revision bigint;
begin
 if auth.uid() is null or not exists(select 1 from public.admin_users where user_id=auth.uid()) then raise exception 'Acceso administrativo no autorizado' using errcode='42501'; end if;
 if p_expected_revision is null or p_expected_revision<1 then raise exception 'Revisión inválida' using errcode='22023'; end if;
 if p_policy_version is distinct from 'a2-v1' then raise exception 'Política no implementada' using errcode='22023'; end if;
 perform pg_catalog.pg_advisory_xact_lock(19771024);
 select revision into current_revision from public.automatic_publishing_config where singleton for update;
 if current_revision is distinct from p_expected_revision then raise exception 'La configuración cambió; vuelve a cargarla' using errcode='40001'; end if;
 return public.radarrisas_set_automatic_publishing_config_v1(p_mode,p_enabled,p_policy_version,p_sources);
end $$;

create function public.radarrisas_admin_emergency_stop_v1()
returns bigint language plpgsql security definer set search_path='' as $$
declare cfg public.automatic_publishing_config%rowtype;
begin
 if auth.uid() is null or not exists(select 1 from public.admin_users where user_id=auth.uid()) then raise exception 'Acceso administrativo no autorizado' using errcode='42501'; end if;
 perform pg_catalog.pg_advisory_xact_lock(19771024);
 select * into cfg from public.automatic_publishing_config where singleton for update;
 if not found then raise exception 'Configuración ausente' using errcode='55000'; end if;
 return public.radarrisas_set_automatic_publishing_config_v1('MANUAL',false,cfg.policy_version,'{}'::jsonb);
end $$;

create function public.radarrisas_admin_diagnose_v1(p_candidate_id uuid,p_mode text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare ctx jsonb; evaluation jsonb; verification record; observed_at timestamptz:=statement_timestamp();
begin
 if auth.uid() is null or not exists(select 1 from public.admin_users where user_id=auth.uid()) then raise exception 'Acceso administrativo no autorizado' using errcode='42501'; end if;
 if p_candidate_id is null or p_mode is null or p_mode not in ('MANUAL','HYBRID','EXTENDED') then raise exception 'Argumentos inválidos' using errcode='22023'; end if;
 ctx:=private.radarrisas_evaluation_context_v1(p_candidate_id,observed_at);
 evaluation:=private.radarrisas_informational_v1(ctx,p_mode,observed_at);
 select v.result,v.checked_at,v.expires_at into verification from public.event_source_verifications v
 join public.event_evidence_links l on l.observation_id=v.observation_id
 where l.candidate_id=p_candidate_id and l.relation='same_source_record' and v.checked_at<=observed_at
 order by v.checked_at desc,case when v.result='verified' then 1 else 0 end,v.created_at desc,v.id desc limit 1;
 return jsonb_build_object('evaluated_at',observed_at,'mode',p_mode,'evaluation',evaluation,'context',ctx,
   'verification',case when verification.checked_at is null then null else jsonb_build_object('result',verification.result,'checked_at',verification.checked_at,'expires_at',verification.expires_at) end);
end $$;

revoke all on function public.radarrisas_admin_update_config_v1(bigint,text,boolean,text,jsonb),public.radarrisas_admin_emergency_stop_v1(),public.radarrisas_admin_diagnose_v1(uuid,text) from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;
grant execute on function public.radarrisas_admin_update_config_v1(bigint,text,boolean,text,jsonb),public.radarrisas_admin_emergency_stop_v1(),public.radarrisas_admin_diagnose_v1(uuid,text) to authenticated;
commit;
