-- Pruebas de 202612260002 sobre la base local desechable. Todo se revierte.
begin;
create function pg_temp.ok(c boolean, msg text) returns void language plpgsql as $$ begin if c is not true then raise exception 'FALLA: %', msg; end if; end $$;
create function pg_temp.d(u text) returns text language sql as $$ select public.radarrisas_trusted_domain_v1(u) $$;
create function pg_temp.reasons(n int) returns text[] language sql as $$
  select public.radarrisas_shadow_evaluate_v1();
  select reasons from public.radarrisas_shadow_decisions where candidate_id = ('30000000-0000-0000-0000-00000000000' || n)::uuid $$;
create function pg_temp.send(statuses jsonb, links jsonb default '[]') returns jsonb language sql as $$
  select public.radarrisas_record_source_checks_v1(jsonb_build_object('statuses', statuses, 'links', links)) $$;
create function pg_temp.st(status text, url text default 'https://www.palermoteatrobar.cl/event/a') returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('source','Palermo Teatro Bar','source_url',url,'event_date',(current_date+10)::text,'event_time','20:00','venue','Palermo Teatro Bar','status',status)) $$;

select pg_temp.ok(pg_temp.d('https://lacomedia.cl/e') = 'lacomedia.cl' and pg_temp.d('https://www.comediaticket.cl/e') = 'comediaticket.cl'
  and pg_temp.d('https://venta.ticketpro.cl/e') = 'ticketpro.cl', 'dominios y subdominios autorizados');
select pg_temp.ok(coalesce(pg_temp.d('https://lacomedia.cl.evil.com/e'), pg_temp.d('https://evillacomedia.cl/e'), pg_temp.d('http://lacomedia.cl/e'),
  pg_temp.d('https://lacomedia.cl@evil.com/e'), pg_temp.d('https://otro.comedypass.online/e')) is null, 'imitaciones rechazadas');

insert into public.event_candidates (id, comedian, show, event_date, event_time, venue, comuna, ticket_url, source_url, source_checked_at) values
 ('30000000-0000-0000-0000-000000000001','Vera Uno','Uno',current_date+10,'20:00','Palermo Teatro Bar','Providencia','https://lacomedia.cl/e/a','https://www.palermoteatrobar.cl/event/a',now()),
 ('30000000-0000-0000-0000-000000000002','Vera Dos','Dos',current_date+10,'20:00','Palermo Teatro Bar','Providencia','https://comedypass.online/b','https://comedypass.online/b',now());

set local role anon;
do $$ begin perform public.radarrisas_record_source_checks_v1('{}'); raise exception 'FALLA: anónimo'; exception when insufficient_privilege then null; end $$;
do $$ begin perform 1 from public.radarrisas_link_checks; raise exception 'FALLA: lectura anónima'; exception when insufficient_privilege then null; end $$;
reset role;
select set_config('request.jwt.claims', '{"role":"radarrisas_automation"}', true);

select pg_temp.ok('redirect_not_verified' = any(pg_temp.reasons(1)) and not 'unofficial_link' = any(pg_temp.reasons(1)), 'sin comprobar el destino, retenido');
select pg_temp.send('[]', '[{"ticket_url":"https://lacomedia.cl/e/a","ok":true,"final_url":"https://evil.com/x"}]');
select pg_temp.ok('redirect_not_verified' = any(pg_temp.reasons(1)), 'destino ajeno no vale');
select pg_temp.send('[]', '[{"ticket_url":"https://lacomedia.cl/e/a","ok":true,"final_url":"https://lacomedia.cl/e/a2"}]');
select pg_temp.ok(not 'redirect_not_verified' = any(pg_temp.reasons(1)), 'destino comprobado');
select pg_temp.send(pg_temp.st('cancelled'));
select pg_temp.ok('cancelled' = any(pg_temp.reasons(1)) and 'cancelled' = any(pg_temp.reasons(2)), 'cancelada, también para otra fuente en ese horario');
select pg_temp.send(pg_temp.st('sold_out'));
select pg_temp.ok('sold_out' = any(pg_temp.reasons(1)) and not 'cancelled' = any(pg_temp.reasons(1)), 'agotada reemplaza a cancelada');
select pg_temp.send(pg_temp.st('active'));
select pg_temp.ok(not pg_temp.reasons(1) && array['sold_out','cancelled'], 'vuelve a estar vigente');
rollback;
