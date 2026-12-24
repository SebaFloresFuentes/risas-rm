-- SOLO LECTURA. Huella de los objetos de 202612200002 (D5-sync + E0.2) para comparar un entorno con una
-- instalación nueva de la migración. Una fila por objeto: tipo|nombre|md5. No usa tablas de datos.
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
) q order by 1;
