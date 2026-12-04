-- Incremental fix for an administrative revision conflict.
-- Preserve the same administrative authorization, lock and revision check;
-- a revision conflict is a business conflict, not a serialization failure.
begin;
create or replace function public.radarrisas_admin_update_config_v1(p_expected_revision bigint,p_mode text,p_enabled boolean,p_policy_version text,p_sources jsonb)
returns bigint language plpgsql security definer set search_path='' as $$
declare current_revision bigint;
begin
 if auth.uid() is null or not exists(select 1 from public.admin_users where user_id=auth.uid()) then raise exception 'Acceso administrativo no autorizado' using errcode='42501'; end if;
 if p_expected_revision is null or p_expected_revision<1 then raise exception 'Revisión inválida' using errcode='22023'; end if;
 if p_policy_version is distinct from 'a2-v1' then raise exception 'Política no implementada' using errcode='22023'; end if;
 perform pg_catalog.pg_advisory_xact_lock(19771024);
 select revision into current_revision from public.automatic_publishing_config where singleton for update;
 if current_revision is distinct from p_expected_revision then raise sqlstate 'PT409' using message='La configuración cambió; vuelve a cargarla'; end if;
 return public.radarrisas_set_automatic_publishing_config_v1(p_mode,p_enabled,p_policy_version,p_sources);
end $$;
revoke all on function public.radarrisas_admin_update_config_v1(bigint,text,boolean,text,jsonb) from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;
grant execute on function public.radarrisas_admin_update_config_v1(bigint,text,boolean,text,jsonb) to authenticated;
commit;
