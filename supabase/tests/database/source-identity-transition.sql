-- Pruebas locales de 202612070002_source_identity_transition.sql.
-- Solo PostgreSQL aislado; datos sintéticos.
begin;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'admin_users' and policyname = 'Read own admin membership') then
    create policy "Read own admin membership" on public.admin_users for select to authenticated using (user_id = (select auth.uid()));
  end if;
end $$;
insert into auth.users(id) values ('00000000-0000-4000-8000-0000000000a1'), ('00000000-0000-4000-8000-0000000000b1'), ('00000000-0000-4000-8000-0000000000c1');
insert into private.radarrisas_automation_principals(user_id, label) values ('00000000-0000-4000-8000-0000000000a1', 'prueba local');
insert into public.admin_users(user_id) values ('00000000-0000-4000-8000-0000000000b1');
-- Candidatas heredadas (clave por URL), con la forma de las RPC de ingesta.
insert into public.event_candidates (id, comedian, show, event_date, event_time, venue, ticket_provider, ticket_url, source_url, review_status, editorial_notes, discovery_key)
values
  -- Producto 100 de Comedy Pass: dos funciones (pendiente y rechazada).
  ('00000000-0000-4000-8000-000000000001', null, 'Stand-up comedy', '2026-12-20', '21:00', 'Comedy Restobar', 'Comedy Pass', 'https://comedypass.online/tienda/show-100/', 'https://comedypass.online/tienda/show-100/', 'pending', 'Título original: A', 'url|https://comedypass.online/tienda/show-100|2026-12-20|21:00'),
  ('00000000-0000-4000-8000-000000000002', 'X Y', 'Show', '2026-12-27', '21:00', 'Comedy Restobar', 'Comedy Pass', 'https://comedypass.online/tienda/show-100', 'https://comedypass.online/tienda/show-100', 'rejected', 'Rechazada', 'url|https://comedypass.online/tienda/show-100|2026-12-27|21:00'),
  -- Aprobada de Ticketplus.
  ('00000000-0000-4000-8000-000000000003', 'Z W', 'Show', '2026-12-21', '20:00', 'Casa Comedia', 'Ticketplus', 'https://ticketplus.cl/events/t-3', 'https://ticketplus.cl/events/t-3', 'approved', 'Aprobada', 'url|https://ticketplus.cl/events/t-3|2026-12-21|20:00'),
  -- Fecha corregida por el editor: la clave conserva la función original.
  ('00000000-0000-4000-8000-000000000004', null, null, '2026-12-29', '21:00', 'Comedy Restobar', 'Comedy Pass', 'https://comedypass.online/tienda/show-400', 'https://comedypass.online/tienda/show-400', 'pending', 'Editada', 'url|https://comedypass.online/tienda/show-400|2026-12-22|21:00'),
  -- Otra candidata en la URL y función original de la anterior.
  ('00000000-0000-4000-8000-000000000005', null, null, '2026-12-22', '21:00', 'Comedy Restobar', 'Comedy Pass', 'https://comedypass.online/tienda/show-400', 'https://comedypass.online/tienda/show-400', 'pending', 'Otra', 'manual-5'),
  -- Para la prueba de transacción abortada.
  ('00000000-0000-4000-8000-000000000007', null, null, '2026-12-24', '20:00', 'Casa Comedia', 'Ticketplus', 'https://ticketplus.cl/events/t-7', 'https://ticketplus.cl/events/t-7', 'pending', 'Siete', 'url|https://ticketplus.cl/events/t-7|2026-12-24|20:00');
-- Una candidata con otra identidad de origen en la misma URL y función.
insert into public.event_candidates (id, comedian, show, event_date, event_time, venue, ticket_provider, ticket_url, source_url, review_status, editorial_notes, discovery_key, source_namespace, source_record_id, source_event_date, source_event_time)
values ('00000000-0000-4000-8000-000000000006', null, null, '2026-12-23', '22:00', 'Casa Comedia', 'Ticketplus', 'https://ticketplus.cl/events/t-6', 'https://ticketplus.cl/events/t-6', 'pending', 'Con identidad', 'source-6', 'ticketplus', 'OTRO-ID-6', '2026-12-23', '22:00');
create temp table before_rows as select id, md5(to_jsonb(c)::text) h from public.event_candidates c;
grant select on before_rows to radarrisas_automation, authenticated;
commit;

-- Automatización: transición, idempotencia y funciones múltiples.
begin;
set local role radarrisas_automation;
select set_config('request.jwt.claims', '{"role":"radarrisas_automation","sub":"00000000-0000-4000-8000-0000000000a1"}', true);
do $$
declare
  r jsonb;
  base jsonb := '{"source_namespace":"comedy pass","source_id":"100","source_id_verified":true,"ticket_provider":"Comedy Pass","region_status":"rm","original_title":"Show 100","run_id":"run-1"}';
begin
  r := public.radarrisas_ingest_source_candidate_v2(base || '{"event_date":"2026-12-20","event_time":"21:00","ticket_url":"https://comedypass.online/tienda/show-100/","source_url":"https://comedypass.online/tienda/show-100/","legacy_key":"url|https://comedypass.online/tienda/show-100|2026-12-20|21:00"}', true);
  if r->>'status' <> 'existing_candidate' or r->>'identity' <> 'linked_now' or r->>'id' <> '00000000-0000-4000-8000-000000000001' then raise exception 'No vinculó la pendiente: %', r; end if;
  r := public.radarrisas_ingest_source_candidate_v2(base || '{"event_date":"2026-12-20","event_time":"21:00","ticket_url":"https://comedypass.online/tienda/show-100/","source_url":"https://comedypass.online/tienda/show-100/","legacy_key":"url|https://comedypass.online/tienda/show-100|2026-12-20|21:00","run_id":"run-2"}', true);
  if r->>'identity' <> 'linked' or r->>'id' <> '00000000-0000-4000-8000-000000000001' then raise exception 'No es idempotente: %', r; end if;
  -- Segunda función del mismo producto: otra candidata (rechazada), sin reactivarla.
  r := public.radarrisas_ingest_source_candidate_v2(base || '{"event_date":"2026-12-27","event_time":"21:00","ticket_url":"https://comedypass.online/tienda/show-100","source_url":"https://comedypass.online/tienda/show-100","legacy_key":"url|https://comedypass.online/tienda/show-100|2026-12-27|21:00"}', true);
  if r->>'id' <> '00000000-0000-4000-8000-000000000002' or r->>'review_status' <> 'rejected' then raise exception 'Segunda función: %', r; end if;
  -- Tercera función sin candidata heredada: inserción nueva con identidad de origen.
  r := public.radarrisas_ingest_source_candidate_v2(base || '{"event_date":"2027-01-03","event_time":"21:00","ticket_url":"https://comedypass.online/tienda/show-100","source_url":"https://comedypass.online/tienda/show-100","legacy_key":"url|https://comedypass.online/tienda/show-100|2027-01-03|21:00"}', true);
  if r->>'status' <> 'inserted' then raise exception 'Tercera función: %', r; end if;
  r := public.radarrisas_ingest_source_candidate_v2(base || '{"event_date":"2027-01-03","event_time":"21:00","ticket_url":"https://comedypass.online/tienda/show-100","source_url":"https://comedypass.online/tienda/show-100","legacy_key":"url|https://comedypass.online/tienda/show-100|2027-01-03|21:00"}', true);
  if r->>'status' <> 'existing_candidate' or r->>'identity' <> 'source_record' then raise exception 'Tercera función repetida: %', r; end if;
  -- Misma función, otra hora: identidad distinta (no se fusiona).
  r := public.radarrisas_ingest_source_candidate_v2(base || '{"event_date":"2026-12-20","event_time":"23:00","ticket_url":"https://comedypass.online/tienda/show-100","source_url":"https://comedypass.online/tienda/show-100"}', true);
  if r->>'status' <> 'inserted' then raise exception 'Otra hora: %', r; end if;
  -- Aprobada de Ticketplus: reconocida sin cambios.
  r := public.radarrisas_ingest_source_candidate_v2('{"source_namespace":"ticketplus","source_id":"TP-3","source_id_verified":true,"ticket_provider":"Ticketplus","event_date":"2026-12-21","event_time":"20:00","ticket_url":"https://ticketplus.cl/events/t-3","source_url":"https://ticketplus.cl/events/t-3","legacy_key":"url|https://ticketplus.cl/events/t-3|2026-12-21|20:00","region_status":"rm","original_title":"T3"}', true);
  if r->>'id' <> '00000000-0000-4000-8000-000000000003' or r->>'review_status' <> 'approved' then raise exception 'Aprobada: %', r; end if;
  -- Clave de una candidata y URL de otra: revisión.
  r := public.radarrisas_ingest_source_candidate_v2(base || '{"source_id":"400","event_date":"2026-12-22","event_time":"21:00","ticket_url":"https://comedypass.online/tienda/show-400","source_url":"https://comedypass.online/tienda/show-400","legacy_key":"url|https://comedypass.online/tienda/show-400|2026-12-22|21:00"}', true);
  if r->>'reason' <> 'ambiguous_legacy_candidates' then raise exception 'Ambigüedad: %', r; end if;
  -- Solo la clave (fecha editada) sin confirmación por URL, fecha y hora: revisión.
  r := public.radarrisas_ingest_source_candidate_v2(base || '{"source_id":"401","event_date":"2026-12-22","event_time":"21:00","ticket_url":"https://comedypass.online/tienda/otra","source_url":"https://comedypass.online/tienda/otra","legacy_key":"url|https://comedypass.online/tienda/show-400|2026-12-22|21:00"}', true);
  if r->>'reason' <> 'partial_legacy_match' then raise exception 'Coincidencia parcial: %', r; end if;
  -- Otra identidad de origen en la misma función: revisión.
  r := public.radarrisas_ingest_source_candidate_v2('{"source_namespace":"ticketplus","source_id":"TP-6","source_id_verified":true,"ticket_provider":"Ticketplus","event_date":"2026-12-23","event_time":"22:00","ticket_url":"https://ticketplus.cl/events/t-6","source_url":"https://ticketplus.cl/events/t-6","region_status":"rm","original_title":"T6"}', true);
  if r->>'reason' <> 'different_source_identity' then raise exception 'Otra identidad: %', r; end if;
  -- Proveedor distinto: revisión.
  r := public.radarrisas_ingest_source_candidate_v2('{"source_namespace":"ticketplus","source_id":"TP-1","source_id_verified":true,"ticket_provider":"Ticketplus","event_date":"2026-12-20","event_time":"21:00","ticket_url":"https://comedypass.online/tienda/show-100","source_url":"https://comedypass.online/tienda/show-100","region_status":"rm","original_title":"x"}', true);
  if r->>'reason' is distinct from 'provider_mismatch' then raise exception 'Proveedor: %', r; end if;
  -- Identidad sin verificar: rechazo.
  begin perform public.radarrisas_ingest_source_candidate_v2(base - 'source_id_verified' || '{"event_date":"2026-12-20","event_time":"21:00"}', true); raise exception 'Aceptó identidad sin verificar';
  exception when sqlstate '22023' then null; end;
  -- Escritura directa en vínculos: denegada.
  begin insert into public.event_candidate_identity_links(candidate_id, source_namespace, source_record_id, legacy_key, matched_by) values ('00000000-0000-4000-8000-000000000004', 'comedy pass', '999', 'k', 'legacy_key_and_url'); raise exception 'Escritura directa permitida';
  exception when insufficient_privilege then null; end;
  begin perform public.radarrisas_admin_revoke_identity_link_v1(gen_random_uuid(), 'x'); raise exception 'La automatización revocó';
  exception when insufficient_privilege then null; end;
end $$;
commit;

-- Ningún registro previo cambió (estado, campos editoriales ni clave heredada).
do $$ begin
  if exists (select 1 from before_rows b join public.event_candidates c on c.id = b.id where md5(to_jsonb(c)::text) <> b.h) then raise exception 'Se modificó una candidata existente'; end if;
  if (select count(*) from before_rows) <> (select count(*) from public.event_candidates) - 2 then raise exception 'Inserciones inesperadas'; end if;
  if (select count(*) from public.event_candidate_identity_links) <> 3 then raise exception 'Vínculos inesperados'; end if;
  if exists (select 1 from public.event_candidates c group by private.radarrisas_legacy_url_v1(c.ticket_url), c.event_date, c.event_time having count(*) > 1 and private.radarrisas_legacy_url_v1(c.ticket_url) <> 'https://comedypass.online/tienda/show-400') then raise exception 'Función duplicada'; end if;
end $$;

-- Recuperación: la URL heredada no puede insertar sobre una función con identidad nueva.
do $$ begin
  begin
    insert into public.event_candidates (comedian, show, event_date, event_time, venue, ticket_provider, ticket_url, source_url, review_status, discovery_key)
    values (null, null, '2027-01-03', '21:00', 'Comedy Restobar', 'Comedy Pass', 'https://comedypass.online/tienda/show-100', 'https://comedypass.online/tienda/show-100', 'pending', 'url|https://comedypass.online/tienda/show-100|2027-01-03|21:00');
    raise exception 'La ingesta por URL duplicó una función con identidad de origen';
  exception when unique_violation then null; end;
end $$;

-- Una transacción abortada no deja vínculos.
begin;
set local role radarrisas_automation;
select set_config('request.jwt.claims', '{"role":"radarrisas_automation","sub":"00000000-0000-4000-8000-0000000000a1"}', true);
do $$ begin
  if public.radarrisas_ingest_source_candidate_v2('{"source_namespace":"ticketplus","source_id":"TP-7","source_id_verified":true,"ticket_provider":"Ticketplus","event_date":"2026-12-24","event_time":"20:00","ticket_url":"https://ticketplus.cl/events/t-7","source_url":"https://ticketplus.cl/events/t-7","legacy_key":"url|https://ticketplus.cl/events/t-7|2026-12-24|20:00","region_status":"rm","original_title":"x"}', true)->>'identity' <> 'linked_now' then raise exception 'No vinculó antes de abortar'; end if;
end $$;
rollback;
do $$ begin
  if exists (select 1 from public.event_candidate_identity_links where source_record_id = 'TP-7') then raise exception 'Quedó un vínculo de una transacción abortada'; end if;
end $$;

-- Administración: revocar bloquea la vinculación y la inserción.
begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-4000-8000-0000000000c1"}', true);
do $$ begin
  if exists (select 1 from public.event_candidate_identity_links) then raise exception 'Un no administrador lee vínculos'; end if;
  begin perform public.radarrisas_admin_revoke_identity_link_v1(gen_random_uuid(), 'x'); raise exception 'Un no administrador revocó';
  exception when insufficient_privilege then null; end;
  begin perform public.radarrisas_ingest_source_candidate_v2('{}'); raise exception 'Un usuario autenticado ejecutó la ingesta';
  exception when insufficient_privilege then null; end;
end $$;
commit;
begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-4000-8000-0000000000b1"}', true);
do $$
declare v_id uuid; r jsonb;
begin
  select id into v_id from public.event_candidate_identity_links where candidate_id = '00000000-0000-4000-8000-000000000001';
  if v_id is null then raise exception 'El administrador no lee vínculos'; end if;
  begin perform public.radarrisas_admin_revoke_identity_link_v1(v_id, ' '); raise exception 'Revocó sin motivo';
  exception when sqlstate '22023' then null; end;
  r := public.radarrisas_admin_revoke_identity_link_v1(v_id, 'Vínculo erróneo de prueba');
  if r->>'status' <> 'revoked' then raise exception 'Revocación: %', r; end if;
  r := public.radarrisas_admin_revoke_identity_link_v1(v_id, 'otra vez');
  if r->>'status' <> 'already_revoked' then raise exception 'Revocación repetida: %', r; end if;
end $$;
commit;
begin;
set local role radarrisas_automation;
select set_config('request.jwt.claims', '{"role":"radarrisas_automation","sub":"00000000-0000-4000-8000-0000000000a1"}', true);
do $$ declare r jsonb; begin
  r := public.radarrisas_ingest_source_candidate_v2('{"source_namespace":"comedy pass","source_id":"100","source_id_verified":true,"ticket_provider":"Comedy Pass","event_date":"2026-12-20","event_time":"21:00","ticket_url":"https://comedypass.online/tienda/show-100/","source_url":"https://comedypass.online/tienda/show-100/","legacy_key":"url|https://comedypass.online/tienda/show-100|2026-12-20|21:00","region_status":"rm","original_title":"A"}', true);
  if r->>'reason' <> 'revoked_link' then raise exception 'Un vínculo revocado no bloqueó: %', r; end if;
end $$;
commit;

-- Inmutabilidad incluso para el propietario.
do $$ begin
  begin update public.event_candidate_identity_links set source_record_id = 'otro'; raise exception 'Vínculo reescrito';
  exception when insufficient_privilege then null; end;
  begin delete from public.event_candidate_identity_links; raise exception 'Vínculo eliminado';
  exception when insufficient_privilege then null; end;
  begin update public.event_candidate_identity_links set revoked_at = null, revoked_by = null, revocation_reason = null where revoked_at is not null; raise exception 'Revocación deshecha';
  exception when insufficient_privilege then null; end;
  begin delete from public.event_candidates where id = '00000000-0000-4000-8000-000000000002'; raise exception 'Candidata vinculada eliminada';
  exception when foreign_key_violation then null; end;
end $$;

-- Permisos: anónimos sin acceso.
begin;
set local role anon;
do $$ begin
  begin perform public.radarrisas_ingest_source_candidate_v2('{}'); raise exception 'anon ejecutó la ingesta';
  exception when insufficient_privilege then null; end;
  begin perform 1 from public.event_candidate_identity_links; raise exception 'anon leyó vínculos';
  exception when insufficient_privilege then null; end;
end $$;
commit;

select 'source-identity-transition: ok';
