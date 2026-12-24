-- Local candidate migration. Applying it to staging requires separate approval.
-- Explicit year corroboration is an alternative, never a requirement.
begin;
do $patch$
declare definition text; marker text; replacement text;
begin
 select pg_get_functiondef('private.radarrisas_evaluation_context_v1(uuid,timestamptz)'::regprocedure) into definition;
 marker := $m$  'upcoming_evidence',f->'active_upcoming_listing'$m$;
 replacement := $r$  'verified_explicit_year',coalesce(v.result='verified' and v.checked_at<=p_at and v.expires_at>p_at and v.observation_hash=o.payload_hash and v.conflicts='[]'::jsonb and v.attributes->>'event_date'=c.event_date::text and v.attributes->>'event_time'=to_char(c.event_time,'HH24:MI') and exists(select 1 from private.radarrisas_verifier_principals vp where vp.user_id=v.verifier_user_id and vp.enabled) and exists(select 1 from public.event_verified_year_evidence y where y.verification_id=v.id and y.verifier_user_id=v.verifier_user_id and y.method='explicit_year_from_source'),false),
  'upcoming_evidence',f->'active_upcoming_listing'$r$;
 if position(marker in definition)=0 or position('verified_explicit_year' in definition)>0 then raise exception 'Constructor de contexto inesperado'; end if;
 definition:=replace(definition,marker,replacement);
 -- A stated weekday is not required, but a contradictory one must not be
 -- ignored, including when a separately verified explicit year is available.
 marker := $m$  'no_conflicts',jsonb_typeof(o.evidence->'conflicts')='array'$m$;
 replacement := $r$  'no_conflicts',(not exists(select 1 from (select regexp_match(public.radarrisas_match_text_v1(f->'title'->>'value'), E'\\m(lunes|martes|miercoles|jueves|viernes|sabado|domingo)\\s+([0-9]{1,2})\\M') as m) weekday where o.date_status='inferred' and weekday.m is not null and (weekday.m)[2]::integer=extract(day from c.event_date)::integer and (weekday.m)[1]<>(array['domingo','lunes','martes','miercoles','jueves','viernes','sabado'])[extract(dow from c.event_date)::integer+1])) and (o.id is null or jsonb_typeof(o.evidence->'conflicts')='array') and not (nullif(commune_key,'') is not null and ((venue_key in ('club san miguel','club de san miguel','el club san miguel') and commune_key<>'san miguel') or (venue_key='palermo teatro bar' and commune_key<>'providencia')))$r$;
 if position(marker in definition)=0 then raise exception 'Control de contradicciones inesperado'; end if;
 execute replace(definition,marker,replacement);
 select pg_get_functiondef('private.radarrisas_informational_v1(jsonb,text,timestamptz)'::regprocedure) into definition;
 marker := $m$    if d is not null and jsonb_typeof(original)='object'$m$;
 replacement := $r$    if p_context->'verified_explicit_year'='true'::jsonb then null;
    elsif d is not null and jsonb_typeof(original)='object'$r$;
 if position(marker in definition)=0 or position('verified_explicit_year' in definition)>0 then raise exception 'Evaluador informativo inesperado'; end if;
 execute replace(definition,marker,replacement);
end $patch$;
commit;
