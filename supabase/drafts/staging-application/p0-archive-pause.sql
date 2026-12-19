-- ESCRITURA mínima de control: pausa el job de archivado inmediatamente después de aplicar 202612190001 (no crea otro job).
do $$ declare v_id bigint; begin
  select jobid into v_id from cron.job where jobname = 'radarrisas-archive-expired-events';
  if (select count(*) from cron.job where jobname = 'radarrisas-archive-expired-events') <> 1 then raise exception 'Se esperaba exactamente 1 job de archivado' using errcode = '55000'; end if;
  perform cron.alter_job(v_id, active := false);
end $$;
select 'archive_job|' || jobid || '|' || schedule || '|active=' || active || '|' || command from cron.job;
