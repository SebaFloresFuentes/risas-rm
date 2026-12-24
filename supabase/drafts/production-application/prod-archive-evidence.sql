-- SOLO LECTURA. Evidencia del criterio (e): el job de archivado vigente, sus ejecuciones y los últimos eventos archivados (identificador, fecha, hora, instante UTC).
-- No contiene credenciales ni datos personales. La decisión la toma scripts/check-production-promotion.mjs al validar este archivo (regla: inicio + 120 min en America/Santiago).
set default_transaction_read_only = on;
begin read only;
select 'cron|' || j.jobname || '|' || j.schedule || '|' || case when j.active then 't' else 'f' end || '|' || replace(replace(j.command, E'\n', ' '), '|', '/')
  from cron.job j where j.jobname = 'radarrisas-archive-expired-events';
select 'cron_run|' || d.runid || '|' || d.status || '|' || to_char(d.start_time at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') || '|' || coalesce(to_char(d.end_time at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), '')
  from cron.job_run_details d join cron.job j on j.jobid = d.jobid
 where j.jobname = 'radarrisas-archive-expired-events' order by d.start_time desc limit 200;
select 'archived|' || e.id || '|' || e.event_date || '|' || e.event_time || '|' || to_char(e.archived_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
  from public.events e where e.archived_at is not null and e.event_time is not null order by e.archived_at desc limit 200;
-- Archivado incompleto: vencidos (más 20 min de holgura) que siguen sin archivar. Cálculo propio; no llama a la función de archivado.
select 'overdue|' || count(*) from public.events e where e.archived_at is null
   and now() > (case when e.event_time is null then ((e.event_date + 1)::timestamp at time zone 'America/Santiago')
                     else ((e.event_date + e.event_time) at time zone 'America/Santiago') + interval '120 minutes' end) + interval '20 minutes';
rollback;
