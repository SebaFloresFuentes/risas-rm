-- Require evidence for the original day/month, not confirmation of the year.
-- Incremental: preserves the applied 202612010002 migration unchanged.
begin;
do $patch$
declare definition text; old text; replacement text;
begin
 select pg_get_functiondef('private.radarrisas_evaluation_context_v1(uuid,timestamptz)'::regprocedure) into definition;
 old := $old$ begin original:=(f->'original_date'->>'value')::jsonb; exception when invalid_text_representation then original:=null; end;$old$;
 replacement := $new$ if f->'original_date'->>'status'='confirmed' then
  begin original:=(f->'original_date'->>'value')::jsonb; exception when invalid_text_representation then original:=null; end;
 else original:=null; end if;$new$;
 if position(old in definition)=0 then raise exception 'Definición del constructor inesperada'; end if;
 execute replace(definition,old,replacement);
end $patch$;
commit;
