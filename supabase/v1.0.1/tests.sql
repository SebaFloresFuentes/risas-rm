-- Pruebas de 202612240001 sobre la base local desechable. Todo se revierte.
begin;
create function pg_temp.ok(c boolean, msg text) returns void language plpgsql as $$ begin if c is not true then raise exception 'FALLA: %', msg; end if; end $$;
create function pg_temp.fails(q text, state text) returns void language plpgsql as $$
begin execute q; raise exception 'FALLA: debía rechazarse: %', q;
exception when others then if sqlstate <> state then raise exception 'FALLA: % → % %', q, sqlstate, sqlerrm; end if; end $$;
grant execute on all functions in schema pg_temp to public;
create function pg_temp.as_admin() returns void language sql as $$ select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true) $$;
create function pg_temp.as_bot() returns void language sql as $$ select set_config('request.jwt.claims', '{"role":"radarrisas_automation"}', true) $$;
grant execute on all functions in schema pg_temp to public;

insert into auth.users (id) values ('00000000-0000-0000-0000-00000000000a');
insert into public.admin_users (user_id) values ('00000000-0000-0000-0000-00000000000a');
insert into public.event_candidates (id, comedian, show, event_date, event_time, venue, comuna, price_from, ticket_url, source_url, source_checked_at, editorial_notes) values
 ('10000000-0000-0000-0000-000000000001','Ana Uno','Show A',current_date+10,'20:00','Sala','Providencia',1000,'https://comedypass.online/a','https://comedypass.online/a',now(),'Título original: ANA UNO 4 ENERO; año inferido; Historia: review_required'),
 ('10000000-0000-0000-0000-000000000002','Beto Dos','Show B',current_date+11,'21:00','Sala','Providencia',null,'https://comedypass.online/b','https://comedypass.online/b',now(),'contradicción de horario: título 21:00, texto 22:00'),
 ('10000000-0000-0000-0000-000000000003','PRUEBA','x',current_date+12,'21:00','Sala','Providencia',null,'https://comedypass.online/c','https://comedypass.online/c',now(),null);

select pg_temp.ok((select original_title = 'ANA UNO 4 ENERO' and year_inferred and history_classification = 'review_required' from public.event_candidates where id::text like '%001'), 'columnas derivadas');
update public.event_candidates set editorial_notes = 'nota nueva' where id::text like '%001';
select pg_temp.ok((select original_title = 'ANA UNO 4 ENERO' and year_inferred from public.event_candidates where id::text like '%001'), 'columnas permanentes al editar notas');
select pg_temp.ok((select review_flags = '{schedule_conflict}' from public.event_candidates where id::text like '%002'), 'marca de contradicción');

-- Permisos
set local role anon;
select pg_temp.fails($q$select public.radarrisas_admin_publish_candidates_v1(array['10000000-0000-0000-0000-000000000001'::uuid])$q$, '42501');
select pg_temp.fails($q$select public.radarrisas_shadow_evaluate_v1()$q$, '42501');
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ff","role":"authenticated"}', true);
select pg_temp.fails($q$select public.radarrisas_admin_publish_candidates_v1(array['10000000-0000-0000-0000-000000000001'::uuid])$q$, '42501');
select pg_temp.fails($q$select * from public.radarrisas_admin_list_events_v1()$q$, '42501');
select pg_temp.fails($q$select * from public.radarrisas_event_admin_history$q$, '42501');

-- Sombra: registra, no publica
select pg_temp.as_admin();
select pg_temp.ok(public.radarrisas_shadow_evaluate_v1() = 3, 'sombra evalúa 3');
select pg_temp.ok(public.radarrisas_shadow_evaluate_v1() = 0, 'sombra idempotente por día');
select pg_temp.ok((select count(*) from public.radarrisas_admin_shadow_report_v1() where would_publish) = 0, 'nada publicable en estricto');
reset role;
-- Título descriptivo: sin título comercial solo frena cuando no hay comediante identificado.
savepoint titulo;
insert into public.event_candidates (id, comedian, show, event_date, event_time, venue, comuna, ticket_url, source_url, source_checked_at) values
 ('10000000-0000-0000-0000-000000000021','Carla Tres','Stand-up comedy',current_date+20,'20:00','Sala','Providencia','https://comedypass.online/g','https://comedypass.online/g',now()),
 ('10000000-0000-0000-0000-000000000022','Open Mic','Stand-up comedy',current_date+21,'20:00','Sala','Providencia','https://comedypass.online/h','https://comedypass.online/h',now());
set local role authenticated; select pg_temp.as_admin();
select pg_temp.ok(public.radarrisas_shadow_evaluate_v1() = 2, 'sombra evalúa los genéricos');
reset role;
select pg_temp.ok((select not ('show_not_identified' = any(reasons)) from public.radarrisas_shadow_decisions where candidate_id::text like '%021'), 'comediante en recinto es título válido');
select pg_temp.ok((select 'show_not_identified' = any(reasons) from public.radarrisas_shadow_decisions where candidate_id::text like '%022'), 'sin comediante identificado se retiene');
rollback to savepoint titulo;
set local role authenticated; select pg_temp.as_admin();
reset role;
select pg_temp.ok((select count(*) from public.events) = 0, 'la sombra no publica');
set local role authenticated; select pg_temp.as_admin();

-- Masiva: resultado por ficha; una rechazada no revierte las demás
create temp table r on commit drop as select public.radarrisas_admin_publish_candidates_v1(array[
 '10000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000003']::uuid[]) as j;
select pg_temp.ok((select array_agg((x->>'ok')::boolean order by x->>'id') from r, jsonb_array_elements(j) x) = '{t,f,f}', 'resultado por ficha: ' || (select j::text from r));
select pg_temp.ok((select (public.radarrisas_admin_publish_candidates_v1(array['10000000-0000-0000-0000-000000000002'::uuid], array['10000000-0000-0000-0000-000000000002'::uuid])->0->>'ok')::boolean), 'contradicción confirmada se publica');
select pg_temp.fails($q$select public.radarrisas_admin_publish_candidates_v1('{}')$q$, '22023');

-- Edición, concurrencia, retiro y protección frente a la automatización
create temp table e on commit drop as select (event->>'id')::uuid id, (event->>'updated_at')::timestamptz v from public.radarrisas_admin_list_events_v1('ana uno');
select pg_temp.ok((select count(*) from e) = 1, 'búsqueda');
select pg_temp.fails(format('select public.radarrisas_admin_update_event_v1(%L, now() - interval ''1 day'', %L)', (select id from e), '{"price_from":5}'), 'PT409');
select pg_temp.fails(format('select public.radarrisas_admin_update_event_v1(%L, %L, %L)', (select id from e), (select v from e), '{"slug":"x"}'), '22023');
update e set v = public.radarrisas_admin_update_event_v1(id, v, '{"price_from":2000,"availability_status":"sold_out"}');
reset role;
select pg_temp.ok((select sold_out and price_from = 2000 and manual_fields = '{availability,price_from}' from public.events where id = (select id from e)), 'edición manual');
select pg_temp.as_bot();
select public.radarrisas_apply_commercial_observation_v1(jsonb_build_object('observation_key','t1','event_id',(select id from e),'provider','Comedy Pass','availability_status','available','price_from',999,'attempted_at',now()+interval '1 min','verified_at',now()+interval '1 min'));
select pg_temp.ok((select sold_out and price_from = 2000 from public.events where id = (select id from e)), 'la automatización respeta lo manual');
select pg_temp.ok(public.radarrisas_set_candidate_identifiers_v1('10000000-0000-0000-0000-000000000003', '{"source_product_id":"123"}'), 'identificador en pendiente');
select pg_temp.ok(not public.radarrisas_set_candidate_identifiers_v1('10000000-0000-0000-0000-000000000001', '{"source_product_id":"9"}'), 'no toca aprobados');
set local role authenticated; select pg_temp.as_admin();
update e set v = (select updated_at from public.events where events.id = e.id);
reset role; update e set v = (select updated_at from public.events where events.id = e.id); set local role authenticated; select pg_temp.as_admin();
update e set v = public.radarrisas_admin_update_event_v1(id, v, '{"cancelled":true}');
select pg_temp.ok((select count(*) from public.radarrisas_admin_list_events_v1('aná ÚNO', 'cancelled')) = 1, 'cancelada y búsqueda sin tildes');
set local role anon; select set_config('request.jwt.claims', '{}', true);
select pg_temp.ok((select cancelled_at is not null from public.events where comedian = 'Ana Uno'), 'el público ve la cancelación');
reset role; set local role authenticated; select pg_temp.as_admin();
update e set v = public.radarrisas_admin_update_event_v1(id, v, '{"cancelled":false}');
select pg_temp.ok((select count(*) from public.radarrisas_admin_list_events_v1(null, 'cancelled')) = 0, 'cancelación reversible');
update e set v = public.radarrisas_admin_update_event_v1(id, v, '{"verified":false}');
select pg_temp.ok((select count(*) from public.radarrisas_admin_list_events_v1(null, 'hidden')) = 1, 'retirada visible solo en el panel');
set local role anon; select set_config('request.jwt.claims', '{}', true);
select pg_temp.ok((select count(*) from public.events) = 1, 'anónimo no ve la retirada');
reset role;
select pg_temp.ok((select count(*) from public.radarrisas_event_admin_history) = 4, 'historial');
rollback;
