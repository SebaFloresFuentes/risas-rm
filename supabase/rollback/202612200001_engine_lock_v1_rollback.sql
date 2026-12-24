-- Reversión de 202612200001_engine_lock_v1: retira disparadores, función de
-- estado y registro del cerrojo. No toca la configuración ni su historial.
-- Solo con autorización del propietario: deja de existir el cerrojo en base de datos.
begin;
set local lock_timeout = '5s';
drop trigger if exists radarrisas_engine_lock_config_row_v1 on public.automatic_publishing_config;
drop trigger if exists radarrisas_engine_lock_config_trunc_v1 on public.automatic_publishing_config;
drop trigger if exists radarrisas_engine_lock_history_row_v1 on public.automatic_publishing_config_history;
drop trigger if exists radarrisas_engine_lock_history_trunc_v1 on public.automatic_publishing_config_history;
drop function if exists public.radarrisas_engine_lock_status_v1();
drop table if exists private.radarrisas_engine_lock_v1;  -- elimina sus propios disparadores
drop function if exists private.radarrisas_engine_lock_guard_v1();
commit;
