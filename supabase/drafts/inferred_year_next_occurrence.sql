-- BORRADOR (solo local/staging; no es migración productiva). Recalculo en el
-- servidor del año inferido, con paridad exacta con scripts/lib/date-hypothesis.mjs
-- (hypothesizeDate con currentListing=true y sin weekday): la primera fecha
-- válida día/mes, en el año actual o el siguiente de America/Santiago en el
-- instante observado, que no sea anterior al día observado. Una función de hoy
-- nunca pasa al año siguiente (si ya empezó, performance_not_future la bloquea).
-- Sin fecha válida (p. ej. 29-02 sin bisiesto en ambos años) → null (revisión).
-- Lo prueba scripts/dev/test-inferred-year-parity.mjs.
begin;
create function public.radarrisas_next_occurrence_date_v1(p_day integer, p_month integer, p_observed_at timestamptz)
returns date
language plpgsql
immutable
strict
set search_path = ''
as $$
declare
  v_today date := (p_observed_at at time zone 'America/Santiago')::date;
  v_year integer := extract(year from v_today)::integer;
  v_candidate date;
  y integer;
begin
  if p_day < 1 or p_day > 31 or p_month < 1 or p_month > 12 then return null; end if;
  foreach y in array array[v_year, v_year + 1] loop
    begin
      v_candidate := make_date(y, p_month, p_day);
    exception when datetime_field_overflow or invalid_datetime_format then
      continue;
    end;
    if v_candidate >= v_today then return v_candidate; end if;
  end loop;
  return null;
end
$$;
revoke all on function public.radarrisas_next_occurrence_date_v1(integer, integer, timestamptz) from public, anon, authenticated, service_role;
commit;
