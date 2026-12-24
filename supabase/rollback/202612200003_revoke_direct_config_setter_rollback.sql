-- REVERSIÓN de 202612200003: devuelve EXECUTE a authenticated en la RPC directa de configuración (estado de la consolidada). No toca datos.
-- Las otras tres revocaciones de 200003 (service_role sobre ingesta, observación comercial y sincronización sold_out) son idempotentes: producción ya no
-- concede service_role en ellas desde 202611250003 y la consolidada no las redefine; por eso la reversión NO las vuelve a conceder (volver a un estado que
-- nunca existió en producción ampliaría permisos). Verificado en ensayo local: inventario de ACL idéntico antes de 200003 y tras esta reversión.
begin;
grant execute on function public.radarrisas_set_automatic_publishing_config_v1(text,boolean,text,jsonb) to authenticated;
commit;
