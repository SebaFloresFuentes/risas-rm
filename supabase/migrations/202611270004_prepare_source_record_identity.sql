-- Preparación aditiva: todavía NO sustituye la protección de URL heredada.
-- Los registros existentes no se modifican ni se infieren sus identificadores.
begin;
alter table public.event_candidates
  add column if not exists source_namespace text,
  add column if not exists source_record_id text;

alter table public.event_candidates
  add constraint event_candidates_source_identity_pair_check check (
    (source_namespace is null and source_record_id is null)
    or (source_namespace is not null and source_record_id is not null
      and length(btrim(source_namespace)) between 1 and 100
      and length(btrim(source_record_id)) between 1 and 512)
  );

-- Identificador de origen y fecha/hora identifican la función del registro;
-- columnas nulas se tratan como iguales para evitar repetir fichas incompletas.
create unique index event_candidates_source_record_performance_idx
  on public.event_candidates (source_namespace, source_record_id, event_date, event_time)
  nulls not distinct
  where source_namespace is not null and source_record_id is not null;
commit;
