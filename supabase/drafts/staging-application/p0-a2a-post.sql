-- A2a (misma transacción, después del cuerpo de la migración y antes del commit): pausa, validación y REGISTRO atómicos.
-- Si cualquier comprobación falla, nada se confirma: ni el job ni los objetos ni el registro.
do $$ declare v_id bigint; begin
  if (select count(*) from cron.job where jobname = 'radarrisas-archive-expired-events') <> 1 then raise exception 'A2a: se esperaba exactamente 1 job de archivado' using errcode = '55000'; end if;
  select jobid into v_id from cron.job where jobname = 'radarrisas-archive-expired-events';
  perform cron.alter_job(v_id, active := false);
end $$;
create temp table p0_snap_b on commit drop as
select 'events_editorial'::text as k, md5(coalesce(string_agg((to_jsonb(e) - 'archived_at' - 'updated_at')::text, '|' order by e.id), '')) as v from public.events e
union all select 'events_archive_state', md5(coalesce(string_agg(e.id::text || ':' || coalesce(e.archived_at::text, '-') || ':' || e.updated_at::text, '|' order by e.id), '')) from public.events e
union all select 'events_archive_table', md5(coalesce(string_agg(t::text, '|' order by t::text), '')) from public.events_archive t
union all select 'candidates', md5(coalesce(string_agg(to_jsonb(c)::text, '|' order by c.id), '')) from public.event_candidates c
union all select 'identity_links', md5(coalesce(string_agg(to_jsonb(l)::text, '|' order by l.id), '')) from public.event_candidate_identity_links l
union all select 'identity_syncs', md5(coalesce(string_agg(to_jsonb(s)::text, '|' order by s.id), '')) from public.event_candidate_identity_syncs s
union all select 'decisions', md5(coalesce(string_agg(to_jsonb(d)::text, '|' order by d.id), '')) from public.automatic_publishing_decisions d
union all select 'config', md5(coalesce(string_agg(to_jsonb(c)::text, '|'), '')) from public.automatic_publishing_config c
union all select 'config_history', md5(coalesce(string_agg(to_jsonb(h)::text, '|' order by h.revision), '')) from public.automatic_publishing_config_history h
;
do $$ declare v_diff text; begin
  select string_agg(a.k, ',') into v_diff from p0_snap_a a join p0_snap_b b using (k) where a.v is distinct from b.v;
  if v_diff is not null then raise exception 'A2a: cambió contenido que no debía cambiar (%): se revierte', v_diff using errcode = '22023'; end if;
  if (select count(*) from cron.job) <> 1
     or not exists (select 1 from cron.job where jobname = 'radarrisas-archive-expired-events' and not active
                    and schedule = '*/15 * * * *' and command = 'SELECT private.radarrisas_archive_finished_v1();') then
    raise exception 'A2a: el job no quedó único, inactivo y con el comando esperado: se revierte' using errcode = '55000';
  end if;
  if to_regprocedure('private.radarrisas_archive_finished_v1(timestamp with time zone)') is null then raise exception 'A2a: falta la función de archivado' using errcode = '55000'; end if;
end $$;
-- Registro SOLO aquí, tras aplicar y validar, en la misma transacción: aplicada ⇔ registrada.
insert into supabase_migrations.schema_migrations (version, name) values ('202612190001', 'archive_finished_cron');
select 'archive_job|' || jobid || '|' || schedule || '|active=' || active || '|' || command from cron.job;
select 'a2a|registrada|202612190001';
