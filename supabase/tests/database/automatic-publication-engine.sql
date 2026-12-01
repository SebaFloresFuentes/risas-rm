-- Synthetic-only test; transaction rollback prevents persistence.
begin;
insert into auth.users(id,email) values('77777777-0000-4000-8000-000000000088','publisher-fixture@example.com');
insert into private.radarrisas_verifier_principals(user_id,label) values('77777777-0000-4000-8000-000000000088','synthetic');
insert into public.event_candidates(id,comedian,show,event_date,event_time,venue,comuna,ticket_provider,source_url,ticket_url,source_namespace,source_record_id,source_event_date,source_event_time)
values('77777777-0000-4000-8000-000000000087','QA Artista','QA Show',(now() at time zone 'America/Santiago')::date+10,'20:00','Palermo Teatro Bar','Providencia','Ticketplus','https://ticketplus.cl/events/qa','https://ticketplus.cl/events/qa','ticketplus','qa-id',(now() at time zone 'America/Santiago')::date+10,'20:00');
select set_config('request.jwt.claims','{"role":"radarrisas_automation"}',true);
set local role radarrisas_automation;
select set_config('test.auto_observation',(public.radarrisas_record_event_evidence_v1(jsonb_build_object('run_id','77777777-0000-4000-8000-000000000086','observed_at',now(),'extractor_version','test-v1','source','Ticketplus','source_record_id','qa-id','origin_key','origin:v1:'||repeat('f',64),'source_url','https://ticketplus.cl/events/qa','ticket_url','https://ticketplus.cl/events/qa','normalized_date',((now() at time zone 'America/Santiago')::date+10)::text,'normalized_time','20:00','date_status','confirmed','evidence',jsonb_build_object('fields',jsonb_build_object('title',jsonb_build_object('value','QA Show','status','confirmed','provenance','fixture'),'comedy',jsonb_build_object('value','Stand Up','status','confirmed','provenance','fixture'),'venue',jsonb_build_object('value','Palermo Teatro Bar','status','confirmed','provenance','fixture')),'conflicts','[]'::jsonb)))->>'id'),true);
select public.radarrisas_link_source_observation_v1(current_setting('test.auto_observation')::uuid,'77777777-0000-4000-8000-000000000087');
reset role;
select set_config('request.jwt.claims','{"sub":"77777777-0000-4000-8000-000000000088","role":"radarrisas_verifier"}',true);
set local role radarrisas_verifier;
select set_config('test.auto_verification',(public.radarrisas_record_source_verification_v1(jsonb_build_object('observation_id',current_setting('test.auto_observation'),'run_id','77777777-0000-4000-8000-000000000085','checked_at',now(),'requested_url','https://ticketplus.cl/events/qa','fetched_url','https://ticketplus.cl/events/qa','verifier_version','test-v1','result','verified','attributes',jsonb_build_object('title','QA Show','venue','Palermo Teatro Bar','category','Stand Up','commune','Providencia','region','rm','event_date',((now() at time zone 'America/Santiago')::date+10)::text,'event_time','20:00','source_record_id','qa-id'),'conflicts','[]'::jsonb))->>'id'),true);
do $$ declare a jsonb;b jsonb; begin
 begin perform public.radarrisas_record_verified_ticket_link_v1(current_setting('test.auto_verification')::uuid,'https://example.com/other');raise exception 'Enlace manipulado aceptado';exception when invalid_parameter_value then null;end;
 a:=public.radarrisas_record_verified_ticket_link_v1(current_setting('test.auto_verification')::uuid,'https://ticketplus.cl/events/qa');
 b:=public.radarrisas_record_verified_ticket_link_v1(current_setting('test.auto_verification')::uuid,'https://ticketplus.cl/events/qa');
 if a->>'status'<>'inserted' or b->>'status'<>'existing' then raise exception 'Enlace no idempotente';end if;
end $$;
do $$ declare r jsonb; begin
 r:=public.radarrisas_publish_verified_candidate_v1('77777777-0000-4000-8000-000000000087','77777777-0000-4000-8000-000000000084');
 if r->>'status'<>'blocked' then raise exception 'Manual no bloqueó'; end if;
end $$;
reset role;
update public.automatic_publishing_config set mode='HYBRID',enabled=true,authorized_sources='{"Ticketplus":true}'::jsonb;
set local role radarrisas_verifier;
do $$ declare a jsonb;b jsonb; begin
 a:=public.radarrisas_publish_verified_candidate_v1('77777777-0000-4000-8000-000000000087','77777777-0000-4000-8000-000000000083');
 if a->>'status'<>'published' then raise exception 'No se publicó fixture: %',a; end if;
 b:=public.radarrisas_publish_verified_candidate_v1('77777777-0000-4000-8000-000000000087','77777777-0000-4000-8000-000000000083');
 if b->>'status'<>'published' or b->>'event_id'<>a->>'event_id' or (b->>'idempotent')::boolean is not true then raise exception 'Idempotencia falló'; end if;
end $$;
reset role;
do $$ begin
 if not exists(select 1 from public.events where comedian='QA Artista' and price_from is null and availability_status='unknown') then raise exception 'Precio o disponibilidad desconocida incorrectos'; end if;
 if has_function_privilege('anon','public.radarrisas_publish_verified_candidate_v1(uuid,uuid)','execute') or has_function_privilege('radarrisas_automation','public.radarrisas_publish_verified_candidate_v1(uuid,uuid)','execute') then raise exception 'Permiso indebido'; end if;
 if has_function_privilege('anon','public.radarrisas_record_verified_ticket_link_v1(uuid,text)','execute') or has_function_privilege('radarrisas_automation','public.radarrisas_record_verified_ticket_link_v1(uuid,text)','execute') then raise exception 'Permiso indebido de enlace'; end if;
 begin update public.event_evidence_observations set normalized_time='22:00' where id=current_setting('test.auto_observation')::uuid;raise exception 'Se modificó observación inmutable';exception when object_not_in_prerequisite_state then null;end;
end $$;
insert into public.event_candidates(id,comedian,show,event_date,event_time,venue,comuna,ticket_provider,source_url,ticket_url,source_namespace,source_record_id,source_event_date,source_event_time)
values('77777777-0000-4000-8000-000000000082','QA Otra Artista','QA Otro Show',(now() at time zone 'America/Santiago')::date+11,'21:00','Palermo Teatro Bar','Providencia','Ticketplus','https://ticketplus.cl/events/qa2','https://ticketplus.cl/events/qa2','ticketplus','qa-id-2',(now() at time zone 'America/Santiago')::date+11,'21:00');
select set_config('request.jwt.claims','{"role":"radarrisas_automation"}',true);
set local role radarrisas_automation;
select set_config('test.auto_observation_2',(public.radarrisas_record_event_evidence_v1(jsonb_build_object('run_id','77777777-0000-4000-8000-000000000081','observed_at',now(),'extractor_version','test-v1','source','Ticketplus','source_record_id','qa-id-2','origin_key','origin:v1:'||repeat('e',64),'source_url','https://ticketplus.cl/events/qa2','ticket_url','https://ticketplus.cl/events/qa2','normalized_date',((now() at time zone 'America/Santiago')::date+11)::text,'normalized_time','21:00','date_status','inferred','year_inference_method','synthetic_test','evidence',jsonb_build_object('fields',jsonb_build_object('title',jsonb_build_object('value','QA Otro Show','status','confirmed','provenance','fixture'),'comedy',jsonb_build_object('value','Stand Up','status','confirmed','provenance','fixture'),'venue',jsonb_build_object('value','Palermo Teatro Bar','status','confirmed','provenance','fixture')),'conflicts','[]'::jsonb)))->>'id'),true);
select public.radarrisas_link_source_observation_v1(current_setting('test.auto_observation_2')::uuid,'77777777-0000-4000-8000-000000000082');
reset role;
select set_config('request.jwt.claims','{"sub":"77777777-0000-4000-8000-000000000088","role":"radarrisas_verifier"}',true);
set local role radarrisas_verifier;
do $$ declare r jsonb; begin
 r:=public.radarrisas_publish_verified_candidate_v1('77777777-0000-4000-8000-000000000082','77777777-0000-4000-8000-000000000080');
 if r->>'status'<>'review' or not (r->'reasons' @> '["independent_verification_missing"]'::jsonb) then raise exception 'Sin verificación no derivó a revisión: %',r; end if;
end $$;
select set_config('test.auto_verification_2',(public.radarrisas_record_source_verification_v1(jsonb_build_object('observation_id',current_setting('test.auto_observation_2'),'run_id','77777777-0000-4000-8000-000000000079','checked_at',now(),'requested_url','https://ticketplus.cl/events/qa2','fetched_url','https://ticketplus.cl/events/qa2','verifier_version','test-v1','result','verified','attributes',jsonb_build_object('title','QA Otro Show','venue','Palermo Teatro Bar','category','Stand Up','commune','Providencia','region','rm','event_date',((now() at time zone 'America/Santiago')::date+11)::text,'event_time','21:00','source_record_id','qa-id-2'),'conflicts','[]'::jsonb))->>'id'),true);
do $$ declare r jsonb; begin
 r:=public.radarrisas_publish_verified_candidate_v1('77777777-0000-4000-8000-000000000082','77777777-0000-4000-8000-000000000076');
 if not (r->'reasons' @> '["verified_ticket_link_missing_or_conflicting"]'::jsonb) then raise exception 'Enlace de compra no verificado aceptado: %',r; end if;
end $$;
select public.radarrisas_record_verified_ticket_link_v1(current_setting('test.auto_verification_2')::uuid,'https://ticketplus.cl/events/qa2');
reset role;
update public.event_source_verifications set expires_at=now()-interval '1 second' where id=current_setting('test.auto_verification_2')::uuid;
set local role radarrisas_verifier;
do $$ declare r jsonb; begin
 r:=public.radarrisas_publish_verified_candidate_v1('77777777-0000-4000-8000-000000000082','77777777-0000-4000-8000-000000000068');
 if not (r->'reasons' @> '["independent_verification_not_current"]'::jsonb) then raise exception 'Verificación vencida aceptada: %',r; end if;
end $$;
reset role;
update public.event_source_verifications set expires_at=checked_at+interval '24 hours' where id=current_setting('test.auto_verification_2')::uuid;
set local role radarrisas_verifier;
select set_config('test.mismatch_verification',(public.radarrisas_record_source_verification_v1(jsonb_build_object('observation_id',current_setting('test.auto_observation_2'),'run_id','77777777-0000-4000-8000-000000000057','checked_at',now(),'requested_url','https://ticketplus.cl/events/qa2','fetched_url','https://ticketplus.cl/events/qa2','verifier_version','test-v1','result','mismatch','attributes','{}'::jsonb,'conflicts','["date_conflict"]'::jsonb))->>'id'),true);
do $$ declare r jsonb; begin
 r:=public.radarrisas_publish_verified_candidate_v1('77777777-0000-4000-8000-000000000082','77777777-0000-4000-8000-000000000056');
 if not (r->'reasons' @> '["independent_verification_not_current"]'::jsonb) then raise exception 'Contradicción simultánea ignorada: %',r; end if;
end $$;
reset role;
update public.event_source_verifications set checked_at=now()-interval '1 minute' where id=current_setting('test.mismatch_verification')::uuid;
set local role radarrisas_verifier;
do $$ declare r jsonb; begin
 r:=public.radarrisas_publish_verified_candidate_v1('77777777-0000-4000-8000-000000000082','77777777-0000-4000-8000-000000000078');
 if r->>'status'<>'review' or not (r->'reasons' @> '["year_inferred"]'::jsonb) then raise exception 'HYBRID no derivó inferencia a revisión: %',r; end if;
end $$;
reset role;
update public.automatic_publishing_config set mode='EXTENDED';
set local role radarrisas_verifier;
do $$ declare r jsonb; begin
 r:=public.radarrisas_publish_verified_candidate_v1('77777777-0000-4000-8000-000000000082','77777777-0000-4000-8000-000000000055');
 if not (r->'reasons' @> '["independent_year_support_missing"]'::jsonb) then raise exception 'Año inferido sin respaldo aceptado: %',r; end if;
 begin perform public.radarrisas_record_verified_year_evidence_v1(current_setting('test.auto_verification_2')::uuid,'active_calendar_180d');raise exception 'Cartelera no comprobada aceptada';exception when invalid_parameter_value then null;end;
end $$;
select public.radarrisas_record_verified_year_evidence_v1(current_setting('test.auto_verification_2')::uuid,'explicit_year_from_source');
do $$ declare r jsonb; begin
 r:=public.radarrisas_publish_verified_candidate_v1('77777777-0000-4000-8000-000000000082','77777777-0000-4000-8000-000000000077');
 if r->>'status'<>'published' then raise exception 'EXTENDED no publicó fixture inferido respaldado: %',r; end if;
end $$;
reset role;
-- The alternative EXTENDED path requires a recent, specific active listing,
-- explicit day/month/time and a function within the 180-day horizon.
insert into public.event_candidates(id,comedian,show,event_date,event_time,venue,comuna,ticket_provider,source_url,ticket_url,source_namespace,source_record_id,source_event_date,source_event_time)
values('77777777-0000-4000-8000-000000000048','QA Calendario','QA Calendario Show',(now() at time zone 'America/Santiago')::date+30,'19:00','Palermo Teatro Bar','Providencia','Ticketplus','https://ticketplus.cl/events/qa-calendar','https://ticketplus.cl/events/qa-calendar','ticketplus','qa-calendar',(now() at time zone 'America/Santiago')::date+30,'19:00');
select set_config('request.jwt.claims','{"role":"radarrisas_automation"}',true);
set local role radarrisas_automation;
select set_config('test.calendar_observation',(public.radarrisas_record_event_evidence_v1(jsonb_build_object('run_id','77777777-0000-4000-8000-000000000047','observed_at',now(),'extractor_version','test-v1','source','Ticketplus','source_record_id','qa-calendar','origin_key','origin:v1:'||repeat('c',64),'source_url','https://ticketplus.cl/events/qa-calendar','ticket_url','https://ticketplus.cl/events/qa-calendar','normalized_date',((now() at time zone 'America/Santiago')::date+30)::text,'normalized_time','19:00','date_status','inferred','year_inference_method','next_occurrence','evidence',jsonb_build_object('fields',jsonb_build_object('title',jsonb_build_object('value','QA Calendario Show','status','confirmed','provenance','fixture'),'comedy',jsonb_build_object('value','Stand Up','status','confirmed','provenance','fixture'),'venue',jsonb_build_object('value','Palermo Teatro Bar','status','confirmed','provenance','fixture'),'original_date',jsonb_build_object('value',jsonb_build_object('day',extract(day from (now() at time zone 'America/Santiago')::date+30),'month',extract(month from (now() at time zone 'America/Santiago')::date+30),'year',null)::text,'status','confirmed','provenance','fixture'),'original_time',jsonb_build_object('value','19:00','status','confirmed','provenance','fixture'),'active_upcoming_listing',jsonb_build_object('value','specific_upcoming_performance','status','confirmed','provenance','fixture','method','official_active_calendar','evidence','Función futura anunciada')),'conflicts','[]'::jsonb)))->>'id'),true);
select public.radarrisas_link_source_observation_v1(current_setting('test.calendar_observation')::uuid,'77777777-0000-4000-8000-000000000048');
reset role;
select set_config('request.jwt.claims','{"sub":"77777777-0000-4000-8000-000000000088","role":"radarrisas_verifier"}',true);
set local role radarrisas_verifier;
select set_config('test.calendar_verification',(public.radarrisas_record_source_verification_v1(jsonb_build_object('observation_id',current_setting('test.calendar_observation'),'run_id','77777777-0000-4000-8000-000000000046','checked_at',now(),'requested_url','https://ticketplus.cl/events/qa-calendar','fetched_url','https://ticketplus.cl/events/qa-calendar','verifier_version','test-v1','result','verified','attributes',jsonb_build_object('title','QA Calendario Show','venue','Palermo Teatro Bar','category','Stand Up','commune','Providencia','region','rm','event_date',((now() at time zone 'America/Santiago')::date+30)::text,'event_time','19:00','source_record_id','qa-calendar','evidence_excerpt','active_upcoming_calendar: función específica y vigente'),'conflicts','[]'::jsonb))->>'id'),true);
select public.radarrisas_record_verified_ticket_link_v1(current_setting('test.calendar_verification')::uuid,'https://ticketplus.cl/events/qa-calendar');
select public.radarrisas_record_verified_year_evidence_v1(current_setting('test.calendar_verification')::uuid,'active_calendar_180d');
do $$ declare r jsonb; begin
 r:=public.radarrisas_publish_verified_candidate_v1('77777777-0000-4000-8000-000000000048','77777777-0000-4000-8000-000000000045');
 if r->>'status'<>'published' then raise exception 'Cartelera activa válida no publicó: %',r; end if;
end $$;
reset role;
-- A hidden/archived existing event remains duplicate evidence.
update public.events set verified=false,archived_at=now() where comedian='QA Artista';
insert into public.event_candidates(id,comedian,show,event_date,event_time,venue,comuna,ticket_provider,source_url,ticket_url,review_status)
values
 ('77777777-0000-4000-8000-000000000075','QA Artista','QA Show',(now() at time zone 'America/Santiago')::date+10,'20:00','Palermo Teatro Bar','Providencia','Ticketplus','https://ticketplus.cl/events/qa3','https://ticketplus.cl/events/qa3','pending'),
 ('77777777-0000-4000-8000-000000000074','QA Rechazada','QA Show',(now() at time zone 'America/Santiago')::date+13,'20:00','Palermo Teatro Bar','Providencia','Ticketplus','https://ticketplus.cl/events/qa4','https://ticketplus.cl/events/qa4','rejected'),
 ('77777777-0000-4000-8000-000000000073','QA Vencida','QA Show',(now() at time zone 'America/Santiago')::date-1,'20:00','Palermo Teatro Bar','Providencia','Ticketplus','https://ticketplus.cl/events/qa5','https://ticketplus.cl/events/qa5','pending');
set local role radarrisas_verifier;
do $$ declare a jsonb;b jsonb;c jsonb; begin
 a:=public.radarrisas_publish_verified_candidate_v1('77777777-0000-4000-8000-000000000075','77777777-0000-4000-8000-000000000072');
 b:=public.radarrisas_publish_verified_candidate_v1('77777777-0000-4000-8000-000000000074','77777777-0000-4000-8000-000000000071');
 c:=public.radarrisas_publish_verified_candidate_v1('77777777-0000-4000-8000-000000000073','77777777-0000-4000-8000-000000000070');
 if not (a->'reasons' @> '["historical_or_duplicate"]'::jsonb) then raise exception 'Histórico no bloqueado: %',a;end if;
 if not (b->'reasons' @> '["candidate_not_pending"]'::jsonb) then raise exception 'Rechazada no bloqueada: %',b;end if;
 if not (c->'reasons' @> '["performance_not_future"]'::jsonb) then raise exception 'Vencida no bloqueada: %',c;end if;
end $$;
reset role;
update public.automatic_publishing_config set enabled=false,authorized_sources='{}';
set local role radarrisas_verifier;
do $$ declare r jsonb; begin
 r:=public.radarrisas_publish_verified_candidate_v1('77777777-0000-4000-8000-000000000075','77777777-0000-4000-8000-000000000069');
 if r->>'status'<>'blocked' or not (r->'reasons' @> '["disabled"]'::jsonb) then raise exception 'Apagado no bloqueó: %',r;end if;
end $$;
reset role;
rollback;
