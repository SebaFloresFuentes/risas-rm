-- Reversión de D5-sync (BORRADOR). Conserva el registro de sincronizaciones.
-- 1) deja de sincronizar; 2) retira la identidad solo donde sigue intacta y la
-- candidata está pendiente y sin evidencias asociadas; 3) no toca candidatas decididas,
-- con evidencias ni cambios posteriores (se informan como kept / kept_with_evidence).
begin;
set local lock_timeout = '5s';
drop trigger if exists event_candidate_identity_links_sync_ins on public.event_candidate_identity_links;
drop trigger if exists event_candidate_identity_links_sync_rev on public.event_candidate_identity_links;
drop trigger if exists event_evidence_links_identity_guard on public.event_evidence_links;
do $$ declare r jsonb; begin
  r := private.radarrisas_rollback_identity_sync_v1('Reversión de D5-sync');
  raise notice 'D5-sync rollback: %', r;
end $$;
-- Las funciones y la tabla event_candidate_identity_syncs se conservan como evidencia.
commit;
