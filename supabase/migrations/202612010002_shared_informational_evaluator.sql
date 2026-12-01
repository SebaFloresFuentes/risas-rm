-- Incremental migration; production and staging require separate approval.
-- Context values are derived from persisted records on the effective path.
begin;
create or replace function private.radarrisas_informational_v1(
  p_context jsonb, p_mode text, p_at timestamptz
) returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  d date; t time; local_now timestamp; expected date; y integer;
  reasons jsonb := '[]'::jsonb; blocked boolean := false;
  required_key text; original jsonb;
begin
  if p_mode not in ('MANUAL','HYBRID','EXTENDED') or p_mode is null or p_at is null or jsonb_typeof(p_context) is distinct from 'object' then
    raise exception 'Contexto inválido' using errcode='22023';
  end if;
  local_now := p_at at time zone 'America/Santiago';
  begin
    d := (p_context->>'event_date')::date;
    t := (p_context->>'event_time')::time;
  exception when invalid_datetime_format or datetime_field_overflow then
    d := null; t := null;
  end;
  if d is null or t is null then
    reasons:=reasons||'"fecha_hora_validas"'::jsonb;
  elsif d+t <= local_now then
    reasons:=reasons||'"funcion_iniciada_o_finalizada"'::jsonb; blocked:=true;
  end if;
  if p_context->>'history' in ('historical_confirmed','duplicate_confirmed') or p_context->>'identity'='duplicate_confirmed' then
    reasons:=reasons||'"historico_o_duplicado"'::jsonb; blocked:=true;
  elsif p_context->>'history' is distinct from 'clear' then
    reasons:=reasons||'"historial_despejado"'::jsonb;
  end if;
  if coalesce(p_context->>'identity','unknown') not in ('source_record','corroborated') then
    reasons:=reasons||'"identidad_sin_ambiguedad"'::jsonb;
  end if;
  foreach required_key in array array['source_competent','comedy_confirmed','title_confirmed','editorial_identity','performance_identity','venue_confirmed','geography_confirmed','official_link','no_conflicts'] loop
    if p_context->required_key is distinct from 'true'::jsonb then reasons:=reasons||to_jsonb(required_key); end if;
  end loop;
  if p_context->>'date_status'='inferred' then
    original:=p_context->'original_date';
    if d is not null and jsonb_typeof(original)='object' and original->>'year' is null and original->>'day'=extract(day from d)::int::text and original->>'month'=extract(month from d)::int::text and p_context->'upcoming_evidence'='true'::jsonb then
      y:=extract(year from local_now)::int;
      begin expected:=make_date(y,extract(month from d)::int,extract(day from d)::int); exception when datetime_field_overflow then expected:=null; end;
      if expected is null or expected < local_now::date then
        begin expected:=make_date(y+1,extract(month from d)::int,extract(day from d)::int); exception when datetime_field_overflow then expected:=null; end;
      end if;
      if expected is distinct from d then reasons:=reasons||'"anio_admisible"'::jsonb; end if;
    else reasons:=reasons||'"anio_admisible"'::jsonb; end if;
  elsif p_context->>'date_status' is distinct from 'confirmed' then
    reasons:=reasons||'"anio_admisible"'::jsonb;
  end if;
  if p_mode='MANUAL' then reasons:=reasons||'"modo_manual"'::jsonb; end if;
  return jsonb_build_object('classification',case when blocked then 'blocked' when jsonb_array_length(reasons)>0 then 'review' else 'eligible' end,'reasons',reasons);
end $$;
revoke all on function private.radarrisas_informational_v1(jsonb,text,timestamptz) from public;

-- Derive the evaluation context exclusively from persisted server records.
-- Callers cannot supply this context to the publication RPC.
create or replace function private.radarrisas_evaluation_context_v1(p_candidate_id uuid,p_at timestamptz)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 c public.event_candidates%rowtype; o public.event_evidence_observations%rowtype;
 v public.event_source_verifications%rowtype; f jsonb; original jsonb;
 venue_key text; commune_key text; identity_state text := 'unknown'; history_state text := 'clear';
begin
 if p_candidate_id is null or p_at is null then raise exception 'Argumentos inválidos' using errcode='22023'; end if;
 select * into c from public.event_candidates where id=p_candidate_id;
 if not found then raise exception 'Candidato inexistente' using errcode='22023'; end if;
 select ev.* into v from public.event_source_verifications ev
 join public.event_evidence_links l on l.observation_id=ev.observation_id
 where l.candidate_id=c.id and l.relation='same_source_record' and ev.checked_at<=p_at
 order by ev.checked_at desc,case when ev.result='verified' then 1 else 0 end,ev.created_at desc,ev.id desc limit 1;
 if v.id is not null then select * into o from public.event_evidence_observations where id=v.observation_id; end if;
 f:=coalesce(o.evidence->'fields','{}'::jsonb);
 begin original:=(f->'original_date'->>'value')::jsonb; exception when invalid_text_representation then original:=null; end;
 venue_key:=public.radarrisas_match_text_v1(c.venue); commune_key:=public.radarrisas_match_text_v1(c.comuna);
 if o.id is not null and o.source=c.ticket_provider and o.source_record_id is not null and o.source_record_id=c.source_record_id and o.normalized_date=c.event_date and o.normalized_time=c.event_time then identity_state:='source_record'; end if;
 if coalesce(c.editorial_notes,'') ~* '(posible (duplicado|coincidencia)|possible_match)' or exists(
  select 1 from public.event_candidates x where x.id<>c.id and x.review_status in ('pending','approved') and x.event_time=c.event_time and extract(month from x.event_date)=extract(month from c.event_date) and extract(day from x.event_date)=extract(day from c.event_date) and
  ((public.radarrisas_match_text_v1(x.comedian)<>'' and public.radarrisas_match_text_v1(x.comedian)=public.radarrisas_match_text_v1(c.comedian)) or
   (public.radarrisas_match_text_v1(x.show)<>'' and public.radarrisas_match_text_v1(x.show)=public.radarrisas_match_text_v1(c.show) and (public.radarrisas_match_text_v1(x.venue)='' or public.radarrisas_match_text_v1(x.venue)=venue_key)) or (x.ticket_url is not null and x.ticket_url=c.ticket_url))
 ) then identity_state:='ambiguous'; end if;
 if exists(select 1 from public.events e where e.event_date=c.event_date and e.event_time=c.event_time and public.radarrisas_match_text_v1(e.comedian)=public.radarrisas_match_text_v1(c.comedian) and public.radarrisas_match_text_v1(e.show)=public.radarrisas_match_text_v1(c.show) and public.radarrisas_match_text_v1(e.venue)=venue_key)
 or exists(select 1 from public.events_archive e where e.event_date=c.event_date and e.event_time=c.event_time and public.radarrisas_match_text_v1(e.comedian)=public.radarrisas_match_text_v1(c.comedian) and public.radarrisas_match_text_v1(e.show)=public.radarrisas_match_text_v1(c.show) and public.radarrisas_match_text_v1(e.venue)=venue_key)
 or exists(select 1 from public.event_candidates x where x.id<>c.id and x.review_status in ('rejected','duplicate') and c.source_record_id is not null and x.source_namespace=c.source_namespace and x.source_record_id=c.source_record_id and x.source_event_date is not distinct from c.source_event_date and x.source_event_time is not distinct from c.source_event_time) then history_state:='historical_confirmed';
 elsif exists(select 1 from public.event_candidates x where x.id<>c.id and x.review_status in ('approved','rejected','duplicate') and c.source_record_id is not null and x.source_namespace=c.source_namespace and x.source_record_id=c.source_record_id and (x.source_event_date is distinct from c.source_event_date or x.source_event_time is distinct from c.source_event_time)) then history_state:='ambiguous'; end if;
 if history_state='clear' and o.date_status='inferred' and exists(select 1 from (select comedian,event_date,event_time,source_url from public.events_archive union all select comedian,event_date,event_time,source_url from public.events where archived_at is not null or verified=false) h where h.event_time=c.event_time and extract(month from h.event_date)=extract(month from c.event_date) and extract(day from h.event_date)=extract(day from c.event_date) and ((public.radarrisas_match_text_v1(h.comedian)<>'' and public.radarrisas_match_text_v1(h.comedian)=public.radarrisas_match_text_v1(c.comedian)) or (h.source_url is not null and lower(rtrim(split_part(h.source_url,'?',1),'/'))=lower(rtrim(split_part(c.source_url,'?',1),'/'))))) then history_state:='ambiguous'; end if;
 return jsonb_build_object(
  'event_date',c.event_date,'event_time',c.event_time,'date_status',o.date_status,'original_date',original,
  'identity',identity_state,'history',history_state,
  'source_competent',case o.source when 'Ticketplus' then o.source_url ~* '^https://(www\.)?ticketplus\.cl(/|$)' when 'PuntoTicket' then o.source_url ~* '^https://(www\.)?puntoticket\.com(/|$)' when 'Comedy Pass' then o.source_url ~* '^https://(www\.)?comedypass\.online(/|$)' when 'Club San Miguel' then o.source_url ~* '^https://(www\.)?elclubsanmiguel\.com(/|$)' when 'Ticketealo' then o.source_url ~* '^https://(www\.)?ticketealo\.cl(/|$)' when 'Palermo Teatro Bar' then o.source_url ~* '^https://(www\.)?palermoteatrobar\.cl(/|$)' else false end,
  'title_confirmed',f->'title'->>'status'='confirmed' and length(public.radarrisas_match_text_v1(f->'title'->>'value'))>=3,
  'comedy_confirmed',f->'comedy'->>'status'='confirmed' and coalesce(f->'comedy'->>'value','') ~* '(stand.?up|comedia|comedy|humor)',
  'editorial_identity',(nullif(public.radarrisas_match_text_v1(c.comedian),'') is not null and position(public.radarrisas_match_text_v1(c.comedian) in public.radarrisas_match_text_v1(f->'title'->>'value'))>0) or (nullif(public.radarrisas_match_text_v1(c.show),'') is not null and position(public.radarrisas_match_text_v1(c.show) in public.radarrisas_match_text_v1(f->'title'->>'value'))>0),
  'performance_identity',identity_state='source_record','venue_confirmed',nullif(venue_key,'') is not null and public.radarrisas_match_text_v1(f->'venue'->>'value')=venue_key,
  'geography_confirmed',(venue_key in ('club san miguel','club de san miguel','el club san miguel') and commune_key='san miguel') or (venue_key='palermo teatro bar' and commune_key='providencia') or (f->'venue'->>'status'='confirmed' and public.radarrisas_match_text_v1(f->'venue'->>'value')=venue_key and f->'commune'->>'status'='confirmed' and public.radarrisas_match_text_v1(f->'commune'->>'value')=commune_key and f->'region'->>'value'='rm'),
  'official_link',coalesce(o.ticket_url,o.source_url) ~* '^https://[^/@[:space:]]+(/|$)',
  'no_conflicts',jsonb_typeof(o.evidence->'conflicts')='array' and not exists(select 1 from jsonb_array_elements_text(case when jsonb_typeof(o.evidence->'conflicts')='array' then o.evidence->'conflicts' else '[]'::jsonb end) x where x ~* '(conflict|contradic|mismatch|discrepan)') and (f->'original_time'->>'status' is distinct from 'confirmed' or f->'original_time'->>'value' is not distinct from to_char(c.event_time,'HH24:MI')),
  'upcoming_evidence',f->'active_upcoming_listing'->>'status'='confirmed' and f->'active_upcoming_listing'->>'value'='specific_upcoming_performance' and length(coalesce(f->'active_upcoming_listing'->>'evidence',''))>=8 and nullif(f->'active_upcoming_listing'->>'provenance','') is not null
 );
end $$;
revoke all on function private.radarrisas_evaluation_context_v1(uuid,timestamptz) from public;

create or replace function public.radarrisas_diagnose_informational_v1(p_candidate_id uuid,p_mode text,p_at timestamptz)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if coalesce(auth.jwt()->>'role','') <> 'radarrisas_verifier' or auth.uid() is null or not exists(select 1 from private.radarrisas_verifier_principals where user_id=auth.uid() and enabled) or exists(select 1 from private.radarrisas_automation_principals where user_id=auth.uid() and enabled) then raise exception 'Acceso no autorizado' using errcode='42501'; end if;
 return private.radarrisas_informational_v1(private.radarrisas_evaluation_context_v1(p_candidate_id,p_at),p_mode,p_at);
end $$;
revoke all on function public.radarrisas_diagnose_informational_v1(uuid,text,timestamptz) from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;
grant execute on function public.radarrisas_diagnose_informational_v1(uuid,text,timestamptz) to radarrisas_verifier;

-- Preserve independent verification and operational checks.
-- The effective path supplies its own config and clock, never client inputs.
do $migration$
declare definition text; marker text:=' if jsonb_array_length(reasons)>0 then'; insertion text; original_definition text; duplicate_note_check text; duplicate_line text; removed integer:=0;
begin
 select pg_get_functiondef('public.radarrisas_publish_verified_candidate_v1(uuid,uuid)'::regprocedure) into definition;
 if position(marker in definition)=0 or position('radarrisas_evaluation_context_v1' in definition)>0 then raise exception 'Definición de RPC inesperada'; end if;
 original_definition:=definition;
 -- Remove only the four legacy year-only gates; all other verification,
 -- history, duplicate and authorization checks remain unchanged.
 definition:=regexp_replace(definition, E'  if cfg\\.mode=''HYBRID'' and o\\.date_status<>''confirmed''[^\\n]*\\n', '', 'g');
 definition:=regexp_replace(definition, E'  if cfg\\.mode=''EXTENDED'' and o\\.date_status[^\\n]*\\n', '', 'g');
 if position('year_inferred' in definition)>0 or position('independent_year_support_missing' in definition)>0 or position('active_calendar_stale' in definition)>0 or definition=original_definition then raise exception 'No se pudieron sustituir las reglas temporales antiguas'; end if;
 -- This editorial-note condition is evaluated by the context builder. Keep
 -- the original reason code for existing audit consumers and operator tools.
 duplicate_note_check := $sql$ if coalesce(c.editorial_notes,'') ~* '(posible (duplicado|coincidencia)|possible_match)' then reasons:=reasons||'"identity_ambiguous"'::jsonb; end if;$sql$;
 if position(duplicate_note_check in definition)=0 then raise exception 'Control editorial esperado ausente'; end if;
 definition:=replace(definition,duplicate_note_check,'');
 -- Identity/history checks are now computed by the shared context builder.
 -- Abort unless the exact expected legacy checks are present; never silently
 -- rewrite an unknown RPC definition.
 for duplicate_line in select line from unnest(string_to_array(definition,E'\n')) line where line like '%then reasons:=reasons||%'
   and (line like '%"identity_ambiguous"%' or line like '%"historical_or_duplicate"%' or line like '%"source_history_ambiguous"%' or line like '%"inferred_historical_ambiguity"%')
 loop
  definition:=replace(definition,duplicate_line||E'\n',''); removed:=removed+1;
 end loop;
 if removed<>5 then raise exception 'Controles de identidad/historial inesperados: %',removed; end if;
 -- The shared evaluator checks the observation's title and comedy claim.
 -- Separately retain the checks against verifier-provided title and category.
 removed:=0;
 for duplicate_line in select line from unnest(string_to_array(definition,E'\n')) line
   where line like '%then reasons:=reasons||%' and (line like '%"title_unconfirmed"%' or line like '%"comedy_unconfirmed"%') and line not like '%"verified_comedy_unconfirmed"%'
 loop
  definition:=replace(definition,duplicate_line||E'\n',''); removed:=removed+1;
 end loop;
 if removed<>2 then raise exception 'Controles informativos de título/categoría inesperados: %',removed; end if;
 -- The shared evaluator checks the source venue; the independently verified
 -- venue remains mandatory inside the effective RPC.
 duplicate_note_check := $sql$public.radarrisas_match_text_v1(f->'venue'->>'value') is distinct from venue_key or public.radarrisas_match_text_v1(v.attributes->>'venue') is distinct from venue_key$sql$;
 if position(duplicate_note_check in definition)=0 then raise exception 'Control de recinto inesperado'; end if;
 definition:=replace(definition,duplicate_note_check,$sql$public.radarrisas_match_text_v1(v.attributes->>'venue') is distinct from venue_key$sql$);
 definition:=replace(definition,' event_id uuid; slug text; venue_key text; commune_key text; f jsonb; outcome text:=''review'';',' event_id uuid; slug text; venue_key text; commune_key text; f jsonb; outcome text:=''review''; shared_evaluation jsonb;');
 if position('shared_evaluation jsonb' in definition)=0 then raise exception 'Declaración RPC inesperada'; end if;
 insertion := $body$
 if cfg.mode in ('MANUAL','HYBRID','EXTENDED') then
  shared_evaluation:=private.radarrisas_informational_v1(private.radarrisas_evaluation_context_v1(c.id,clock_timestamp()),cfg.mode,clock_timestamp());
  if shared_evaluation->'reasons' ? 'identidad_sin_ambiguedad' then reasons:=reasons||'"identity_ambiguous"'::jsonb; end if;
  if shared_evaluation->'reasons' ? 'historico_o_duplicado' then reasons:=reasons||'"historical_or_duplicate"'::jsonb; end if;
  if shared_evaluation->'reasons' ? 'historial_despejado' then reasons:=reasons||'"source_history_ambiguous"'::jsonb; end if;
  if shared_evaluation->>'classification' <> 'eligible' then
   reasons:=reasons||'"informational_review"'::jsonb;
  end if;
 end if;
$body$;
 definition:=replace(definition,marker,insertion||marker);
 execute definition;
end $migration$;
commit;
