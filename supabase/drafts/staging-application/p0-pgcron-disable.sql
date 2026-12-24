-- REVERSIÓN de la habilitación. ATENCIÓN: eliminar la extensión borra TODOS los jobs. Solo si cron.job solo contiene el job de archivado
-- (o está vacío) y tras revertir 202612190001.
begin;
do $$ begin
  if exists (select 1 from cron.job where jobname <> 'radarrisas-archive-expired-events') then raise exception 'Hay otros jobs: no se elimina pg_cron' using errcode = '55000'; end if;
  if exists (select 1 from cron.job where jobname = 'radarrisas-archive-expired-events') then raise exception 'Revertir antes 202612190001 (el job existe)' using errcode = '55000'; end if;
end $$;
drop extension pg_cron;
commit;
