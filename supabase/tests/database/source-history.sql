begin;
insert into public.event_candidates(source_namespace,source_record_id,event_date,event_time,source_event_date,source_event_time,source_url,ticket_url,review_status)
values ('ticketealo','qa-old','2028-12-11','20:00','2028-12-11','20:00','https://example.com/source-history','https://example.com/source-history','approved');
insert into public.event_candidates(source_namespace,source_record_id,event_date,event_time,source_event_date,source_event_time,source_url,ticket_url,review_status)
values ('ticketealo','qa-rejected','2028-12-11','20:00','2028-12-11','20:00','https://example.com/source-rejected','https://example.com/source-rejected','rejected');
insert into public.events(id,comedian,show,event_date,event_time,venue,comuna,ticket_url,slug,verified)
values ('77777777-0000-4000-8000-000000000099','Artista Inferido','Show QA','2028-12-15','20:00','Sala QA','San Miguel','https://example.com/inferred-event','staging-inferred-event',true);
insert into public.events(id,comedian,show,event_date,event_time,venue,comuna,ticket_url,slug,verified)
values ('77777777-0000-4000-8000-000000000098','Artista Confirmado','Show QA','2028-12-16','20:00','Sala QA','San Miguel','https://example.com/confirmed-event','staging-confirmed-event',true);
insert into public.event_candidates(comedian,show,event_date,event_time,venue,source_url,ticket_url,review_status,published_event_id,editorial_notes)
values ('Artista Inferido','Show QA','2028-12-15','20:00','Sala QA','https://example.com/inferred-event','https://example.com/inferred-event','approved','77777777-0000-4000-8000-000000000099','año inferido');
set local role radarrisas_automation;
select set_config('request.jwt.claims', '{"role":"radarrisas_automation"}', true);
do $$ declare p jsonb := '{"source_namespace":"ticketealo","source_id":"qa-old","source_id_verified":true,"source_url":"https://example.com/source-history","event_date":"2028-12-11","event_time":"20:00"}'::jsonb; begin
  if public.radarrisas_classify_candidate_history_v3(p)->>'status' <> 'same_source_record' then raise exception 'No identificó registro original'; end if;
  if public.radarrisas_classify_candidate_history_v3(p || '{"source_id":"qa-other"}'::jsonb)->>'status' <> 'shared_url' then raise exception 'URL compartida no llegó a revisión'; end if;
  if public.radarrisas_classify_candidate_history_v3(p || '{"event_date":"2029-12-11"}'::jsonb)->>'status' <> 'possible_match' then raise exception 'URL reutilizada en otro año'; end if;
  if public.radarrisas_classify_candidate_history_v3(p || '{"source_id":"qa-new-year","event_date":"2029-12-11"}'::jsonb)->>'status' <> 'reused_url' then raise exception 'No se distinguió URL reutilizada'; end if;
  if public.radarrisas_classify_candidate_history_v3(p - 'source_id' - 'source_id_verified')->>'status' <> 'approved_or_review' then raise exception 'Identidad desconocida debilitó protección histórica'; end if;
  if public.radarrisas_classify_candidate_history_v3(p || '{"source_id":"qa-rejected","source_url":"https://example.com/source-rejected"}'::jsonb)->>'status' <> 'historical_confirmed' then raise exception 'Registro rechazado volvió a aparecer'; end if;
  if public.radarrisas_classify_candidate_history_v3(p || '{"source_id":"qa-new","source_url":"https://example.com/new-inferred","event_date":"2028-12-15","comedian":"Artista Inferido","show":"Show QA","venue":"Sala QA"}'::jsonb)->>'status' = 'confirmed_performance' then raise exception 'La fecha inferida previa se trató como confirmada'; end if;
  if public.radarrisas_classify_candidate_history_v3(p || '{"source_id":"qa-confirmed","source_url":"https://example.com/new-confirmed","event_date":"2028-12-16","comedian":"Artista Confirmado","show":"Show QA","venue":"Sala QA"}'::jsonb)->>'status' <> 'confirmed_performance' then raise exception 'No se detectó función confirmada'; end if;
end $$;
rollback;
