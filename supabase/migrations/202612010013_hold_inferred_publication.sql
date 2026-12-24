-- Temporary MVP release gate. This does not change date inference, manual
-- review, or the shared informational policy. Remove only in a later,
-- separately reviewed migration after the inferred path is validated.
begin;
do $migration$
declare definition text; updated text;
  marker constant text := '  f:=o.evidence->''fields'';';
  replacement constant text := E'  f:=o.evidence->''fields'';\n  if o.date_status is distinct from ''confirmed'' then reasons:=reasons||''"mvp_date_not_confirmed"''::jsonb; end if;';
begin
  select pg_get_functiondef('public.radarrisas_publish_verified_candidate_v1(uuid,uuid)'::regprocedure) into definition;
  if position('mvp_date_not_confirmed' in definition)>0 or position(marker in definition)=0 or
     length(definition)-length(replace(definition,marker,''))<>length(marker) then
    raise exception 'La definición del motor no coincide con la base validada';
  end if;
  updated:=replace(definition,marker,replacement);
  execute updated;
  if position('mvp_date_not_confirmed' in pg_get_functiondef('public.radarrisas_publish_verified_candidate_v1(uuid,uuid)'::regprocedure))=0 then
    raise exception 'No se instaló el bloqueo temporal';
  end if;
end $migration$;
commit;
