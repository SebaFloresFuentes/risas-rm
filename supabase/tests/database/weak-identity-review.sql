begin;
-- El fixture mínimo no incluye la política real de lectura del propio admin.
create policy fixture_admin_self on public.admin_users for select to authenticated using (user_id=auth.uid());
insert into public.admin_users(user_id) values ('77777777-7777-4777-8777-777777777776');
insert into public.event_candidates(discovery_key,ticket_provider,source_url,ticket_url,event_date,event_time,editorial_notes)
values ('weak-legacy','Ticketplus','https://example.com/weak-existing','https://example.com/weak-existing','2028-12-12','20:00','Título original: Una función');
set local role radarrisas_automation;
select set_config('request.jwt.claims','{"role":"radarrisas_automation"}',true);
do $$ declare p jsonb := '{"idempotency_key":"weak-qa","ticket_provider":"Ticketplus","original_title":"Una función","region_status":"rm","source_url":"https://example.com/weak","ticket_url":"https://example.com/weak","event_date":"2028-12-11","event_time":"20:00"}'::jsonb; a jsonb; begin
  a:=public.radarrisas_queue_weak_identity_v1(p,true);
  if a->>'status'<>'queued_review' then raise exception 'No se encoló la identidad débil'; end if;
  a:=public.radarrisas_queue_weak_identity_v1(p || '{"price_from":12345}'::jsonb,true);
  if a->>'status'<>'existing_review' then raise exception 'Precio cambió la observación'; end if;
  a:=public.radarrisas_queue_weak_identity_v1(p || '{"original_title":"Otra función"}'::jsonb,true);
  if a->>'status'<>'queued_review' then raise exception 'Dos observaciones ambiguas no llegaron a revisión'; end if;
  a:=public.radarrisas_queue_weak_identity_v1(p || '{"original_title":"Tercera observación"}'::jsonb,true);
  if a->>'status'<>'queued_review' then raise exception 'Observación para resolver no llegó a revisión'; end if;
  p := p || '{"idempotency_key":"weak-legacy","source_url":"https://example.com/weak-existing","ticket_url":"https://example.com/weak-existing","event_date":"2028-12-12","price_from":9000}'::jsonb;
  if public.radarrisas_queue_weak_identity_v1(p,true)->>'status' <> 'existing_observation' then raise exception 'Misma observación heredada no fue idempotente'; end if;
  if public.radarrisas_queue_weak_identity_v1(p || '{"original_title":"Título cambiado"}'::jsonb,true)->>'status' <> 'queued_review' then raise exception 'Cambio ambiguo no llegó a revisión'; end if;
end $$;
reset role;
select set_config('request.jwt.claims','{"sub":"77777777-7777-4777-8777-777777777776","role":"authenticated"}',true);
set local role authenticated;
do $$ declare v_id uuid; v_candidate uuid; v_second uuid; begin
  if (select count(*) from public.candidate_identity_review where source_url='https://example.com/weak') <> 3 then raise exception 'Admin no ve observaciones'; end if;
  select id into v_id from public.candidate_identity_review where source_url='https://example.com/weak' limit 1;
  v_candidate:=public.radarrisas_create_candidate_from_identity_review_v1(v_id);
  if public.radarrisas_create_candidate_from_identity_review_v1(v_id) <> v_candidate then raise exception 'Creación manual no idempotente'; end if;
  select id into v_id from public.candidate_identity_review where source_url='https://example.com/weak' and review_status='pending' limit 1;
  v_second:=public.radarrisas_create_candidate_from_identity_review_v1(v_id);
  if v_second = v_candidate then raise exception 'Dos observaciones se fusionaron'; end if;
  select id into v_id from public.candidate_identity_review where source_url='https://example.com/weak' and review_status='pending' limit 1;
  if not public.radarrisas_resolve_weak_identity_v1(v_id) then raise exception 'No se marcó revisada'; end if;
end $$;
reset role;
do $$ begin
  if not exists (select 1 from public.event_candidates where source_namespace='revision manual' and review_status='pending' and comedian is null and comuna is null and editorial_notes like '%Posible coincidencia%') then
    raise exception 'La conversión manual no preservó validación editorial';
  end if;
  if (select count(*) from public.event_candidates where source_namespace='revision manual' and source_url='https://example.com/weak') <> 2 then raise exception 'URL compartida sin ID no conservó dos candidatas revisadas'; end if;
end $$;
rollback;
