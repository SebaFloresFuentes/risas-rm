-- ESCRITURA mínima: reactiva el MISMO job tras comprobar el primer ciclo.
do $$ declare v_id bigint; begin
  if (select count(*) from cron.job where jobname = 'radarrisas-archive-expired-events') <> 1 then raise exception 'Se esperaba exactamente 1 job de archivado' using errcode = '55000'; end if;
  select jobid into v_id from cron.job where jobname = 'radarrisas-archive-expired-events';
  perform cron.alter_job(v_id, active := true);
end $$;
select 'archive_job|' || jobid || '|' || schedule || '|active=' || active || '|' || command from cron.job;
select 'cron_jobs|' || count(*) from cron.job;
select 'cron_last_runs|' || coalesce(string_agg(status || '@' || start_time::text, ',' order by start_time desc), 'ninguna') from (select status, start_time from cron.job_run_details order by start_time desc limit 3) q;
