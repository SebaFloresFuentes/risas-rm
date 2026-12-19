-- Línea B (archivado automático): límites exactos, hora nula, cambios de fecha/hora, RLS y conservación de datos.
-- Todo ocurre en UNA transacción (now() es estable) y se revierte al final; PostgreSQL aislado, sin red.
\set ON_ERROR_STOP on
begin;
create temp table t_ev (slug text primary key, expect boolean not null, note text);
grant select, insert on t_ev to public;

-- Instante local de referencia (America/Santiago), fijo durante la transacción.
create temp table t_now as select (now() at time zone 'America/Santiago') as local_now;
grant select on t_now to public;

create function pg_temp.add_ev(p_slug text, p_offset interval, p_expect boolean, p_note text, p_verified boolean default true, p_minute boolean default false) returns void language plpgsql as $f$
declare s timestamp;
begin
  select case when p_minute then date_trunc('minute', local_now) else local_now end + p_offset into s from t_now;
  insert into public.events (id, comedian, show, event_date, event_time, venue, comuna, slug, verified, sold_out, price_from, organizer, source_url, featured, ticket_url)
  values (gen_random_uuid(), 'C-' || p_slug, 'Show B', s::date, s::time, 'Sala B', 'Providencia', p_slug, p_verified, false, 9000, 'Org B', 'https://example.test/' || p_slug, false, 'https://tickets.example.test/' || p_slug);
  insert into t_ev values (p_slug, p_expect, p_note);
end $f$;

-- Casos de umbral (offset = inicio respecto de ahora; el margen es 120 min).
select pg_temp.add_ev('b-futuro-3h',        interval '3 hours',                          false, 'evento futuro');
select pg_temp.add_ev('b-recien-iniciado',  interval '-30 seconds',                      false, 'recién iniciado');
select pg_temp.add_ev('b-119m',             interval '-119 minutes',                     false, '119 minutos');
select pg_temp.add_ev('b-119m59s',          interval '-119 minutes -59 seconds',         false, '119 min 59 s');
select pg_temp.add_ev('b-120m-menos-1us',   interval '-120 minutes +1 microsecond',      false, '1 µs antes del umbral');
select pg_temp.add_ev('b-120m-exacto',      interval '-120 minutes',                     true,  '120 minutos exactos (<=)');
select pg_temp.add_ev('b-120m-mas-1us',     interval '-120 minutes -1 microsecond',      true,  '1 µs después del umbral');
select pg_temp.add_ev('b-5h',               interval '-5 hours',                         true,  'posterior al umbral');
select pg_temp.add_ev('b-3-dias',           interval '-3 days',                          true,  'muy posterior');
select pg_temp.add_ev('b-3-dias-no-verif',  interval '-3 days',                          true,  'finalizada no verificada (también se archiva)', false);
-- Horas con precisión de minuto (como los datos reales): también se contrastan con el sitio.
select pg_temp.add_ev('m-futuro',   interval '2 hours',    false, 'minuto: futuro', true, true);
select pg_temp.add_ev('m-119',      interval '-119 minutes', false, 'minuto: 119 min', true, true);
select pg_temp.add_ev('m-120',      interval '-120 minutes', true,  'minuto: 120 min', true, true);
select pg_temp.add_ev('m-121',      interval '-121 minutes', true,  'minuto: 121 min', true, true);
select pg_temp.add_ev('m-ahora',    interval '0 minutes',    false, 'minuto: inicia este minuto', true, true);
insert into public.events (id, comedian, show, event_date, event_time, venue, comuna, slug, verified, archived_at, ticket_url)
values (gen_random_uuid(), 'C-prev', 'Show B', '2026-01-10', '21:00', 'Sala B', 'Providencia', 'b-ya-archivada', true, '2026-01-11 12:00:00+00', 'https://tickets.example.test/prev');
insert into t_ev values ('b-ya-archivada', true, 'previamente archivada: conserva su archived_at');

-- Hora nula (la columna es NOT NULL en producción; rama defensiva de la v2): se prueba quitando la restricción solo dentro de la transacción.
alter table public.events alter column event_time drop not null;
insert into public.events (id, comedian, show, event_date, event_time, venue, comuna, slug, verified, ticket_url)
select gen_random_uuid(), 'C-' || v.slug, 'Show B', ((select local_now from t_now)::date + v.d), null, 'Sala B', 'Providencia', v.slug, true, 'https://tickets.example.test/' || v.slug
from (values ('b-null-ayer', -1), ('b-null-hoy', 0), ('b-null-manana', 1)) v(slug, d);
insert into t_ev values ('b-null-ayer', true, 'sin hora, día anterior (terminó a las 00:00)'), ('b-null-hoy', false, 'sin hora, hoy'), ('b-null-manana', false, 'sin hora, mañana');

-- Huella de todo salvo archived_at/updated_at, y recuentos.
create temp table t_before as select id, md5((to_jsonb(e) - 'archived_at' - 'updated_at')::text) h, archived_at, updated_at from public.events e;
create temp table t_counts as select (select count(*) from public.events) ne, (select count(*) from public.events_archive) na;
grant select on t_before, t_counts to public;

-- Ejecución como la automatización.
set local role radarrisas_automation;
select set_config('request.jwt.claims', '{"role":"radarrisas_automation","sub":"00000000-0000-4000-8000-0000000000b1"}', true) \g /dev/null
create temp table t_r1 as select public.radarrisas_archive_finished_performances_v2() n;
create temp table t_r2 as select public.radarrisas_archive_finished_performances_v2() n;
reset role;
do $$ declare bad text; begin
  select string_agg(t.slug || ' (' || t.note || ')', '; ') into bad from t_ev t join public.events e on e.slug = t.slug where (e.archived_at is not null) <> t.expect;
  if bad is not null then raise exception 'archivado distinto del esperado: %', bad; end if;
  if (select n from t_r1) <> (select count(*) from t_ev where expect) - 1 then raise exception 'primera pasada archivó % (esperadas %)', (select n from t_r1), (select count(*) from t_ev where expect) - 1; end if;
  if (select n from t_r2) <> 0 then raise exception 'segunda ejecución no es idempotente'; end if;
  if (select archived_at from public.events where slug = 'b-ya-archivada') <> '2026-01-11 12:00:00+00' then raise exception 'reescribió archived_at previo'; end if;
  if (select count(*) from public.events) <> (select ne from t_counts) or (select count(*) from public.events_archive) <> (select na from t_counts) then raise exception 'se borraron o copiaron eventos'; end if;
  if exists (select 1 from public.events e join t_before b using (id) where md5((to_jsonb(e) - 'archived_at' - 'updated_at')::text) <> b.h) then raise exception 'cambió un campo ajeno al archivado'; end if;
  if exists (select 1 from public.events e join t_before b using (id) where e.archived_at is null and e.updated_at <> b.updated_at) then raise exception 'tocó updated_at de una función no archivada'; end if;
  if exists (select 1 from public.events e join t_before b using (id) where b.archived_at is not null and (e.archived_at, e.updated_at) is distinct from (b.archived_at, b.updated_at)) then raise exception 'tocó una función ya archivada'; end if;
  if exists (select 1 from public.events where slug ~ '^(b|m)-' and ticket_url is null) then raise exception 'borró un enlace de compra del historial'; end if;
end $$;

-- RLS: anon solo ve verificadas NO archivadas (cartelera); la ficha pública conserva las archivadas.
set local role anon;
do $$ begin
  if exists (select 1 from public.events where archived_at is not null) then raise exception 'anon ve archivadas en la tabla'; end if;
  if exists (select 1 from public.events where verified is not true) then raise exception 'anon ve no verificadas'; end if;
  if (select count(*) from public.events where slug ~ '^(b|m)-') <> (select count(*) from t_ev t where not t.expect) then raise exception 'cartelera anónima distinta de las no archivadas verificadas'; end if;
  if (select archived_at is null from public.radarrisas_public_event_v1('b-120m-exacto')) then raise exception 'ficha archivada no disponible'; end if;
end $$;
reset role;

-- Cambios de fecha y hora tras la primera pasada.
update public.events set event_date = (select local_now::date + 10 from t_now) where slug = 'b-120m-mas-1us';   -- archivada que se «reprograma»
update public.events set event_time = null, event_date = (select local_now::date - 2 from t_now) where slug = 'b-null-hoy'; -- no archivada que pasa al pasado
insert into public.events (id, comedian, show, event_date, event_time, venue, comuna, slug, verified, ticket_url)
values (gen_random_uuid(), 'C-reprog', 'Show B', (select local_now::date - 1 from t_now), '23:59', 'Sala B', 'Providencia', 'b-reprog-pasado', true, 'u');
update public.events set event_date = (select local_now::date + 5 from t_now) where slug = 'b-reprog-pasado';  -- finalizada que se mueve al futuro antes de archivarse
set local role radarrisas_automation;
select set_config('request.jwt.claims', '{"role":"radarrisas_automation","sub":"00000000-0000-4000-8000-0000000000b1"}', true) \g /dev/null
create temp table t_r3 as select public.radarrisas_archive_finished_performances_v2() n;
reset role;
do $$ begin
  if (select n from t_r3) <> 1 then raise exception 'tercera pasada: se esperaba 1 (la que pasó al pasado), hubo %', (select n from t_r3); end if;
  if (select archived_at is null from public.events where slug = 'b-120m-mas-1us') then raise exception 'una archivada se reactivó al cambiar su fecha'; end if;
  if (select archived_at is not null from public.events where slug = 'b-reprog-pasado') then raise exception 'archivó una función reprogramada al futuro'; end if;
  if (select archived_at is null from public.events where slug = 'b-null-hoy') then raise exception 'no archivó la función sin hora movida al pasado'; end if;
end $$;

-- Salida para el contraste con el sitio (isPerformanceFinished) antes de revertir.
select 'ROW|' || e.slug || '|' || e.event_date || '|' || coalesce(e.event_time::text, '') || '|' || (e.archived_at is not null)
from public.events e where e.slug in (select slug from t_ev) and e.slug not in ('b-120m-mas-1us', 'b-null-hoy') order by e.slug;
select 'NOW|' || to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"');
rollback;
select 'archive-boundaries: ok';
