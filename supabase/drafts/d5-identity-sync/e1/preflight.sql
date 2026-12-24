-- E1 / preflight de SOLO LECTURA (staging). Salida: clave|valor. No crea nada, no persiste nada.
-- Simula apply=false: clasifica cada vínculo activo con la misma lógica del backfill.
begin read only;
select 'project_note|ejecutar solo contra stckxqupsgcaifpwpshv (verificar la URL antes)';
select 'engine|'||mode||'|'||enabled||'|'||authorized_sources::text from public.automatic_publishing_config;
select 'b3_triggers|'||string_agg(tgname||':'||tgenabled::text, ',' order by tgname) from pg_trigger where tgname in ('radarrisas_b3_guard_candidate_approval','radarrisas_b3_guard_event_insert') and not tgisinternal;
select 'b3_defs_md5|'||string_agg(p.proname||':'||md5(pg_get_functiondef(p.oid)), ',' order by p.proname) from pg_proc p where p.proname in ('radarrisas_b3_guard_candidate_approval','radarrisas_b3_guard_event_insert');
select 'd5_present|'||(to_regclass('public.event_candidate_identity_links') is not null)::text||'|v2:'||(to_regprocedure('public.radarrisas_ingest_source_candidate_v2(jsonb,boolean)') is not null)::text;
select 'sync_absent|'||(to_regclass('public.event_candidate_identity_syncs') is null)::text;
with scan as (
  select l.id link_id, case
      when c.review_status <> 'pending' or c.published_event_id is not null then 'not_pending'
      when (c.source_namespace, c.source_record_id, c.source_event_date, c.source_event_time) is not distinct from (l.source_namespace, l.source_record_id, l.source_event_date, l.source_event_time) then 'already_synced'
      when c.source_namespace is not null or c.source_record_id is not null or c.source_event_date is not null or c.source_event_time is not null then 'anomaly_other_identity'
      when (select count(*) from public.event_candidate_identity_links o where o.candidate_id = c.id and o.revoked_at is null) > 1 then 'anomaly_multiple_links'
      when c.event_date is distinct from l.source_event_date or c.event_time is distinct from l.source_event_time then 'anomaly_performance_differs'
      when exists (select 1 from public.event_candidates x where x.id <> c.id and x.source_namespace = l.source_namespace and x.source_record_id = l.source_record_id and x.event_date is not distinct from c.event_date and x.event_time is not distinct from c.event_time) then 'anomaly_collision'
      when (select count(*) from public.event_candidate_identity_links o where o.revoked_at is null and o.source_namespace = l.source_namespace and o.source_record_id = l.source_record_id and o.candidate_id in (select c2.id from public.event_candidates c2 where c2.event_date is not distinct from c.event_date and c2.event_time is not distinct from c.event_time)) > 1 then 'anomaly_collision'
      else 'eligible' end class
  from public.event_candidate_identity_links l join public.event_candidates c on c.id = l.candidate_id where l.revoked_at is null)
select 'scan|'||class||'|'||count(*) from scan group by class order by class;
select 'links_total|'||count(*)||'|revoked:'||count(*) filter (where revoked_at is not null) from public.event_candidate_identity_links;
select 'links_with_evidence|'||count(*) from public.event_candidates c join public.event_candidate_identity_links l on l.candidate_id=c.id where exists (select 1 from public.event_evidence_links el where el.candidate_id=c.id);
select 'candidates_by_status|'||review_status||'|'||count(*) from public.event_candidates group by review_status order by 1;
select 'candidates_with_identity|'||count(*) from public.event_candidates where source_record_id is not null;
select 'legacy_twins|'||count(*) from public.event_candidate_identity_links l join public.event_candidates c on c.id=l.candidate_id where exists (select 1 from public.event_candidates x where x.id<>c.id and x.ticket_url=c.ticket_url and x.event_date=c.event_date and x.event_time=c.event_time);
select 'decisions|'||count(*) from public.automatic_publishing_decisions;
select 'events|'||count(*) from public.events;
select 'fp_candidates_nonidentity|'||md5(string_agg(id::text||md5((to_jsonb(c)-'source_namespace'-'source_record_id'-'source_event_date'-'source_event_time')::text),'|' order by id)) from public.event_candidates c;
select 'fp_links|'||md5(string_agg(to_jsonb(l)::text,'|' order by id)) from public.event_candidate_identity_links l;
select 'fp_identity_columns|'||md5(string_agg(id::text||':'||coalesce(source_namespace,'-')||'|'||coalesce(source_record_id,'-')||'|'||coalesce(source_event_date::text,'-')||'|'||coalesce(source_event_time::text,'-'),',' order by id)) from public.event_candidates;
select 'fp_schema_security|'||md5(string_agg(x,'|' order by x)) from (
  select 'proc:'||p.oid::regprocedure::text||':'||coalesce(p.proacl::text,'')||':'||p.prosecdef::text||':'||coalesce(p.proconfig::text,'') x from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') and p.proname !~ '(identity_sync|sync_trigger|backfill_identity|rollback_identity|identity_syncs|evidence_link_identity_guard)'
  union all select 'rel:'||c.oid::regclass::text||':'||coalesce(c.relacl::text,'')||':'||c.relrowsecurity::text from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','private') and c.relkind='r' and c.relname<>'event_candidate_identity_syncs'
  union all select 'pol:'||schemaname||'.'||tablename||'.'||policyname||':'||coalesce(roles::text,'')||':'||coalesce(qual,'')||':'||coalesce(with_check,'') from pg_policies where tablename<>'event_candidate_identity_syncs'
  union all select 'trg:'||tgrelid::regclass::text||':'||tgname||':'||tgenabled::text from pg_trigger where not tgisinternal and tgname !~ 'identity_(links_sync|syncs)|event_evidence_links_identity_guard'
  union all select 'con:'||conrelid::regclass::text||':'||conname||':'||pg_get_constraintdef(oid) from pg_constraint where connamespace='public'::regnamespace and conrelid::regclass::text<>'event_candidate_identity_syncs'
  union all select 'idx:'||indexname||':'||indexdef from pg_indexes where schemaname='public' and tablename<>'event_candidate_identity_syncs') q;
rollback;
