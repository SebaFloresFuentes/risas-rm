-- SOLO LECTURA. Eventos que archivaría el primer ciclo de 202612190001 (misma regla que
-- private.radarrisas_archive_finished_v1). Columnas que CAMBIARÍAN: solo archived_at y updated_at.
select e.id, e.event_date, e.event_time,
       (case when e.event_time is null then ((e.event_date + 1)::timestamp at time zone 'America/Santiago') else ((e.event_date + e.event_time) at time zone 'America/Santiago') end) as inicio_utc,
       (case when e.event_time is null then ((e.event_date + 1)::timestamp at time zone 'America/Santiago') else ((e.event_date + e.event_time) at time zone 'America/Santiago') + interval '120 minutes' end) as archivable_desde_utc
  from public.events e
 where e.archived_at is null
   and (case when e.event_time is null then ((e.event_date + 1)::timestamp at time zone 'America/Santiago') else ((e.event_date + e.event_time) at time zone 'America/Santiago') + interval '120 minutes' end) <= now()
 order by archivable_desde_utc, e.id;
