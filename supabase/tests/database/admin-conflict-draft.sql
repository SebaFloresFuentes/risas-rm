begin;
insert into auth.users(id,email) values('88888888-0000-4000-8000-000000000021','conflict-fixture@example.invalid');
insert into public.admin_users(user_id) values('88888888-0000-4000-8000-000000000021');
select set_config('test.control_revision',(select revision::text from public.automatic_publishing_config where singleton),true);
select set_config('request.jwt.claims','{"sub":"88888888-0000-4000-8000-000000000021","role":"authenticated"}',true);
set local role authenticated;
do $$ declare rev bigint:=current_setting('test.control_revision')::bigint; begin
 perform public.radarrisas_admin_update_config_v1(rev,'MANUAL',false,'a2-v1','{}');
 begin
  perform public.radarrisas_admin_update_config_v1(rev,'MANUAL',false,'a2-v1','{}');
  raise exception 'Conflicto no detectado';
 exception when sqlstate 'PT409' then null;
 end;
end $$;
rollback;
