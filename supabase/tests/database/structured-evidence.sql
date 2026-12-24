set request.jwt.claims = '{"role":"radarrisas_automation"}';
set role radarrisas_automation;
do $$
declare
 p jsonb := jsonb_build_object('run_id','77777777-0000-4000-8000-000000000001','observed_at',now(),'extractor_version','v1','source','Palermo Teatro Bar','source_record_id','source-1','origin_key','origin:v1:'||repeat('a',64),'performance_key','performance:v1:'||encode(sha256(convert_to('["2029-12-11","20:00"]','UTF8')),'hex'),'source_url','https://example.com/show','ticket_url','https://example.com/ticket','normalized_date','2029-12-11','normalized_time','20:00','date_status','confirmed','evidence',jsonb_build_object('fields',jsonb_build_object('category',jsonb_build_object('status','confirmed','value','standup','provenance','source_listing')),'conflicts','[]'::jsonb));
 first_result jsonb; second_result jsonb;
begin
 first_result := public.radarrisas_record_event_evidence_v1(p);
 second_result := public.radarrisas_record_event_evidence_v1(p);
 if first_result->>'status' <> 'inserted' or second_result->>'status' <> 'existing_observation' or first_result->>'id' <> second_result->>'id' then raise exception 'Observación no idempotente'; end if;
 begin perform public.radarrisas_record_event_evidence_v1(jsonb_set(p,'{evidence,fields,category,value}','"different"')); raise exception 'No se rechazó contradicción'; exception when unique_violation then null; end;
 begin perform public.radarrisas_record_event_evidence_v1(jsonb_set(p,'{date_status}','"inferred"')); raise exception 'No se exigió método'; exception when check_violation then null; end;
 begin perform public.radarrisas_record_event_evidence_v1(jsonb_set(p,'{evidence,fields,category,status}','"invented"')); raise exception 'No se rechazó confianza inválida'; exception when invalid_parameter_value then null; end;
 begin perform public.radarrisas_record_event_evidence_v1(jsonb_set(p,'{normalized_time}','"21:00"')); raise exception 'No se rechazó identidad incoherente'; exception when invalid_parameter_value then null; end;
 begin perform public.radarrisas_record_event_evidence_v1((p - 'normalized_date' - 'performance_key')); raise exception 'No se rechazó fecha confirmada ausente'; exception when check_violation then null; end;
end $$;
reset role;
do $$ begin
 if (select count(*) from public.event_evidence_observations) <> 1 then raise exception 'Cantidad inesperada de observaciones'; end if;
 if has_table_privilege('radarrisas_automation','public.event_evidence_observations','SELECT,INSERT,UPDATE,DELETE') then raise exception 'Automatización tiene acceso directo'; end if;
 if has_function_privilege('anon','public.radarrisas_record_event_evidence_v1(jsonb)','EXECUTE') then raise exception 'Anónimo puede registrar observaciones'; end if;
 if has_function_privilege('authenticated','public.radarrisas_record_event_evidence_v1(jsonb)','EXECUTE') or has_function_privilege('service_role','public.radarrisas_record_event_evidence_v1(jsonb)','EXECUTE') then raise exception 'Permiso indebido de registro de evidencias'; end if;
 if has_table_privilege('radarrisas_automation','public.event_evidence_links','INSERT,UPDATE,DELETE') or has_table_privilege('authenticated','public.event_evidence_observations','INSERT,UPDATE,DELETE') then raise exception 'Permiso de mutación no autorizado'; end if;
end $$;
