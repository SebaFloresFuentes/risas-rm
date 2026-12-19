-- A2a (dentro de la misma transacción, justo después de «begin;»): guardias y huellas previas.
set local lock_timeout = '5s';
do $$ begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '202612190001')
     or to_regprocedure('private.radarrisas_archive_finished_v1(timestamp with time zone)') is not null then
    raise exception 'A2a: la migración 202612190001 ya está registrada o aplicada: NO se repite' using errcode = '55000';
  end if;
  if to_regclass('cron.job') is null then raise exception 'A2a: pg_cron no está instalada (fase A1 primero)' using errcode = '55000'; end if;
end $$;
do $$ begin
  if (select count(*) from cron.job) <> 0 then raise exception 'A2a: ya existen jobs en cron.job: NO se continúa' using errcode = '55000'; end if;
end $$;
