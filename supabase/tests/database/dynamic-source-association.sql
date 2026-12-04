begin;
insert into auth.users(id,email) values('77777777-0000-4000-8000-000000000099','pipeline-association@example.invalid');
insert into private.radarrisas_automation_principals(user_id,label,enabled) values('77777777-0000-4000-8000-000000000099','local synthetic',true);
insert into public.event_candidates(id,review_status,ticket_provider,source_namespace,source_record_id,source_event_date,source_event_time,source_url,editorial_notes)
values('77777777-0000-4000-8000-000000000090','pending','Palermo Teatro Bar','palermo','source-1','2029-12-11','20:00','https://example.com/link-test','corrección editorial');
insert into public.event_candidates(id,review_status,ticket_provider,source_namespace,source_record_id,source_event_date,source_event_time,source_url)
values('77777777-0000-4000-8000-000000000091','pending','Palermo Teatro Bar','other-namespace','source-1','2029-12-11','20:00','https://example.com/other-link');
set local role radarrisas_automation;
select set_config('request.jwt.claims','{"sub":"77777777-0000-4000-8000-000000000099","role":"radarrisas_automation"}',true);
do $$ declare o uuid; a jsonb; b jsonb; r uuid:='77777777-0000-4000-8000-000000000003'; begin
 o := (public.radarrisas_record_event_evidence_v1(jsonb_build_object('run_id',r,'observed_at',now(),'extractor_version','v1','source','Palermo Teatro Bar','source_record_id','source-1','origin_key','origin:v1:'||repeat('b',64),'performance_key','performance:v1:'||encode(sha256(convert_to('["2029-12-11","20:00"]','UTF8')),'hex'),'source_url','https://example.com/link-test','normalized_date','2029-12-11','normalized_time','20:00','date_status','confirmed','evidence',jsonb_build_object('fields','{}'::jsonb,'conflicts','[]'::jsonb)))->>'id')::uuid;
 if public.radarrisas_resolve_source_observation_v1(gen_random_uuid(),o)->>'status'<>'not_found' then raise exception 'Ejecución equivocada'; end if;
 if public.radarrisas_resolve_source_observation_v1(r,o)->>'status'<>'ambiguous' then raise exception 'Ambigüedad aceptada'; end if;
 perform set_config('test.dynamic_observation',o::text,true);
end $$;
reset role;
update public.event_candidates set review_status='rejected' where id='77777777-0000-4000-8000-000000000091';
set local role radarrisas_automation;
do $$ declare a jsonb; b jsonb; o uuid:=current_setting('test.dynamic_observation')::uuid; r uuid:='77777777-0000-4000-8000-000000000003'; begin
 a:=public.radarrisas_resolve_source_observation_v1(r,o); b:=public.radarrisas_resolve_source_observation_v1(r,o);
 if a->>'status'<>'inserted' or b->>'status'<>'existing' or a->>'candidate_id'<>'77777777-0000-4000-8000-000000000090' then raise exception 'Resolución no idempotente'; end if;
end $$;
reset role;
do $$ begin
 if has_function_privilege('anon','public.radarrisas_resolve_source_observation_v1(uuid,uuid)','execute') or has_function_privilege('radarrisas_verifier','public.radarrisas_resolve_source_observation_v1(uuid,uuid)','execute') then raise exception 'Permisos excesivos'; end if;
 if (select editorial_notes from public.event_candidates where id='77777777-0000-4000-8000-000000000090')<>'corrección editorial' then raise exception 'Se alteró edición'; end if;
end $$;
rollback;
