begin;
set local role radarrisas_automation;
select set_config('request.jwt.claims', '{"role":"radarrisas_automation"}', true);
do $$
declare p jsonb := '{"idempotency_key":"fixture-incomplete-1","source_url":"https://example.com/incomplete","original_title":"Función de prueba","region_status":"rm"}'::jsonb;
  first_result jsonb;
  second_result jsonb;
begin
  first_result := public.radarrisas_ingest_incomplete_candidate_v1(p);
  second_result := public.radarrisas_ingest_incomplete_candidate_v1(p);
  if first_result->>'status' <> 'inserted' or second_result->>'status' <> 'existing_candidate'
    or first_result->>'id' <> second_result->>'id' then raise exception 'La ingesta no fue idempotente'; end if;
  begin
    perform public.radarrisas_ingest_incomplete_candidate_v1(p || '{"idempotency_key":"invalid","region_status":"unknown"}'::jsonb);
    raise exception 'Se aceptó región desconocida';
  exception when sqlstate '22023' then null; end;
end $$;
reset role;
update public.event_candidates set comuna = 'Providencia', editorial_notes = 'Corrección editorial' where discovery_key = 'fixture-incomplete-1';
set local role radarrisas_automation;
do $$
declare result jsonb;
begin
  result := public.radarrisas_ingest_incomplete_candidate_v1('{"idempotency_key":"fixture-incomplete-1","source_url":"https://example.com/incomplete","original_title":"Función de prueba","region_status":"rm","comuna":"Santiago"}'::jsonb);
  if result->>'status' <> 'existing_candidate' then raise exception 'Reejecución inesperada'; end if;
end $$;
reset role;
do $$ begin
  if not exists (select 1 from public.event_candidates where discovery_key = 'fixture-incomplete-1' and comuna = 'Providencia' and editorial_notes = 'Corrección editorial') then
    raise exception 'Se sobrescribió la corrección editorial';
  end if;
end $$;
rollback;
