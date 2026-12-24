begin;
-- El fixture mínimo no incluye el índice heredado; reproducirlo aquí.
create unique index event_candidates_unique_ticket_datetime_idx
  on public.event_candidates (lower(rtrim(split_part(btrim(ticket_url),'?',1),'/')), event_date, event_time)
  where ticket_url is not null and btrim(ticket_url) <> '' and event_date is not null and event_time is not null;
insert into public.event_candidates(source_namespace,source_record_id,event_date,event_time,source_event_date,source_event_time,source_url,ticket_url)
values ('ticketealo','fixture-a','2028-12-11','20:00','2028-12-11','20:00','https://example.com/source-a','https://example.com/source-a');
do $$ begin
  begin
    insert into public.event_candidates(event_date,event_time,source_url,ticket_url)
    values ('2028-12-11','20:00','https://example.com/legacy','https://example.com/source-a');
    raise exception 'El guardia heredado no bloqueó la URL duplicada';
  exception when unique_violation then
    if sqlerrm not like 'URL y función existente%' then raise; end if;
  end;
  begin
    insert into public.event_candidates(source_namespace,source_record_id,event_date,event_time,source_event_date,source_event_time,source_url,ticket_url)
    values ('ticketealo','fixture-a','2028-12-11','20:00','2028-12-11','20:00','https://example.com/source-b','https://example.com/source-b');
    raise exception 'Índice de origen no bloqueó identidad repetida';
  exception when unique_violation then null;
  end;
end $$;
insert into public.event_candidates(source_namespace,source_record_id,event_date,event_time,source_event_date,source_event_time,source_url,ticket_url)
values ('ticketealo','fixture-b','2028-12-11','20:00','2028-12-11','20:00','https://example.com/source-b','https://example.com/source-b');
insert into public.event_candidates(source_namespace,source_record_id,event_date,event_time,source_event_date,source_event_time,source_url,ticket_url)
values ('ticketealo','fixture-a','2028-12-11','22:00','2028-12-11','22:00','https://example.com/source-c','https://example.com/source-c');
do $$ begin
  if not exists (select 1 from pg_indexes where schemaname='public' and indexname='event_candidates_unique_ticket_datetime_idx') then
    raise exception 'La protección heredada no debe retirarse en esta fase';
  end if;
end $$;
rollback;
