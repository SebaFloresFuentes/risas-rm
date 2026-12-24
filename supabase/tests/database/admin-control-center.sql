begin;
insert into auth.users(id,email) values('88888888-0000-4000-8000-000000000001','control-fixture@example.invalid');
insert into public.admin_users(user_id) values('88888888-0000-4000-8000-000000000001');
insert into public.event_candidates(id,comedian,show,review_status,editorial_notes)
values('88888888-0000-4000-8000-000000000002','Prueba','Prueba','pending','synthetic control center');
select set_config('test.control_revision',(select revision::text from public.automatic_publishing_config where singleton),true);
do $$ declare role_name text; signature text; begin
 foreach role_name in array array['anon','radarrisas_automation','radarrisas_verifier','service_role'] loop
  foreach signature in array array['public.radarrisas_admin_update_config_v1(bigint,text,boolean,text,jsonb)','public.radarrisas_admin_emergency_stop_v1()','public.radarrisas_admin_diagnose_v1(uuid,text)'] loop
   if has_function_privilege(role_name,signature,'execute') then raise exception 'Permisos indebidos: % %',role_name,signature; end if;
  end loop;
 end loop;
end $$;
select set_config('request.jwt.claims','{"sub":"88888888-0000-4000-8000-000000000003","role":"authenticated"}',true);
set local role authenticated;
do $$ begin
 begin perform public.radarrisas_admin_emergency_stop_v1(); raise exception 'No administrador autorizado'; exception when insufficient_privilege then null; end;
 begin perform public.radarrisas_admin_diagnose_v1('88888888-0000-4000-8000-000000000002','HYBRID'); raise exception 'Diagnóstico no autorizado'; exception when insufficient_privilege then null; end;
 begin perform public.radarrisas_admin_update_config_v1(1,'MANUAL',false,'a2-v1','{}'); raise exception 'Configuración no autorizada'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select set_config('request.jwt.claims','{"sub":"88888888-0000-4000-8000-000000000001","role":"authenticated"}',true);
set local role authenticated;
do $$ declare rev bigint; next_rev bigint; d jsonb; begin
 rev:=current_setting('test.control_revision')::bigint;
 d:=public.radarrisas_admin_diagnose_v1('88888888-0000-4000-8000-000000000002','HYBRID');
 if d->'evaluation'->>'classification' is null then raise exception 'Diagnóstico inválido'; end if;
 begin perform public.radarrisas_admin_update_config_v1(rev,'INVALID',false,'a2-v1','{}'); raise exception 'Modo inválido aceptado'; exception when invalid_parameter_value then null; end;
 begin perform public.radarrisas_admin_update_config_v1(rev,'MANUAL',false,'no-existe','{}'); raise exception 'Política inválida aceptada'; exception when invalid_parameter_value then null; end;
 next_rev:=public.radarrisas_admin_update_config_v1(rev,'HYBRID',true,'a2-v1','{"Ticketplus":true}');
 if next_rev<>rev+1 then raise exception 'Revisión incorrecta'; end if;
 begin perform public.radarrisas_admin_update_config_v1(rev,'MANUAL',false,'a2-v1','{}'); raise exception 'Cambio obsoleto aceptado'; exception when serialization_failure or sqlstate 'PT409' then null; end;
 perform public.radarrisas_admin_emergency_stop_v1();
end $$;
reset role;
do $$ begin if not exists(select 1 from public.automatic_publishing_config where singleton and mode='MANUAL' and not enabled and authorized_sources='{}') then raise exception 'Apagado falló'; end if; end $$;
rollback;
