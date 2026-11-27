begin;
insert into public.admin_users(user_id) values ('77777777-7777-4777-8777-777777777777');
insert into public.event_candidates(id, comedian, show, event_date, event_time, venue, comuna, source_url, ticket_url, editorial_notes, source_namespace, source_record_id)
values
 ('77777777-0000-4000-8000-000000000001', 'Artista Guardia', 'Show Guardia', '2028-12-11', '20:00', 'Sala Guardia', 'San Miguel', 'https://example.com/guardia1', 'https://example.com/guardia1', null, null, null),
 ('77777777-0000-4000-8000-000000000002', 'ARTISTA GUARDIA', 'SHOW GUARDIA', '2028-12-11', '20:00', 'Sala Guardia', 'San Miguel', 'https://example.com/guardia2', 'https://example.com/guardia2', null, null, null),
 ('77777777-0000-4000-8000-000000000003', 'Artista Guardia', 'Otro show', '2028-12-11', '22:00', 'Sala Guardia', 'San Miguel', 'https://example.com/guardia3', 'https://example.com/guardia3', null, null, null),
 ('77777777-0000-4000-8000-000000000004', 'Artista Guardia', 'Posible show', '2028-12-11', '20:00', 'Otra sala', 'San Miguel', 'https://example.com/guardia4', 'https://example.com/guardia4', 'Posible duplicado; año inferido', null, null),
 ('77777777-0000-4000-8000-000000000005', 'Otra Persona', 'Otra función', '2028-12-11', '20:00', 'Otra sala', 'San Miguel', 'https://example.com/guardia5', 'https://example.com/guardia1', null, 'fixture', 'five');
select set_config('request.jwt.claims', '{"sub":"77777777-7777-4777-8777-777777777777","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  begin
    perform public.publish_event_candidate('77777777-0000-4000-8000-000000000001');
    raise exception 'Faltó revisión explícita';
  exception when raise_exception then
    if sqlerrm not like 'Posible duplicado:%' then raise; end if;
  end;
  perform public.publish_event_candidate_reviewed_v1('77777777-0000-4000-8000-000000000001', true);
  perform public.publish_event_candidate('77777777-0000-4000-8000-000000000005');
  begin
    perform public.publish_event_candidate_reviewed_v1('77777777-0000-4000-8000-000000000002', true);
    raise exception 'Se permitió un duplicado confirmado';
  exception when raise_exception then
    if sqlerrm not like '%ya existe%' then raise; end if;
  end;
  perform public.publish_event_candidate('77777777-0000-4000-8000-000000000003');
  begin
    perform public.publish_event_candidate_reviewed_v1('77777777-0000-4000-8000-000000000004', false);
    raise exception 'Se permitió una coincidencia ambigua sin revisión';
  exception when raise_exception then
    if sqlerrm not like 'Posible duplicado:%' then raise; end if;
  end;
  perform public.publish_event_candidate_reviewed_v1('77777777-0000-4000-8000-000000000004', true);
end $$;
rollback;
