begin;
insert into auth.users(id,email) values('77777777-0000-4000-8000-000000000095','verifier-test@example.com');
insert into private.radarrisas_verifier_principals(user_id,label) values('77777777-0000-4000-8000-000000000095','synthetic');
do $$ declare x jsonb; begin
 x:=public.radarrisas_custom_access_token_hook('{"user_id":"77777777-0000-4000-8000-000000000095","claims":{"role":"authenticated"}}');
 if x->'claims'->>'role'<>'radarrisas_verifier' then raise exception 'Hook no asignó rol'; end if;
 if has_function_privilege('radarrisas_automation','public.radarrisas_record_source_verification_v1(jsonb)','EXECUTE') or has_function_privilege('anon','public.radarrisas_record_source_verification_v1(jsonb)','EXECUTE') then raise exception 'Permiso indebido'; end if;
 if has_table_privilege('radarrisas_verifier','public.event_source_verifications','SELECT,INSERT,UPDATE,DELETE') or has_function_privilege('radarrisas_verifier','public.radarrisas_set_automatic_publishing_config_v1(text,boolean,text,jsonb)','EXECUTE') then raise exception 'Verificador con permisos excesivos'; end if;
 if has_function_privilege('radarrisas_verifier','public.radarrisas_record_event_evidence_v1(jsonb)','EXECUTE') or has_function_privilege('radarrisas_verifier','public.radarrisas_automatic_publication_gate_v1(uuid)','EXECUTE') or has_function_privilege('radarrisas_automation','public.radarrisas_get_verification_observation_v1(uuid)','EXECUTE') then raise exception 'Identidades técnicas sin aislamiento'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"77777777-0000-4000-8000-000000000094","role":"radarrisas_verifier"}',true);
set local role radarrisas_verifier;
do $$ begin
 begin perform public.radarrisas_get_verification_observation_v1('00000000-0000-0000-0000-000000000000'); raise exception 'Principal no registrado aceptado'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select set_config('request.jwt.claims','{"role":"radarrisas_automation"}',true);
set local role radarrisas_automation;
select public.radarrisas_record_event_evidence_v1(jsonb_build_object('run_id','77777777-0000-4000-8000-000000000096','observed_at',now(),'extractor_version','v1','source','Club San Miguel','source_record_id','synthetic-id','origin_key','origin:v1:'||repeat('a',64),'source_url','https://elclubsanmiguel.com/shows','normalized_date','2029-12-11','normalized_time','20:00','date_status','confirmed','evidence',jsonb_build_object('fields',jsonb_build_object('title',jsonb_build_object('status','confirmed','value','Prueba','provenance','fixture')),'conflicts','[]'::jsonb)));
reset role;
select set_config('test.observation_id',(select id::text from public.event_evidence_observations where run_id='77777777-0000-4000-8000-000000000096'),true);
select set_config('request.jwt.claims','{"sub":"77777777-0000-4000-8000-000000000095","role":"radarrisas_verifier"}',true);
set local role radarrisas_verifier;
do $$ declare p jsonb; a jsonb; b jsonb; begin
 p:=jsonb_build_object('observation_id',current_setting('test.observation_id'),'run_id','77777777-0000-4000-8000-000000000097','checked_at',now(),'requested_url','https://elclubsanmiguel.com/shows','fetched_url','https://elclubsanmiguel.com/api/shows','verifier_version','test-v1','result','verified','attributes',jsonb_build_object('title','Prueba','venue','Club San Miguel','category','Stand Up','event_date','2029-12-11','event_time','20:00','source_record_id','synthetic-id'),'conflicts','[]'::jsonb);
 a:=public.radarrisas_record_source_verification_v1(p); b:=public.radarrisas_record_source_verification_v1(p);
 if a->>'status'<>'inserted' or b->>'status'<>'existing' or a->>'id'<>b->>'id' then raise exception 'Idempotencia falló'; end if;
 begin perform public.radarrisas_record_source_verification_v1(jsonb_set(p,'{fetched_url}','"https://example.com/"')); raise exception 'Se aceptó redirección'; exception when invalid_parameter_value then null; end;
 begin perform public.radarrisas_record_source_verification_v1(jsonb_set(p,'{attributes,event_time}','"22:00"')); raise exception 'Se aceptó contradicción'; exception when invalid_parameter_value then null; end;
 begin perform public.radarrisas_record_source_verification_v1(jsonb_set(p,'{observation_id}','"00000000-0000-0000-0000-000000000000"')); raise exception 'Se aceptó observación inexistente'; exception when invalid_parameter_value then null; end;
end $$;
reset role;
do $$ begin
 if (select count(*) from public.event_source_verifications)<>1 then raise exception 'Cantidad incorrecta'; end if;
 if not exists(select 1 from public.event_source_verifications v join public.event_evidence_observations o on o.id=v.observation_id where v.observation_hash=o.payload_hash and v.expires_at=v.checked_at+interval '24 hours') then raise exception 'Huella o vigencia incorrecta'; end if;
end $$;
rollback;
