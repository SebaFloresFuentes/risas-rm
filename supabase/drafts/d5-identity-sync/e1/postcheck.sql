-- E1 / comprobaciones posteriores de SOLO LECTURA (staging). Mismas huellas que preflight.sql.
begin read only;
select 'sync_table|'||(to_regclass('public.event_candidate_identity_syncs') is not null)::text;
select 'syncs|'||origin||'|active:'||(rolled_back_at is null)||'|'||count(*) from public.event_candidate_identity_syncs group by origin, (rolled_back_at is null) order by 1;
select 'triggers|'||string_agg(tgname||':'||tgenabled::text, ',' order by tgname) from pg_trigger where tgname like 'event_candidate_identity_links_sync%' or tgname='event_evidence_links_identity_guard' or tgname='event_candidate_identity_syncs_immutable';
select 'synced_equal_link|'||count(*) from public.event_candidates c join public.event_candidate_identity_links l on l.candidate_id=c.id where l.revoked_at is null and (c.source_namespace,c.source_record_id,c.source_event_date,c.source_event_time) is not distinct from (l.source_namespace,l.source_record_id,l.source_event_date,l.source_event_time);
select 'decided_with_new_identity|'||count(*) from public.event_candidate_identity_syncs s join public.event_candidates c on c.id=s.candidate_id where c.review_status<>'pending' or c.published_event_id is not null;
select 'duplicate_identities|'||count(*) from (select source_namespace,source_record_id,source_event_date,source_event_time from public.event_candidates where source_record_id is not null group by 1,2,3,4 having count(*)>1) d;
select 'new_functions_exec_grants|'||count(*) from pg_proc p, unnest(array['anon','authenticated','service_role','radarrisas_automation','radarrisas_verifier']) r where p.proname ~ '(apply_identity_sync|withdraw_identity_sync|identity_links_sync_trigger|backfill_identity_columns|rollback_identity_sync|evidence_link_identity_guard)' and has_function_privilege(r, p.oid, 'execute');
select 'new_functions_secdef_searchpath|'||count(*) from pg_proc p where p.proname ~ '(apply_identity_sync|withdraw_identity_sync|identity_links_sync_trigger|backfill_identity_columns|rollback_identity_sync|evidence_link_identity_guard)' and p.prosecdef and p.proconfig @> array['search_path=""'];
select 'engine|'||mode||'|'||enabled||'|'||authorized_sources::text from public.automatic_publishing_config;
select 'b3_defs_md5|'||string_agg(p.proname||':'||md5(pg_get_functiondef(p.oid)), ',' order by p.proname) from pg_proc p where p.proname in ('radarrisas_b3_guard_candidate_approval','radarrisas_b3_guard_event_insert');
select 'decisions|'||count(*) from public.automatic_publishing_decisions;
select 'events|'||count(*) from public.events;
select 'candidates_with_identity|'||count(*) from public.event_candidates where source_record_id is not null;
select 'fp_candidates_nonidentity|'||md5(string_agg(id::text||md5((to_jsonb(c)-'source_namespace'-'source_record_id'-'source_event_date'-'source_event_time')::text),'|' order by id)) from public.event_candidates c;
select 'fp_links|'||md5(string_agg(to_jsonb(l)::text,'|' order by id)) from public.event_candidate_identity_links l;
-- fp_schema_security: ejecutar el mismo bloque de preflight.sql y comparar.
select 'revoked_but_identity_kept|'||count(*) from public.event_candidate_identity_syncs where link_revoked_at is not null and rolled_back_at is null;
select 'revoked_links_with_active_sync|'||count(*) from public.event_candidate_identity_links l join public.event_candidate_identity_syncs s on s.link_id=l.id and s.rolled_back_at is null where l.revoked_at is not null;
select 'revocation_guard|'||(select count(*) from pg_trigger where tgname='event_candidate_identity_links_sync_rev' and tgtype & 2 = 2)||'|'||(select count(*) from pg_trigger where tgname='event_evidence_links_identity_guard' and tgtype & 2 = 2);
rollback;
