-- Reversión de 202612200002 (D5-sync + E0.2). Conserva el registro de sincronizaciones y las funciones como evidencia.
-- 1) deja de sincronizar y retira la protección de revocación; 2) retira la identidad solo donde sigue intacta,
-- la candidata está pendiente y no tiene evidencias asociadas; 3) no toca candidatas decididas, con evidencias
-- ni con cambios posteriores (se informan como kept / kept_with_evidence). Informa, no borra.
-- ATENCIÓN: sin la protección E0.2 una revocación de vínculo deja de bloquearse; úsese solo como paso de recuperación.
-- Si el motor llegara a habilitarse (no ocurre en v1.0) esta reversión no debe ejecutarse.
begin;
set local lock_timeout = '5s';
do $$ begin
  if to_regclass('public.event_candidate_identity_syncs') is null or to_regprocedure('private.radarrisas_rollback_identity_sync_v1(text)') is null then
    raise exception 'D5-sync no está instalada: nada que revertir' using errcode = '55000';
  end if;
end $$;
lock table public.event_candidate_identity_links, public.event_candidates in share row exclusive mode;
drop trigger if exists event_candidate_identity_links_sync_ins on public.event_candidate_identity_links;
drop trigger if exists event_candidate_identity_links_sync_rev on public.event_candidate_identity_links;
drop trigger if exists event_evidence_links_identity_guard on public.event_evidence_links;
do $$ declare r jsonb; begin
  r := private.radarrisas_rollback_identity_sync_v1('Reversión de 202612200002');
  raise notice 'D5-sync rollback: %', r;
end $$;
commit;
