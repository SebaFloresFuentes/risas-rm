-- CONCILIACIÓN DEL HISTORIAL DE STAGING para 202612200002. NO ejecuta la migración ni repite el relleno.
-- Ejecutar SOLO en un entorno donde el borrador D5-sync/E0.2 ya está instalado (staging) y SOLO con autorización
-- expresa del propietario. Una transacción: recalcula la huella de los objetos, la compara con la esperada
-- (instalación nueva de la migración == staging real leído el 2026-12-19) y registra la versión; si algo difiere,
-- ABORTA sin cambiar nada. Huella esperada: 3d60a6666e5efcdedecae3124b07c65e
-- Nota: no registra 20261213013840 ni 202612080101 (versiones fuera de la cadena del repositorio; ver PROCEDIMIENTO.md).
begin;
set local lock_timeout = '5s';
do $$
declare v_fp text; v_syncs bigint;
begin
  if to_regclass('supabase_migrations.schema_migrations') is null then raise exception 'No existe supabase_migrations.schema_migrations' using errcode = '55000'; end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version = '202612200002') then
    raise exception 'La versión 202612200002 ya está registrada: nada que hacer' using errcode = '55000';
  end if;
  with fp as (
select kind || '|' || name || '|' || h as line from (
  select 'function' kind, p.oid::regprocedure::text name,
         md5(pg_get_functiondef(p.oid) || '|' || p.prosecdef::text || '|' || coalesce(p.proconfig::text, '') || '|' || coalesce(p.proacl::text, '') || '|' || pg_get_userbyid(p.proowner)) h
    from pg_proc p where p.pronamespace = 'private'::regnamespace
     and p.proname in ('radarrisas_identity_syncs_immutable_v1','radarrisas_apply_identity_sync_v1','radarrisas_withdraw_identity_sync_v1','radarrisas_identity_links_sync_trigger_v1','radarrisas_evidence_link_identity_guard_v1','radarrisas_backfill_identity_columns_v1','radarrisas_rollback_identity_sync_v1')
  union all
  select 'trigger', t.tgrelid::regclass::text || '.' || t.tgname, md5(pg_get_triggerdef(t.oid) || '|' || t.tgenabled::text)
    from pg_trigger t where not t.tgisinternal
     and t.tgname in ('event_candidate_identity_links_sync_ins','event_candidate_identity_links_sync_rev','event_evidence_links_identity_guard','event_candidate_identity_syncs_immutable')
  union all
  select 'column', a.attname, md5(format_type(a.atttypid, a.atttypmod) || '|' || a.attnotnull::text || '|' || coalesce(pg_get_expr(d.adbin, d.adrelid), ''))
    from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
   where a.attrelid = to_regclass('public.event_candidate_identity_syncs') and a.attnum > 0 and not a.attisdropped
  union all
  select 'constraint', c.conname, md5(pg_get_constraintdef(c.oid)) from pg_constraint c where c.conrelid = to_regclass('public.event_candidate_identity_syncs')
  union all
  select 'index', i.indexname, md5(i.indexdef) from pg_indexes i where i.schemaname = 'public' and i.tablename = 'event_candidate_identity_syncs'
  union all
  select 'policy', p.policyname, md5(p.roles::text || '|' || p.cmd || '|' || coalesce(p.qual, '') || '|' || coalesce(p.with_check, '')) from pg_policies p where p.schemaname = 'public' and p.tablename = 'event_candidate_identity_syncs'
  union all
  select 'table', c.relname, md5(c.relrowsecurity::text || '|' || coalesce(c.relacl::text, '') || '|' || pg_get_userbyid(c.relowner)) from pg_class c where c.oid = to_regclass('public.event_candidate_identity_syncs')

) q
  )
  select md5(string_agg(line, E'\n' order by line collate "C")), count(*) into v_fp, v_syncs from fp;
  if v_syncs <> 36 or v_fp <> '3d60a6666e5efcdedecae3124b07c65e' then
    raise exception 'Los objetos instalados difieren de la definición esperada (% líneas, huella %). No se registra nada.', v_syncs, v_fp using errcode = '22023';
  end if;
  -- Estado de datos coherente con un relleno ya realizado: ninguna sincronización pendiente de aplicar.
  if (select (private.radarrisas_backfill_identity_columns_v1(false)->>'eligible')::int) <> 0 then
    raise exception 'Hay vínculos elegibles sin sincronizar: no corresponde registrar la migración (requiere análisis)' using errcode = '22023';
  end if;
  insert into supabase_migrations.schema_migrations (version, name) values ('202612200002', 'identity_sync_d5_e02');
end $$;
commit;
