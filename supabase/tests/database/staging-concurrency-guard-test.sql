-- Local-only guard verification; fixture changes roll back.
begin;
insert into public.event_candidates(id,comedian,show,event_date,event_time,venue,comuna,ticket_provider,ticket_url,source_url,source_namespace,source_record_id,editorial_notes)
values
 ('bbbbbbbb-0000-4000-8000-000000000001','QA Guard','QA Guard Show','2030-01-01','20:00','Palermo Teatro Bar','Providencia','Ticketplus','https://ticketplus.cl/events/qa-sandbox-guard','https://ticketplus.cl/events/qa-sandbox-guard','ticketplus','qa-sandbox-guard','SYNTHETIC STAGING FIXTURE — NEVER TRANSFER TO PRODUCTION'),
 ('bbbbbbbb-0000-4000-8000-000000000002','QA Outside','QA Outside Show','2030-01-02','20:00','Palermo Teatro Bar','Providencia','Ticketplus','https://ticketplus.cl/events/qa-outside','https://ticketplus.cl/events/qa-outside','ticketplus','qa-outside','unrelated test record');
insert into private.radarrisas_b3_synthetic_allowlist values('bbbbbbbb-0000-4000-8000-000000000001','qa-sandbox-guard','https://ticketplus.cl/events/qa-sandbox-guard');
do $$ begin
 begin
  insert into public.events(slug,comedian,show,event_date,event_time,venue,comuna,ticket_provider,ticket_url,verified) values('outside','QA Outside','QA Outside Show','2030-01-02','20:00','Palermo Teatro Bar','Providencia','Ticketplus','https://ticketplus.cl/events/qa-outside',true);
  raise exception 'Guard did not reject unrelated event';
 exception when insufficient_privilege then null; end;
 begin
  update public.event_candidates set review_status='approved' where id='bbbbbbbb-0000-4000-8000-000000000002';
  raise exception 'Guard did not reject unrelated approval';
 exception when insufficient_privilege then null; end;
 if has_table_privilege('radarrisas_verifier','private.radarrisas_b3_synthetic_allowlist','INSERT') or has_function_privilege('authenticated','private.radarrisas_b3_guard_event_insert()','EXECUTE') then raise exception 'Guard privilege leak';end if;
end $$;
insert into public.events(slug,comedian,show,event_date,event_time,venue,comuna,ticket_provider,ticket_url,verified) values('published-bbbbbbbb000040008000000000000001','QA Guard','QA Guard Show','2030-01-01','20:00','Palermo Teatro Bar','Providencia','Ticketplus','https://ticketplus.cl/events/qa-sandbox-guard',true);
update public.event_candidates set review_status='approved' where id='bbbbbbbb-0000-4000-8000-000000000001';
rollback;
