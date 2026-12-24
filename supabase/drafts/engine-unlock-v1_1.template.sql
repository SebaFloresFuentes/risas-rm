-- PLANTILLA de desbloqueo v1.1. NO es una migración activa (está en drafts/).
-- Uso: copiar a supabase/migrations/<versión>_engine_unlock_v1_1.sql solo con
-- autorización expresa del propietario y siguiendo docs/desbloqueo-motor-v1_1.md.
begin;
do $$
begin
  if not exists (select 1 from private.radarrisas_engine_lock_v1 where singleton and not released) then
    raise exception 'unlock v1.1: el cerrojo no está cerrado';
  end if;
  if not exists (select 1 from public.automatic_publishing_config where singleton and mode = 'MANUAL' and enabled = false and authorized_sources = '{}'::jsonb) then
    raise exception 'unlock v1.1: la configuración debe estar en MANUAL|false|{} antes de abrir';
  end if;
end $$;
update private.radarrisas_engine_lock_v1
   set released = true, release_ref = '<REFERENCIA v1_1-unlock-AAAAMMDD-N>', released_at = now()
 where singleton;
commit;
-- Reversión (volver a cerrar): update private.radarrisas_engine_lock_v1 set released=false, release_ref=null, released_at=null where singleton;
