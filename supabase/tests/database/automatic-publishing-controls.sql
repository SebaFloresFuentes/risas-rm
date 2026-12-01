begin;
do $$ begin
 if not exists(select 1 from public.automatic_publishing_config where singleton and mode='MANUAL' and enabled=false and authorized_sources='{}'::jsonb) then raise exception 'Configuración inicial insegura'; end if;
 if has_table_privilege('radarrisas_automation','public.automatic_publishing_config','SELECT,INSERT,UPDATE,DELETE') then raise exception 'Automatización tiene permisos de configuración'; end if;
 if has_function_privilege('radarrisas_automation','public.radarrisas_set_automatic_publishing_config_v1(text,boolean,text,jsonb)','EXECUTE') or has_function_privilege('anon','public.radarrisas_set_automatic_publishing_config_v1(text,boolean,text,jsonb)','EXECUTE') then raise exception 'Permisos indebidos'; end if;
end $$;
insert into public.admin_users(user_id) values('77777777-7777-4777-8777-777777777777');
insert into public.event_candidates(id,review_status,ticket_provider,source_url) values('77777777-0000-4000-8000-000000000099','pending','Ticketplus','https://example.com/fixture');
select set_config('request.jwt.claims','{"role":"radarrisas_automation"}',true);
set local role radarrisas_automation;
do $$ declare r jsonb; begin
 r:=public.radarrisas_automatic_publication_gate_v1('77777777-0000-4000-8000-000000000099');
 if r->>'status'<>'blocked' or not (r->'reasons' @> '["disabled","manual_mode","source_not_authorized","server_evidence_verification_not_implemented"]'::jsonb) then raise exception 'No se bloqueó por defecto'; end if;
end $$;
reset role;
select set_config('request.jwt.claims','{"sub":"77777777-7777-4777-8777-777777777777","role":"authenticated"}',true);
set local role authenticated;
do $$ declare rev bigint; begin
 rev:=public.radarrisas_set_automatic_publishing_config_v1('HYBRID',true,'a2-v1','{"Ticketplus":true}'::jsonb);
 if rev<>2 then raise exception 'Revisión inesperada'; end if;
 begin perform public.radarrisas_set_automatic_publishing_config_v1('INVALID',true,'a2-v1','{}'::jsonb); raise exception 'Modo inválido aceptado'; exception when invalid_parameter_value then null; end;
 begin perform public.radarrisas_set_automatic_publishing_config_v1('HYBRID',true,'a2-v1','{"Desconocida":true}'::jsonb); raise exception 'Fuente inválida aceptada'; exception when invalid_parameter_value then null; end;
 begin perform public.radarrisas_set_automatic_publishing_config_v1('HYBRID',true,'a2-v1','{"Ticketplus":"true"}'::jsonb); raise exception 'Tipo inválido aceptado'; exception when invalid_parameter_value then null; end;
end $$;
reset role;
select set_config('request.jwt.claims','{"role":"radarrisas_automation"}',true);
set local role radarrisas_automation;
do $$ declare r jsonb; begin
 r:=public.radarrisas_automatic_publication_gate_v1('77777777-0000-4000-8000-000000000099');
 if r->>'status'<>'blocked' or not (r->'reasons' @> '["server_evidence_verification_not_implemented"]'::jsonb) then raise exception 'La falta de comprobación no bloqueó'; end if;
end $$;
reset role;
do $$ begin
 if (select count(*) from public.automatic_publishing_config_history)<>2 then raise exception 'Historial incorrecto'; end if;
 if not exists(select 1 from public.automatic_publishing_config_history where revision=2 and changed_by='77777777-7777-4777-8777-777777777777' and authorized_sources='{"Ticketplus":true}'::jsonb) then raise exception 'No se registró responsable'; end if;
end $$;
delete from public.automatic_publishing_config;
set local role radarrisas_automation;
do $$ begin
 if not (public.radarrisas_automatic_publication_gate_v1('77777777-0000-4000-8000-000000000099')->'reasons' @> '["config_missing"]'::jsonb) then raise exception 'No se bloqueó configuración ausente'; end if;
end $$;
reset role;
insert into public.automatic_publishing_config(singleton,mode,enabled,policy_version,authorized_sources) values(true,'HYBRID',true,'a2-v1','{"Ticketplus":"true"}');
set local role radarrisas_automation;
do $$ begin
 if not (public.radarrisas_automatic_publication_gate_v1('77777777-0000-4000-8000-000000000099')->'reasons' @> '["config_invalid"]'::jsonb) then raise exception 'No se bloqueó configuración inválida'; end if;
end $$;
reset role;
rollback;
