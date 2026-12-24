-- Migración individual de v1.0. NO APLICADA en producción: no figura en supabase/production-migrations.json hasta el postcheck Q1.
-- Paridad con staging: en staging la migración 20261213013840 (fuera del repositorio) retiró EXECUTE de la RPC directa de
-- configuración del motor a authenticated/anon/public. La consolidada (202612080001, línea 1266) la concede a authenticated;
-- sin esta revocación, producción quedaría con un camino directo que omite la comprobación de revisión de la RPC administrativa
-- (202612010008, PT409) y con un catálogo distinto del validado en C.1. La RPC administrativa
-- radarrisas_admin_update_config_v1 conserva EXECUTE para authenticated y es la única vía de la interfaz de administración.
-- Las otras tres revocaciones (service_role sobre radarrisas_ingest_candidate_v1, radarrisas_apply_commercial_observation_v1 y
-- radarrisas_sync_event_sold_out_compatibility_v1) son un refuerzo IDEMPOTENTE: producción ya no concede service_role en ellas (202611250003; ACL actual
-- {postgres,radarrisas_automation} en las dos primeras y {postgres} en la tercera) y la consolidada no las redefine, de modo que en la cadena real no cambian nada.
-- Se conservan para fijar ese estado validado aunque una restauración (que recrea objetos bajo los privilegios por defecto gestionados) lo hubiera alterado.
-- Aplicar DESPUÉS de la consolidada. Una sola sentencia efectiva; reversible con
-- supabase/rollback/202612200003_revoke_direct_config_setter_rollback.sql.
begin;
do $$ begin
  if to_regprocedure('public.radarrisas_set_automatic_publishing_config_v1(text,boolean,text,jsonb)') is null
     or to_regprocedure('public.radarrisas_admin_update_config_v1(bigint,text,boolean,text,jsonb)') is null
  then raise exception '202612200003 requiere la consolidada (RPC de configuración y RPC administrativa)'; end if;
end $$;
revoke execute on function public.radarrisas_set_automatic_publishing_config_v1(text,boolean,text,jsonb) from public, anon, authenticated;
revoke execute on function public.radarrisas_ingest_candidate_v1(jsonb) from public, anon, authenticated, service_role;
revoke execute on function public.radarrisas_sync_event_sold_out_compatibility_v1() from public, anon, authenticated, service_role;
revoke execute on function public.radarrisas_apply_commercial_observation_v1(jsonb) from public, anon, authenticated, service_role;
-- Falla cerrada: ningún rol de la API ni de automatización ejecuta la RPC directa; la administrativa sigue disponible.
do $$ begin
  if exists (select 1 from unnest(array['anon','authenticated','service_role','radarrisas_automation','radarrisas_verifier']) r
             where has_function_privilege(r, 'public.radarrisas_set_automatic_publishing_config_v1(text,boolean,text,jsonb)', 'execute'))
     or has_function_privilege('service_role', 'public.radarrisas_ingest_candidate_v1(jsonb)', 'execute')
     or has_function_privilege('service_role', 'public.radarrisas_sync_event_sold_out_compatibility_v1()', 'execute')
     or has_function_privilege('service_role', 'public.radarrisas_apply_commercial_observation_v1(jsonb)', 'execute')
     or not has_function_privilege('radarrisas_automation', 'public.radarrisas_ingest_candidate_v1(jsonb)', 'execute')
     or not has_function_privilege('authenticated', 'public.radarrisas_admin_update_config_v1(bigint,text,boolean,text,jsonb)', 'execute')
  then raise exception '202612200003: permisos finales distintos de los esperados'; end if;
end $$;
commit;
