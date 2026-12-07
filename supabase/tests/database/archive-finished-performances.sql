-- Pruebas de 202612070003 y 202612070004 en PostgreSQL aislado.
-- Las horas se fijan respecto de now() en America/Santiago.
\set ON_ERROR_STOP on

insert into public.events (id, comedian, show, event_date, event_time, venue, comuna, slug, verified, sold_out, price_from, organizer, source_url, featured)
select v.id::uuid, v.comedian, 'Show E', (v.local_start)::date, (v.local_start)::time, 'Sala E', 'Providencia', v.slug, v.verified, v.sold_out, 9000, 'Organizador E', 'https://example.test/' || v.slug, false
from (
  select '00000000-0000-4000-8000-0000000e0001' id, 'Termino' comedian, 'e-terminada' slug, true verified, true sold_out,
         date_trunc('minute', (now() at time zone 'America/Santiago') - interval '121 minutes') local_start
  union all select '00000000-0000-4000-8000-0000000e0002', 'Margen', 'e-en-margen', true, false,
         date_trunc('minute', (now() at time zone 'America/Santiago') - interval '119 minutes')
  union all select '00000000-0000-4000-8000-0000000e0003', 'Futura', 'e-futura', true, false,
         date_trunc('minute', (now() at time zone 'America/Santiago') + interval '3 hours')
  union all select '00000000-0000-4000-8000-0000000e0004', 'Ayer', 'e-ayer-oculta', false, false,
         date_trunc('minute', (now() at time zone 'America/Santiago') - interval '30 hours')
) v;
-- Medianoche (America/Santiago): una función de ayer a las 23:59 termina hoy a
-- las 01:59; una de hoy a las 23:59 nunca está terminada. (events.event_time es
-- NOT NULL: la rama «sin hora» de la v2 es solo defensiva.)
insert into public.events (id, comedian, show, event_date, event_time, venue, comuna, slug, verified, sold_out, price_from, organizer, source_url, featured)
select v.id::uuid, v.comedian, 'Show E', v.d, v.t, 'Sala E', 'Providencia', v.slug, true, false, 9000, 'Organizador E', 'https://example.test/' || v.slug, false
from (
  select '00000000-0000-4000-8000-0000000e0006' id, 'Trasnoche' comedian, 'e-cruza-medianoche' slug, ((now() at time zone 'America/Santiago')::date - 1) d, time '23:59' t
  union all select '00000000-0000-4000-8000-0000000e0008', 'Esta noche', 'e-hoy-2359', ((now() at time zone 'America/Santiago')::date), time '23:59'
) v;
create temp table e_midnight as select ((now() at time zone 'America/Santiago') >= ((now() at time zone 'America/Santiago')::date + time '01:59')) crossed;
grant select on e_midnight to public;
insert into public.events (id, comedian, show, event_date, event_time, venue, comuna, slug, verified, archived_at)
values ('00000000-0000-4000-8000-0000000e0005', 'Archivada', 'Show E', '2026-01-10', '21:00', 'Sala E', 'Providencia', 'e-ya-archivada', true, '2026-01-11 12:00:00+00');

create temp table e_before as
select id, md5(row(comedian, show, event_date, event_time, venue, comuna, slug, verified, sold_out, price_from, organizer, source_url, featured, ticket_url, image_url, availability_status, availability_evidence)::text) h, archived_at
from public.events;
grant select on e_before to public;
create temp table e_counts as select (select count(*) from public.events) n_events, (select count(*) from public.events_archive) n_archive;
grant select on e_counts to public;

-- Permisos: solo la automatización.
do $$ begin
  if has_function_privilege('anon', 'public.radarrisas_archive_finished_performances_v2()', 'execute')
     or has_function_privilege('authenticated', 'public.radarrisas_archive_finished_performances_v2()', 'execute')
     or has_function_privilege('service_role', 'public.radarrisas_archive_finished_performances_v2()', 'execute')
     or not has_function_privilege('radarrisas_automation', 'public.radarrisas_archive_finished_performances_v2()', 'execute')
  then raise exception 'archivo v2: privilegios inesperados'; end if;
  if not has_function_privilege('anon', 'public.radarrisas_public_event_v1(text)', 'execute')
     or has_function_privilege('radarrisas_automation', 'public.radarrisas_public_event_v1(text)', 'execute')
  then raise exception 'ficha pública: privilegios inesperados'; end if;
end $$;

-- El rol de automatización sin la reivindicación correcta es rechazado.
begin;
set local role radarrisas_automation;
select set_config('request.jwt.claims', '{"role":"authenticated"}', true) \g /dev/null
do $$ begin
  perform public.radarrisas_archive_finished_performances_v2();
  raise exception 'archivo v2: aceptó un rol no autorizado';
exception when insufficient_privilege then null; end $$;
rollback;

-- Primera pasada: solo la función terminada (y la de ayer, no verificada).
begin;
set local role radarrisas_automation;
select set_config('request.jwt.claims', '{"role":"radarrisas_automation","sub":"00000000-0000-4000-8000-0000000000e1"}', true) \g /dev/null
create temp table e_r1 as select public.radarrisas_archive_finished_performances_v2() n;
create temp table e_r2 as select public.radarrisas_archive_finished_performances_v2() n;
do $$ begin
  if (select n from e_r1) <> 2 + (select crossed::int from e_midnight) then
    raise exception 'archivo v2: primera pasada %, se esperaban %', (select n from e_r1), 2 + (select crossed::int from e_midnight);
  end if;
  if (select n from e_r2) <> 0 then raise exception 'archivo v2: no es idempotente'; end if;
end $$;
commit;

do $$ begin
  if (select archived_at is null from public.events where slug = 'e-terminada') then raise exception 'no archivó la función terminada'; end if;
  if (select archived_at is null from public.events where slug = 'e-ayer-oculta') then raise exception 'no archivó la función de ayer'; end if;
  if (select archived_at is not null from public.events where slug = 'e-en-margen') then raise exception 'archivó dentro del margen de 120 min'; end if;
  if (select archived_at is not null from public.events where slug = 'e-futura') then raise exception 'archivó una función futura'; end if;
  if (select archived_at is not null from public.events where slug = 'e-hoy-2359') then raise exception 'archivó una función de hoy que aún no empieza'; end if;
  if (select (archived_at is not null) <> (select crossed from e_midnight) from public.events where slug = 'e-cruza-medianoche') then
    raise exception 'función que cruza la medianoche: archivado distinto de inicio + 120 min';
  end if;
  -- Nunca reescribe ni desarchiva una ya archivada.
  if (select archived_at from public.events where slug = 'e-ya-archivada') <> '2026-01-11 12:00:00+00' then raise exception 'reescribió archived_at'; end if;
  -- Nada se borra ni se copia; los campos editoriales y comerciales quedan intactos.
  if (select count(*) from public.events) <> (select n_events from e_counts) then raise exception 'cambió el número de eventos'; end if;
  if (select count(*) from public.events_archive) <> (select n_archive from e_counts) then raise exception 'copió a events_archive'; end if;
  if exists (select 1 from public.events e join e_before b using (id)
             where md5(row(e.comedian, e.show, e.event_date, e.event_time, e.venue, e.comuna, e.slug, e.verified, e.sold_out, e.price_from, e.organizer, e.source_url, e.featured, e.ticket_url, e.image_url, e.availability_status, e.availability_evidence)::text) <> b.h)
  then raise exception 'cambiaron campos editoriales o comerciales'; end if;
  if not (select sold_out from public.events where slug = 'e-terminada') then raise exception 'perdió sold_out'; end if;
end $$;

-- Reactivación: ni la automatización ni anon ni authenticated pueden quitar archived_at.
do $$ declare r text; n int; begin
  foreach r in array array['radarrisas_automation','anon','authenticated'] loop
    begin
      execute format('set local role %I', r);
      update public.events set archived_at = null where slug = 'e-terminada';
      get diagnostics n = row_count;
      reset role;
      if n <> 0 then raise exception 'reactivación permitida para %', r; end if;
    exception when insufficient_privilege then reset role;
    end;
  end loop;
  if (select archived_at is null from public.events where slug = 'e-terminada') then raise exception 'la función se reactivó'; end if;
end $$;

-- Ficha pública: archivada y verificada visible por slug; sin columnas internas.
begin;
set local role anon;
do $$ declare r record; begin
  select * into r from public.radarrisas_public_event_v1('e-terminada');
  if r.id is null or r.archived_at is null or r.sold_out is not true then raise exception 'ficha archivada no disponible'; end if;
  if (select count(*) from public.radarrisas_public_event_v1('e-ayer-oculta')) <> 0 then raise exception 'expuso una ficha no verificada'; end if;
  if (select count(*) from public.radarrisas_public_event_v1('no-existe')) <> 0 then raise exception 'devolvió una ficha inexistente'; end if;
  if (select count(*) from public.radarrisas_public_event_v1(repeat('x', 201))) <> 0 then raise exception 'aceptó un slug demasiado largo'; end if;
  if (select count(*) from public.radarrisas_public_event_v1(null)) <> 0 then raise exception 'aceptó un slug nulo'; end if;
  -- La RLS de la tabla no cambia: la cartelera anónima no ve archivadas.
  if (select count(*) from public.events where archived_at is not null) <> 0 then raise exception 'la RLS expone archivadas'; end if;
end $$;
rollback;
do $$ begin
  if exists (select 1 from information_schema.routines r join information_schema.parameters p on p.specific_name = r.specific_name
             where r.routine_name = 'radarrisas_public_event_v1' and p.parameter_mode = 'OUT'
               and p.parameter_name in ('organizer', 'source_url', 'availability_evidence', 'availability_source', 'discovery_key', 'source_checked_at'))
  then raise exception 'la ficha pública expone columnas internas'; end if;
end $$;

select 'archive-finished: ok';
