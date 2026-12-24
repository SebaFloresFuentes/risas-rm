begin;
insert into public.event_candidates(id,review_status,ticket_provider,source_namespace,source_record_id,source_event_date,source_event_time,source_url,editorial_notes)
values('77777777-0000-4000-8000-000000000090','pending','Palermo Teatro Bar','palermo','source-1','2029-12-11','20:00','https://example.com/link-test','corrección editorial');
set local role radarrisas_automation;
select set_config('request.jwt.claims','{"role":"radarrisas_automation"}',true);
do $$ declare o uuid; a jsonb; b jsonb; begin
  -- Read via the known ID returned by a fresh, identical synthetic observation.
  o := (public.radarrisas_record_event_evidence_v1(jsonb_build_object('run_id','77777777-0000-4000-8000-000000000003','observed_at',now(),'extractor_version','v1','source','Palermo Teatro Bar','source_record_id','source-1','origin_key','origin:v1:'||repeat('b',64),'source_url','https://example.com/link-test','normalized_date','2029-12-11','normalized_time','20:00','date_status','confirmed','evidence',jsonb_build_object('fields','{}'::jsonb,'conflicts','[]'::jsonb)))->>'id')::uuid;
  a := public.radarrisas_link_source_observation_v1(o,'77777777-0000-4000-8000-000000000090');
  b := public.radarrisas_link_source_observation_v1(o,'77777777-0000-4000-8000-000000000090');
  if a->>'status'<>'inserted' or b->>'status'<>'existing' then raise exception 'Asociación no idempotente'; end if;
  begin perform public.radarrisas_link_source_observation_v1(o,'77777777-0000-4000-8000-000000000091'); raise exception 'Se admitió asociación no válida'; exception when invalid_parameter_value then null; end;
end $$;
reset role;
do $$ begin
  if has_function_privilege('anon','public.radarrisas_link_source_observation_v1(uuid,uuid)','EXECUTE') or has_function_privilege('authenticated','public.radarrisas_link_source_observation_v1(uuid,uuid)','EXECUTE') then raise exception 'Permiso indebido'; end if;
  if (select editorial_notes from public.event_candidates where id='77777777-0000-4000-8000-000000000090') <> 'corrección editorial' then raise exception 'Se sobrescribió corrección'; end if;
end $$;
rollback;
