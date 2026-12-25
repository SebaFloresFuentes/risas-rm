-- Pruebas de 202612260001 sobre la base local desechable (con 202612240001 aplicada). Todo se revierte.
begin;
create function pg_temp.ok(c boolean, msg text) returns void language plpgsql as $$ begin if c is not true then raise exception 'FALLA: %', msg; end if; end $$;
create function pg_temp.fails(q text, state text) returns void language plpgsql as $$
begin execute q; raise exception 'FALLA: debía rechazarse: %', q;
exception when others then if sqlstate <> state then raise exception 'FALLA: % → % %', q, sqlstate, sqlerrm; end if; end $$;
create function pg_temp.as_bot() returns void language sql as $$ select set_config('request.jwt.claims', '{"role":"radarrisas_automation"}', true) $$;
create function pg_temp.see(venue text, price int default 1000, url text default 'https://comedypass.online/v1') returns jsonb language sql as $$
  select public.radarrisas_record_sightings_v1(jsonb_build_array(jsonb_build_object('source_url', url, 'event_date', (current_date+10)::text,
    'event_time', '20:00', 'comedian', 'Vera Uno', 'venue', venue, 'comuna', 'Providencia', 'price_from', price))) $$;
create function pg_temp.reasons() returns text[] language sql as $$
  select public.radarrisas_shadow_evaluate_v1(); select reasons from public.radarrisas_shadow_decisions where candidate_id = '20000000-0000-0000-0000-000000000001' $$;
grant execute on all functions in schema pg_temp to public;

insert into public.event_candidates (id, comedian, show, event_date, event_time, venue, comuna, ticket_url, source_url, source_checked_at, created_at, editorial_notes) values
 ('20000000-0000-0000-0000-000000000001','Vera Uno','Título corregido a mano',current_date+10,'20:00','Sala Uno','Providencia','https://comedypass.online/v1','https://comedypass.online/v1',now()-interval '3 days',now()-interval '3 days','nota editorial'),
 ('20000000-0000-0000-0000-000000000002','Vera Dos','x',current_date+10,'20:00','Sala','Providencia','https://comedypass.online/v2','https://comedypass.online/dup',now(),now(),null),
 ('20000000-0000-0000-0000-000000000003','Vera Tres','x',current_date+10,'20:00','Sala','Providencia','https://comedypass.online/v3','https://comedypass.online/dup',now(),now(),null);
create temp table antes on commit drop as select to_jsonb(c) j from public.event_candidates c where id::text like '2%';
grant select on antes to public;

set local role anon;
select pg_temp.fails($q$select public.radarrisas_record_sightings_v1('[]')$q$, '42501');
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ff","role":"authenticated"}', true);
select pg_temp.fails($q$select public.radarrisas_record_sightings_v1('[]')$q$, '42501');
select pg_temp.fails($q$select * from public.radarrisas_candidate_sightings$q$, '42501');
reset role;

select pg_temp.as_bot();
select pg_temp.ok('stale_source' = any(pg_temp.reasons()), 'sin observación, desactualizado');
select pg_temp.ok(pg_temp.see('Sala Uno') = '{"recorded":1,"changed":0,"unmatched":0,"ambiguous":0}', 'primera observación no es cambio');
select pg_temp.ok(not pg_temp.reasons() && array['stale_source','source_changed'], 'la observación renueva la vigencia del mismo día');
select pg_temp.ok(pg_temp.see('Sala Uno') ->> 'changed' = '0', 'repetir no es cambio');
select pg_temp.ok(pg_temp.see(null, 2000) ->> 'changed' = '1', 'cambio de precio registrado');
select pg_temp.ok((select observed->>'venue' = 'Sala Uno' and seen_count = 3 and changes ? 'price_from' from public.radarrisas_candidate_sightings), 'un dato ausente no borra el anterior');
select pg_temp.ok(not 'source_changed' = any(pg_temp.reasons()), 'el precio no frena');
select pg_temp.ok(pg_temp.see('Sala Nueva', 2000) ->> 'changed' = '1', 'cambio de recinto');
select pg_temp.ok('source_changed' = any(pg_temp.reasons()), 'cambio material frena');
select pg_temp.ok((select jsonb_agg(to_jsonb(c) order by id) from public.event_candidates c where id::text like '2%') = (select jsonb_agg(j order by j->>'id') from antes), 'candidatos intactos');
update public.event_candidates set venue = 'Sala Nueva' where id = '20000000-0000-0000-0000-000000000001';
select pg_temp.ok(not 'source_changed' = any(pg_temp.reasons()), 'corregido por el editor, deja de frenar');
select pg_temp.ok(pg_temp.see('Sala', 1, 'https://comedypass.online/dup') ->> 'ambiguous' = '1', 'URL compartida no identifica');
select pg_temp.ok(pg_temp.see('Sala', 1, 'https://comedypass.online/nada') ->> 'unmatched' = '1', 'desconocida no crea nada');
select pg_temp.ok((select count(*) from public.event_candidates where id::text like '2%') = 3 and (select count(*) from public.events) = 0, 'no crea ni publica');
rollback;
