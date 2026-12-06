-- Pruebas locales de 202612070001_candidate_enrichment_suggestions.sql.
-- Solo PostgreSQL aislado; datos sintéticos.
begin;
-- Igual que el esquema productivo (202611240000); la base reducida no la incluye.
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'admin_users' and policyname = 'Read own admin membership') then
    create policy "Read own admin membership" on public.admin_users for select to authenticated using (user_id = (select auth.uid()));
  end if;
end $$;
insert into auth.users(id) values ('00000000-0000-4000-8000-0000000000a1'), ('00000000-0000-4000-8000-0000000000b1'), ('00000000-0000-4000-8000-0000000000c1');
insert into private.radarrisas_automation_principals(user_id, label) values ('00000000-0000-4000-8000-0000000000a1', 'prueba local');
insert into public.admin_users(user_id) values ('00000000-0000-4000-8000-0000000000b1');
insert into public.event_candidates (id, comedian, show, event_date, event_time, venue, ticket_url, source_url, review_status, editorial_notes, source_namespace, source_record_id, source_event_date, source_event_time)
values
  ('00000000-0000-4000-8000-000000000001', null, 'Stand-up comedy', '2026-12-20', '21:00', 'Palermo Teatro Bar', 'https://palermoteatrobar.cl/e/1', 'https://palermoteatrobar.cl/e/1', 'pending', 'Título original: Docente Indecente', 'palermo teatro bar', 'p-1', '2026-12-20', '21:00'),
  ('00000000-0000-4000-8000-000000000002', null, null, '2026-12-21', '21:00', 'Palermo Teatro Bar', 'https://palermoteatrobar.cl/e/2', 'https://palermoteatrobar.cl/e/2', 'approved', 'Aprobada', 'palermo teatro bar', 'p-2', '2026-12-21', '21:00'),
  ('00000000-0000-4000-8000-000000000003', null, null, '2026-12-22', '21:00', 'Palermo Teatro Bar', 'https://palermoteatrobar.cl/e/3', 'https://palermoteatrobar.cl/e/3', 'rejected', 'Rechazada', 'palermo teatro bar', 'p-3', '2026-12-22', '21:00');
insert into public.event_candidates (id, comedian, show, event_date, event_time, venue, ticket_url, source_url, review_status, editorial_notes, discovery_key)
values ('00000000-0000-4000-8000-000000000004', 'Corrección Editorial', null, '2026-12-23', '20:00', null, 'https://comedypass.online/tienda/x', 'https://comedypass.online/tienda/x', 'pending', 'Editada', 'k-4');
create temp table snapshot as select md5(string_agg(md5(to_jsonb(c)::text), ',' order by id)) d from public.event_candidates c;
commit;

-- Automatización: solo sugerencias, sin tocar candidatas.
begin;
set local role radarrisas_automation;
select set_config('request.jwt.claims', '{"role":"radarrisas_automation","sub":"00000000-0000-4000-8000-0000000000a1"}', true);
do $$
declare r jsonb; src jsonb := '{"source_namespace":"palermo teatro bar","source_id":"p-1","event_date":"2026-12-20","event_time":"21:00","evidence_status":"confirmed","run_id":"run-1","source_url":"https://palermoteatrobar.cl/e/1"}';
begin
  r := public.radarrisas_suggest_candidate_enrichment_v1(src || '{"field":"comedian","value":"Angelo Soul","provenance":"source_structured_artists"}');
  if r->>'status' <> 'recorded' or r->>'identity_strength' <> 'source_record' then raise exception 'No registró la sugerencia: %', r; end if;
  r := public.radarrisas_suggest_candidate_enrichment_v1(src || '{"field":"comedian","value":"Angelo Soul","provenance":"source_structured_artists","run_id":"run-2"}');
  if r->>'status' <> 'existing_suggestion' then raise exception 'No es idempotente: %', r; end if;
  r := public.radarrisas_suggest_candidate_enrichment_v1(src || '{"field":"show","value":"Docente Indecente","provenance":"title_without_performer_names"}');
  if r->>'status' <> 'recorded' then raise exception 'El nombre provisional no cuenta como vacío: %', r; end if;
  r := public.radarrisas_suggest_candidate_enrichment_v1(src || '{"field":"venue","value":"Otro Recinto","provenance":"x"}');
  if r->>'status' <> 'field_not_empty' then raise exception 'Propuso sobre un valor existente: %', r; end if;
  r := public.radarrisas_suggest_candidate_enrichment_v1('{"discovery_key":"k-4","field":"comedian","value":"Otro Nombre","evidence_status":"confirmed","provenance":"catalogue_alias"}');
  if r->>'status' <> 'field_not_empty' then raise exception 'Propuso sobre una corrección editorial: %', r; end if;
  r := public.radarrisas_suggest_candidate_enrichment_v1('{"discovery_key":"k-4","field":"show","value":"Show Nuevo","evidence_status":"confirmed","provenance":"title_quoted_or_segment","event_date":"2026-12-23","event_time":"20:00"}');
  if r->>'status' <> 'recorded' or r->>'identity_strength' <> 'discovery_key' then raise exception 'Clave de descubrimiento: %', r; end if;
  r := public.radarrisas_suggest_candidate_enrichment_v1('{"discovery_key":"k-4","field":"venue","value":"Comedy Restobar","evidence_status":"confirmed","provenance":"x","event_date":"2026-12-24"}');
  if r->>'status' <> 'identity_mismatch' then raise exception 'Otra función aceptada: %', r; end if;
  r := public.radarrisas_suggest_candidate_enrichment_v1('{"source_namespace":"palermo teatro bar","source_id":"p-2","event_date":"2026-12-21","event_time":"21:00","field":"comedian","value":"A B","evidence_status":"confirmed","provenance":"x"}');
  if r->>'status' <> 'candidate_not_pending' then raise exception 'Aprobada aceptó sugerencia: %', r; end if;
  r := public.radarrisas_suggest_candidate_enrichment_v1('{"source_namespace":"palermo teatro bar","source_id":"p-3","event_date":"2026-12-22","event_time":"21:00","field":"comedian","value":"A B","evidence_status":"confirmed","provenance":"x"}');
  if r->>'status' <> 'candidate_not_pending' then raise exception 'Rechazada aceptó sugerencia: %', r; end if;
  r := public.radarrisas_suggest_candidate_enrichment_v1('{"source_namespace":"palermo teatro bar","source_id":"p-1","event_date":"2026-12-20","event_time":"20:00","field":"comedian","value":"A B","evidence_status":"confirmed","provenance":"x"}');
  if r->>'status' <> 'candidate_not_found' then raise exception 'Otra hora aceptada: %', r; end if;
  begin perform public.radarrisas_suggest_candidate_enrichment_v1(src || '{"field":"comedian","value":"X Y","provenance":"title_names_before_date","evidence_status":"inferred"}'); raise exception 'Aceptó una inferencia';
  exception when sqlstate '22023' then null; end;
  begin perform public.radarrisas_suggest_candidate_enrichment_v1(src || '{"field":"review_status","value":"approved","provenance":"x"}'); raise exception 'Aceptó un campo no enriquecible';
  exception when sqlstate '22023' then null; end;
  begin perform public.radarrisas_suggest_candidate_enrichment_v1(src || '{"field":"show","value":"Stand-up comedy","provenance":"x"}'); raise exception 'Aceptó el nombre provisional';
  exception when sqlstate '22023' then null; end;
  begin insert into public.event_candidate_suggestions(candidate_id, field, suggested_value, value_key, evidence_status, provenance, identity_strength)
    values ('00000000-0000-4000-8000-000000000001', 'comedian', 'X', 'x', 'confirmed', 'x', 'source_record'); raise exception 'Escritura directa permitida';
  exception when insufficient_privilege then null; end;
  begin perform public.radarrisas_admin_resolve_candidate_suggestion_v1(gen_random_uuid(), 'accept'); raise exception 'La automatización resolvió';
  exception when insufficient_privilege then null; end;
end $$;
commit;
do $$ begin
  if (select d from snapshot) <> (select md5(string_agg(md5(to_jsonb(c)::text), ',' order by id)) from public.event_candidates c) then raise exception 'La automatización modificó candidatas'; end if;
end $$;

-- Un principal deshabilitado o un token ajeno no registran sugerencias.
begin;
set local role radarrisas_automation;
select set_config('request.jwt.claims', '{"role":"radarrisas_automation","sub":"00000000-0000-4000-8000-0000000000c1"}', true);
do $$ begin
  perform public.radarrisas_suggest_candidate_enrichment_v1('{"discovery_key":"k-4","field":"venue","value":"X","evidence_status":"confirmed","provenance":"x"}');
  raise exception 'Principal no autorizado aceptado';
exception when insufficient_privilege then null; end $$;
rollback;
begin;
set local role anon;
do $$ begin
  perform public.radarrisas_suggest_candidate_enrichment_v1('{}');
  raise exception 'anon ejecutó la RPC';
exception when insufficient_privilege then null; end $$;
rollback;

-- Un editor corrige el espectáculo después de la sugerencia.
update public.event_candidates set show = 'Título Editorial' where id = '00000000-0000-4000-8000-000000000001';

-- Resolución administrativa.
begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-4000-8000-0000000000c1"}', true);
do $$ begin
  perform public.radarrisas_admin_resolve_candidate_suggestion_v1((select id from public.event_candidate_suggestions limit 1), 'accept');
  raise exception 'Usuario no administrador resolvió';
exception when insufficient_privilege then null; end $$;
do $$ begin
  if exists (select 1 from public.event_candidate_suggestions) then raise exception 'Un no administrador puede leer sugerencias'; end if;
end $$;
rollback;

begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-4000-8000-0000000000b1"}', true);
do $$
declare r jsonb; v_comedian uuid; v_show uuid; v_k4 uuid;
begin
  select id into v_comedian from public.event_candidate_suggestions where field = 'comedian';
  select id into v_show from public.event_candidate_suggestions where field = 'show' and candidate_id = '00000000-0000-4000-8000-000000000001';
  select id into v_k4 from public.event_candidate_suggestions where candidate_id = '00000000-0000-4000-8000-000000000004';
  r := public.radarrisas_admin_resolve_candidate_suggestion_v1(v_comedian, 'accept', 'Revisado');
  if r->>'status' <> 'accepted' then raise exception 'No aceptó: %', r; end if;
  r := public.radarrisas_admin_resolve_candidate_suggestion_v1(v_comedian, 'accept');
  if r->>'status' <> 'already_resolved' then raise exception 'Doble resolución: %', r; end if;
  r := public.radarrisas_admin_resolve_candidate_suggestion_v1(v_show, 'accept');
  if r->>'status' <> 'superseded_by_editorial_change' then raise exception 'Sobrescribió la corrección editorial: %', r; end if;
  r := public.radarrisas_admin_resolve_candidate_suggestion_v1(v_k4, 'dismiss', 'No corresponde');
  if r->>'status' <> 'dismissed' then raise exception 'No descartó: %', r; end if;
  begin perform public.radarrisas_admin_resolve_candidate_suggestion_v1(v_k4, 'publish'); raise exception 'Decisión inválida aceptada';
  exception when sqlstate '22023' then null; end;
end $$;
commit;

-- Una sugerencia descartada no reaparece y nada se publica.
begin;
set local role radarrisas_automation;
select set_config('request.jwt.claims', '{"role":"radarrisas_automation","sub":"00000000-0000-4000-8000-0000000000a1"}', true);
do $$ declare r jsonb; begin
  r := public.radarrisas_suggest_candidate_enrichment_v1('{"discovery_key":"k-4","field":"show","value":"show nuevo","evidence_status":"confirmed","provenance":"title_quoted_or_segment"}');
  if r->>'status' <> 'existing_suggestion' then raise exception 'Reapareció una sugerencia descartada: %', r; end if;
end $$;
commit;
do $$ begin
  if not exists (select 1 from public.event_candidates where id = '00000000-0000-4000-8000-000000000001' and comedian = 'Angelo Soul' and show = 'Título Editorial' and review_status = 'pending' and published_event_id is null and editorial_notes = 'Título original: Docente Indecente') then
    raise exception 'Estado final de la candidata incorrecto';
  end if;
  if not exists (select 1 from public.event_candidates where id = '00000000-0000-4000-8000-000000000004' and comedian = 'Corrección Editorial' and show is null and review_status = 'pending') then
    raise exception 'Se alteró la candidata editada';
  end if;
  if exists (select 1 from public.event_candidates where id in ('00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000003') and comedian is not null) then
    raise exception 'Se modificó una aprobada o rechazada';
  end if;
  if (select count(*) from public.events) <> 0 then raise exception 'Se publicó un evento'; end if;
  if (select string_agg(field || ':' || status || ':' || coalesce(resolution, '-') || ':' || (resolved_by is not null)::text, ',' order by field, status) from public.event_candidate_suggestions)
     <> 'comedian:accepted:Revisado:true,show:dismissed:No corresponde:true,show:superseded:editorial_change:true' then
    raise exception 'Auditoría inesperada: %', (select string_agg(field || ':' || status || ':' || coalesce(resolution, '-'), ',') from public.event_candidate_suggestions);
  end if;
  if exists (select 1 from public.event_candidate_suggestions where provenance is null or created_by is null or baseline_value is distinct from case when field = 'show' and candidate_id = '00000000-0000-4000-8000-000000000001' then 'Stand-up comedy' else null end) then
    raise exception 'Falta procedencia o valor original';
  end if;
end $$;
select 'candidate-enrichment: ok';
