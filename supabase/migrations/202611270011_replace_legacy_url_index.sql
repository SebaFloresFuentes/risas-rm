-- Se mantiene la protección heredada mediante trigger serializado y el índice
-- único por origen/función; las observaciones débiles tienen revisión manual.
begin;
do $$ begin
  if not exists (select 1 from pg_indexes where schemaname='public' and indexname='event_candidates_unique_ticket_datetime_idx')
    or not exists (select 1 from pg_index i join pg_class c on c.oid=i.indexrelid join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relname='event_candidates_source_record_performance_idx' and i.indisunique and i.indisvalid)
    or not exists (select 1 from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relname='event_candidates' and t.tgname='event_candidates_guard_legacy_url' and not t.tgisinternal and t.tgenabled <> 'D')
    or to_regprocedure('public.radarrisas_queue_weak_identity_v1(jsonb,boolean)') is null then
    raise exception 'Faltan protecciones previas: no se sustituye el índice heredado';
  end if;
end $$;
drop index public.event_candidates_unique_ticket_datetime_idx;
commit;
