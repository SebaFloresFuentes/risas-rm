-- ESCRITURA CONTROLADA: primer ciclo manual (el job sigue en pausa). Uso: psql -v expected=<n> -f ...
-- Aborta y no confirma si el número de eventos archivados difiere del esperado por la consulta de elegibilidad.
begin;
set local lock_timeout = '5s';
select set_config('p0.expected', :'expected', true);
do $$ declare v integer; e integer := current_setting('p0.expected')::integer; begin
  v := private.radarrisas_archive_finished_v1();
  if v <> e then raise exception 'Archivó % eventos y se esperaban %: se revierte', v, e using errcode = '22023'; end if;
  raise notice 'primer ciclo manual: % eventos archivados', v;
end $$;
commit;
