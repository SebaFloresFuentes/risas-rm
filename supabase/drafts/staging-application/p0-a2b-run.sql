-- A2b: ejecución manual ÚNICA del primer ciclo de archivado. Uso: psql -v expected_n=<n> -v expected_md5=<md5> -f ...
-- expected_* provienen de la fase «eligible» revisada por el propietario. Una sola transacción: o todo (archivado + marca) o nada.
begin;
set local lock_timeout = '5s';
-- Serializa: bloquea escrituras concurrentes sobre events (lecturas siguen) durante elegibilidad, huellas y archivado.
-- Si no se obtiene el bloqueo en 5 s la transacción falla (55P03) sin cambios.
lock table public.events in share row exclusive mode;
select set_config('p0.n', :'expected_n', true), set_config('p0.md5', :'expected_md5', true) as _ \gset
create temp table p0_snap_a on commit drop as
select 'events_editorial'::text as k, md5(coalesce(string_agg((to_jsonb(e) - 'archived_at' - 'updated_at')::text, '|' order by e.id), '')) as v from public.events e
union all select 'events_archive_state', md5(coalesce(string_agg(e.id::text || ':' || coalesce(e.archived_at::text, '-') || ':' || e.updated_at::text, '|' order by e.id), '')) from public.events e
union all select 'events_archive_table', md5(coalesce(string_agg(t::text, '|' order by t::text), '')) from public.events_archive t
union all select 'candidates', md5(coalesce(string_agg(to_jsonb(c)::text, '|' order by c.id), '')) from public.event_candidates c
union all select 'identity_links', md5(coalesce(string_agg(to_jsonb(l)::text, '|' order by l.id), '')) from public.event_candidate_identity_links l
union all select 'identity_syncs', md5(coalesce(string_agg(to_jsonb(s)::text, '|' order by s.id), '')) from public.event_candidate_identity_syncs s
union all select 'decisions', md5(coalesce(string_agg(to_jsonb(d)::text, '|' order by d.id), '')) from public.automatic_publishing_decisions d
union all select 'config', md5(coalesce(string_agg(to_jsonb(c)::text, '|'), '')) from public.automatic_publishing_config c
union all select 'config_history', md5(coalesce(string_agg(to_jsonb(h)::text, '|' order by h.revision), '')) from public.automatic_publishing_config_history h;
create temp table p0_elig on commit drop as
  select e.id from public.events e
   where e.archived_at is null
     and (case when e.event_time is null then ((e.event_date + 1)::timestamp at time zone 'America/Santiago')
               else ((e.event_date + e.event_time) at time zone 'America/Santiago') + interval '120 minutes' end) <= now();
do $$
declare v_n integer; v_md5 text; v_fn regprocedure := to_regprocedure('private.radarrisas_archive_finished_v1(timestamp with time zone)');
begin
  if v_fn is null or not exists (select 1 from supabase_migrations.schema_migrations where version = '202612190001') then
    raise exception 'A2b: 202612190001 no está aplicada y registrada (A2a primero)' using errcode = '55000'; end if;
  if coalesce(obj_description(v_fn, 'pg_proc'), '') like 'P0-A2B|%' then raise exception 'A2b: ya fue ejecutada (marca presente): NO se repite' using errcode = '55000'; end if;
  if (select count(*) from cron.job) <> 1 or not exists (select 1 from cron.job where jobname = 'radarrisas-archive-expired-events' and not active) then
    raise exception 'A2b: el job debe existir una sola vez y estar INACTIVO' using errcode = '55000'; end if;
  select count(*), md5(coalesce(string_agg(id::text, ',' order by id), '')) into v_n, v_md5 from p0_elig;
  if v_n <> current_setting('p0.n')::integer or v_md5 <> current_setting('p0.md5') then
    raise exception 'A2b: la elegibilidad cambió (esperados %, actuales %; md5 esperado %, actual %): se detiene sin cambios', current_setting('p0.n'), v_n, current_setting('p0.md5'), v_md5 using errcode = '22023'; end if;
end $$;
create temp table p0_nonelig_before on commit drop as
  select md5(coalesce(string_agg(e.id::text || ':' || coalesce(e.archived_at::text, '-') || ':' || e.updated_at::text, '|' order by e.id), '')) as v from public.events e where e.id not in (select id from p0_elig);
select private.radarrisas_archive_finished_v1() as ran \gset
select set_config('p0.ran', :'ran', true) as _ \gset
create temp table p0_snap_b on commit drop as
select 'events_editorial'::text as k, md5(coalesce(string_agg((to_jsonb(e) - 'archived_at' - 'updated_at')::text, '|' order by e.id), '')) as v from public.events e
union all select 'events_archive_state', md5(coalesce(string_agg(e.id::text || ':' || coalesce(e.archived_at::text, '-') || ':' || e.updated_at::text, '|' order by e.id), '')) from public.events e
union all select 'events_archive_table', md5(coalesce(string_agg(t::text, '|' order by t::text), '')) from public.events_archive t
union all select 'candidates', md5(coalesce(string_agg(to_jsonb(c)::text, '|' order by c.id), '')) from public.event_candidates c
union all select 'identity_links', md5(coalesce(string_agg(to_jsonb(l)::text, '|' order by l.id), '')) from public.event_candidate_identity_links l
union all select 'identity_syncs', md5(coalesce(string_agg(to_jsonb(s)::text, '|' order by s.id), '')) from public.event_candidate_identity_syncs s
union all select 'decisions', md5(coalesce(string_agg(to_jsonb(d)::text, '|' order by d.id), '')) from public.automatic_publishing_decisions d
union all select 'config', md5(coalesce(string_agg(to_jsonb(c)::text, '|'), '')) from public.automatic_publishing_config c
union all select 'config_history', md5(coalesce(string_agg(to_jsonb(h)::text, '|' order by h.revision), '')) from public.automatic_publishing_config_history h;
do $$
declare v_diff text; v_after text;
begin
  if current_setting('p0.ran')::integer <> current_setting('p0.n')::integer then
    raise exception 'A2b: archivó % eventos y se esperaban %: se revierte', current_setting('p0.ran'), current_setting('p0.n') using errcode = '22023'; end if;
  select string_agg(a.k, ',') into v_diff from p0_snap_a a join p0_snap_b b using (k) where a.v is distinct from b.v and a.k <> 'events_archive_state';
  if v_diff is not null then raise exception 'A2b: cambió contenido que no debía cambiar (%): se revierte', v_diff using errcode = '22023'; end if;
  select md5(coalesce(string_agg(e.id::text || ':' || coalesce(e.archived_at::text, '-') || ':' || e.updated_at::text, '|' order by e.id), '')) into v_after from public.events e where e.id not in (select id from p0_elig);
  if v_after is distinct from (select v from p0_nonelig_before) then raise exception 'A2b: cambió el estado de archivado de eventos NO elegibles: se revierte' using errcode = '22023'; end if;
  if exists (select 1 from public.events e where e.id in (select id from p0_elig) and e.archived_at is null) then raise exception 'A2b: quedaron elegibles sin archivar' using errcode = '22023'; end if;
  execute format('comment on function private.radarrisas_archive_finished_v1(timestamp with time zone) is %L',
    'P0-A2B|n=' || current_setting('p0.n') || '|ids_md5=' || current_setting('p0.md5') || '|utc=' || to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'));
end $$;
select 'a2b|archivados|' || current_setting('p0.ran');
select 'a2b_id|' || id from p0_elig order by id;
select 'a2b_marca|' || obj_description(to_regprocedure('private.radarrisas_archive_finished_v1(timestamp with time zone)'), 'pg_proc');
commit;
