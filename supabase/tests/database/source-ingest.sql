begin;
set local role radarrisas_automation;
select set_config('request.jwt.claims', '{"role":"radarrisas_automation"}', true);
do $$ declare
  p jsonb := '{"source_namespace":"ticketealo","source_id":"record-a","source_id_verified":true,"original_title":"Comedia A","region_status":"rm","source_url":"https://example.com/shared","ticket_url":"https://example.com/shared","event_date":"2028-12-11","event_time":"20:00","ticket_provider":"Ticketealo"}'::jsonb;
  a jsonb; b jsonb; c jsonb;
begin
  a := public.radarrisas_ingest_source_candidate_v1(p,true);
  if a->>'status' <> 'inserted' then raise exception 'Primera inserción: %', a; end if;
  b := public.radarrisas_ingest_source_candidate_v1(p || '{"original_title":"Título modificado","price_from":7000}'::jsonb,true);
  if b->>'status' <> 'existing_candidate' or a->>'id' <> b->>'id' then raise exception 'Reingesta no idempotente'; end if;
  c := public.radarrisas_ingest_source_candidate_v1(p || '{"source_id":"record-b","original_title":"Comedia B"}'::jsonb,true);
  if c->>'status' <> 'inserted' or c->>'id' = a->>'id' then raise exception 'URL compartida no admitió otra identidad: %', c; end if;
  c := public.radarrisas_ingest_source_candidate_v1(p || '{"event_date":"2029-12-11"}'::jsonb,true);
  if c->>'status' <> 'inserted' then raise exception 'URL reutilizada no llegó a revisión: %', c; end if;
  c := public.radarrisas_ingest_source_candidate_v1(p || '{"source_id":"record-partial","event_time":null,"source_url":"https://example.com/partial","ticket_url":"https://example.com/partial"}'::jsonb,true);
  if c->>'status' <> 'inserted' then raise exception 'No se guardó ficha de origen incompleta'; end if;
  p := p || '{"source_id":"record-partial","source_url":"https://example.com/partial","ticket_url":"https://example.com/partial","idempotency_key":"partial-review"}'::jsonb;
  if public.radarrisas_classify_candidate_history_v3(p)->>'status' <> 'incomplete_source_record' then raise exception 'La ficha incompleta no se mandó a revisión'; end if;
  if public.radarrisas_ingest_source_candidate_v1(p,true)->>'status' <> 'history_review_required' then raise exception 'Se duplicó automáticamente una ficha incompleta'; end if;
  if public.radarrisas_queue_weak_identity_v1(p,true)->>'status' <> 'queued_review' then raise exception 'No se encoló la actualización ambigua'; end if;
end $$;
reset role;
update public.event_candidates set event_date='2028-12-13', event_time='21:00', venue='Corrección administrativa'
where source_namespace='ticketealo' and source_record_id='record-a' and source_event_date='2028-12-11';
set local role radarrisas_automation;
do $$ declare p jsonb := '{"source_namespace":"ticketealo","source_id":"record-a","source_id_verified":true,"original_title":"Comedia A","region_status":"rm","source_url":"https://example.com/shared","ticket_url":"https://example.com/shared","event_date":"2028-12-11","event_time":"20:00","ticket_provider":"Ticketealo"}'::jsonb; r jsonb; begin
  if public.radarrisas_classify_candidate_history_v3(p)->>'status' <> 'same_source_record' then raise exception 'La corrección editorial alteró la identidad original'; end if;
  r:=public.radarrisas_ingest_source_candidate_v1(p,true);
  if r->>'status' <> 'existing_candidate' then raise exception 'La corrección editorial creó una ficha nueva'; end if;
end $$;
reset role;
do $$ begin
  if (select count(*) from public.event_candidates where source_namespace='ticketealo' and source_record_id='record-a') <> 2 then raise exception 'Número de funciones incorrecto'; end if;
  if exists (select 1 from public.event_candidates where source_record_id='record-a' and price_from is not null) then raise exception 'Reingesta sobrescribió corrección'; end if;
  if not exists (select 1 from public.event_candidates where source_record_id='record-a' and event_date='2028-12-13' and event_time='21:00' and venue='Corrección administrativa') then raise exception 'No se conservó la corrección administrativa'; end if;
  if not exists (select 1 from public.event_candidates where source_record_id='record-b' and editorial_notes like '%Posible coincidencia%') then raise exception 'Falta advertencia editorial'; end if;
  if (select count(*) from public.event_candidates where source_record_id='record-partial') <> 1 then raise exception 'Ficha incompleta duplicada'; end if;
end $$;
rollback;
