-- La fecha editorial puede corregirse; la identidad conserva la fecha de origen.
begin;
alter table public.event_candidates
  add column source_event_date date,
  add column source_event_time time;
update public.event_candidates set source_event_date=event_date, source_event_time=event_time
where source_namespace is not null and source_record_id is not null;
alter table public.event_candidates add constraint event_candidates_source_performance_check
  check (source_namespace is not null or (source_event_date is null and source_event_time is null));
-- La protección nueva se crea y valida antes de retirar el índice anterior.
create unique index event_candidates_source_record_performance_v2_idx
  on public.event_candidates(source_namespace, source_record_id, source_event_date, source_event_time)
  nulls not distinct where source_namespace is not null and source_record_id is not null;
drop index public.event_candidates_source_record_performance_idx;
alter index public.event_candidates_source_record_performance_v2_idx rename to event_candidates_source_record_performance_idx;
commit;
