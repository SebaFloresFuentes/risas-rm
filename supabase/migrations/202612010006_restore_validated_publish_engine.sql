-- Restore only the previously validated RPC after emergency lockdown.
-- Keep MANUAL, disabled and no authorized sources before and after this migration.
do $$
begin
  perform pg_catalog.pg_advisory_xact_lock(19771024);
  if not exists (select 1 from public.automatic_publishing_config
                 where singleton and mode = 'MANUAL' and not enabled and authorized_sources = '{}'::jsonb)
  then raise exception 'Restore requires MANUAL, disabled and no authorized sources'; end if;
  if md5(pg_get_functiondef('public.radarrisas_publish_verified_candidate_v1(uuid,uuid)'::regprocedure)) <> '10c5a73e3fdba24b0cd05f3b6a5a0032'
     or md5(pg_get_functiondef('private.radarrisas_evaluation_context_v1(uuid,timestamptz)'::regprocedure)) <> 'a47df5a03ee006b3b6867b850a3ac980'
     or md5(pg_get_functiondef('private.radarrisas_informational_v1(jsonb,text,timestamptz)'::regprocedure)) <> '06311762373c19b94688a2765fdacfc9'
  then raise exception 'Unexpected lockdown or shared functions; stop and review'; end if;
  execute $ddl$
CREATE OR REPLACE FUNCTION public.radarrisas_publish_verified_candidate_v1(p_candidate_id uuid, p_run_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 cfg public.automatic_publishing_config%rowtype; c public.event_candidates%rowtype;
 o public.event_evidence_observations%rowtype; v public.event_source_verifications%rowtype;
 previous public.automatic_publishing_decisions%rowtype; reasons jsonb:='[]'::jsonb;
 event_id uuid; slug text; venue_key text; commune_key text; f jsonb; outcome text:='review'; shared_evaluation jsonb;
begin
 if coalesce(auth.jwt()->>'role','') <> 'radarrisas_verifier' or auth.uid() is null or not exists(select 1 from private.radarrisas_verifier_principals where user_id=auth.uid() and enabled) or exists(select 1 from private.radarrisas_automation_principals where user_id=auth.uid() and enabled) then raise exception 'Acceso no autorizado' using errcode='42501'; end if;
 if p_candidate_id is null or p_run_id is null then raise exception 'Identificadores inválidos' using errcode='22023'; end if;
 -- Exactly the lock used by administrative approval and configuration. A
 -- successful disable cannot commit while an older publication holds it.
 perform pg_catalog.pg_advisory_xact_lock(19771024);
 select * into previous from public.automatic_publishing_decisions where candidate_id=p_candidate_id and run_id=p_run_id;
 if found then return jsonb_build_object('status',previous.result,'event_id',previous.event_id,'reasons',previous.reasons,'idempotent',true); end if;
 select * into c from public.event_candidates where id=p_candidate_id for update;
 if not found then raise exception 'Candidato inexistente' using errcode='22023'; end if;
 select * into cfg from public.automatic_publishing_config where singleton for share;
 if not found then reasons:=reasons||'"config_missing"'::jsonb;
 elsif cfg.enabled is not true then reasons:=reasons||'"disabled"'::jsonb;
 elsif cfg.mode='MANUAL' then reasons:=reasons||'"manual_mode"'::jsonb;
 elsif cfg.policy_version<>'a2-v1' or cfg.mode not in ('HYBRID','EXTENDED') or exists(select 1 from jsonb_each(cfg.authorized_sources) x where x.key not in ('Ticketplus','PuntoTicket','Comedy Pass','Club San Miguel','Ticketealo','Palermo Teatro Bar') or jsonb_typeof(x.value)<>'boolean') then reasons:=reasons||'"config_invalid"'::jsonb;
 elsif coalesce(cfg.authorized_sources->c.ticket_provider,'false'::jsonb) <> 'true'::jsonb then reasons:=reasons||'"source_not_authorized"'::jsonb; end if;
 if c.review_status <> 'pending' then reasons:=reasons||'"candidate_not_pending"'::jsonb; end if;
 if upper(coalesce(c.comedian,'')) like 'PRUEBA%' or upper(coalesce(c.show,'')) like '%NO PUBLICAR%' then reasons:=reasons||'"test_record_protected"'::jsonb; end if;
 if c.event_date is null or c.event_time is null or c.event_date+c.event_time <= (clock_timestamp() at time zone 'America/Santiago') then reasons:=reasons||'"performance_not_future"'::jsonb; end if;
 if nullif(btrim(c.comedian),'') is null or nullif(btrim(c.show),'') is null or nullif(btrim(c.venue),'') is null or nullif(btrim(c.comuna),'') is null or coalesce(c.source_url,'') !~* '^https://[^/@[:space:]]+(/|$)' or coalesce(c.ticket_url,'') !~* '^https://[^/@[:space:]]+(/|$)' or (c.price_from is not null and c.price_from<0) then reasons:=reasons||'"required_editorial_fields"'::jsonb; end if;

 select ev.* into v from public.event_source_verifications ev join public.event_evidence_links l on l.observation_id=ev.observation_id where l.candidate_id=c.id and l.relation='same_source_record' and ev.checked_at<=clock_timestamp() order by ev.checked_at desc,case when ev.result='verified' then 1 else 0 end,ev.created_at desc,ev.id desc limit 1;
 if not found then reasons:=reasons||'"independent_verification_missing"'::jsonb;
 else
  select * into o from public.event_evidence_observations where id=v.observation_id;
  f:=o.evidence->'fields';
  if v.result<>'verified' or v.expires_at<=clock_timestamp() then reasons:=reasons||'"independent_verification_not_current"'::jsonb; end if;
  if v.observation_hash<>o.payload_hash or o.source<>c.ticket_provider or o.source_record_id is null or o.source_record_id is distinct from c.source_record_id or o.normalized_date is distinct from c.event_date or o.normalized_time is distinct from c.event_time or v.conflicts<>'[]'::jsonb or not exists(select 1 from private.radarrisas_verifier_principals where user_id=v.verifier_user_id and enabled) then reasons:=reasons||'"evidence_identity_conflict"'::jsonb; end if;
  if c.source_url is distinct from o.source_url and not exists(select 1 from public.event_verified_ticket_links t where t.verification_id=v.id and t.ticket_url=c.source_url and t.verifier_user_id=v.verifier_user_id) then reasons:=reasons||'"source_link_conflict"'::jsonb; end if;
  if not (case o.source when 'Ticketplus' then o.source_url ~* '^https://(www\.)?ticketplus\.cl(/|$)' when 'PuntoTicket' then o.source_url ~* '^https://(www\.)?puntoticket\.com(/|$)' when 'Comedy Pass' then o.source_url ~* '^https://(www\.)?comedypass\.online(/|$)' when 'Club San Miguel' then o.source_url ~* '^https://(www\.)?elclubsanmiguel\.com(/|$)' when 'Ticketealo' then o.source_url ~* '^https://(www\.)?ticketealo\.cl(/|$)' when 'Palermo Teatro Bar' then o.source_url ~* '^https://(www\.)?palermoteatrobar\.cl(/|$)' else false end) then reasons:=reasons||'"source_untrusted"'::jsonb; end if;
  if (nullif(public.radarrisas_match_text_v1(c.comedian),'') is null or position(public.radarrisas_match_text_v1(c.comedian) in public.radarrisas_match_text_v1(v.attributes->>'title'))=0) and (nullif(public.radarrisas_match_text_v1(c.show),'') is null or position(public.radarrisas_match_text_v1(c.show) in public.radarrisas_match_text_v1(v.attributes->>'title'))=0) then reasons:=reasons||'"editorial_identity_unconfirmed"'::jsonb; end if;
  if coalesce(v.attributes->>'category','') !~* '(stand.?up|comedia|comedy|humor)' then reasons:=reasons||'"verified_comedy_unconfirmed"'::jsonb; end if;
  if not exists(select 1 from public.event_verified_ticket_links t where t.verification_id=v.id and t.ticket_url=c.ticket_url and t.verifier_user_id=v.verifier_user_id) then reasons:=reasons||'"verified_ticket_link_missing_or_conflicting"'::jsonb; end if;
  if exists(select 1 from jsonb_array_elements_text(o.evidence->'conflicts') x where x ~* '(conflict|contradic|mismatch|discrepan)') then reasons:=reasons||'"source_conflict"'::jsonb; end if;
  venue_key:=public.radarrisas_match_text_v1(c.venue); commune_key:=public.radarrisas_match_text_v1(c.comuna);
  if public.radarrisas_match_text_v1(v.attributes->>'venue') is distinct from venue_key then reasons:=reasons||'"venue_conflict"'::jsonb; end if;
  if public.radarrisas_match_text_v1(v.attributes->>'commune') is distinct from commune_key or coalesce(v.attributes->>'region','')<>'rm' then reasons:=reasons||'"verified_geography_unconfirmed"'::jsonb; end if;
  if not ((venue_key in ('club san miguel','club de san miguel','el club san miguel') and commune_key='san miguel') or (venue_key='palermo teatro bar' and commune_key='providencia') or (f->'venue'->>'status'='confirmed' and public.radarrisas_match_text_v1(f->'venue'->>'value')=venue_key and f->'commune'->>'status'='confirmed' and public.radarrisas_match_text_v1(f->'commune'->>'value')=commune_key and f->'region'->>'value'='rm')) then reasons:=reasons||'"venue_or_geography_unconfirmed"'::jsonb; end if;
 end if;

 if cfg.mode in ('MANUAL','HYBRID','EXTENDED') then
  shared_evaluation:=private.radarrisas_informational_v1(private.radarrisas_evaluation_context_v1(c.id,clock_timestamp()),cfg.mode,clock_timestamp());
  if shared_evaluation->'reasons' ? 'identidad_sin_ambiguedad' then reasons:=reasons||'"identity_ambiguous"'::jsonb; end if;
  if shared_evaluation->'reasons' ? 'historico_o_duplicado' then reasons:=reasons||'"historical_or_duplicate"'::jsonb; end if;
  if shared_evaluation->'reasons' ? 'historial_despejado' then reasons:=reasons||'"source_history_ambiguous"'::jsonb; end if;
  if shared_evaluation->>'classification' <> 'eligible' then
   reasons:=reasons||'"informational_review"'::jsonb;
  end if;
 end if;
 if jsonb_array_length(reasons)>0 then
  if reasons ?| array['config_missing','disabled','manual_mode','config_invalid','source_not_authorized','candidate_not_pending','performance_not_future','historical_or_duplicate','test_record_protected'] then outcome:='blocked'; else outcome:='review'; end if;
  insert into public.automatic_publishing_decisions(candidate_id,run_id,source,mode,policy_version,config_revision,result,reasons,evidence,performance_identity) values(c.id,p_run_id,c.ticket_provider,cfg.mode,cfg.policy_version,cfg.revision,outcome,reasons,jsonb_build_object('observation_id',o.id,'verification_id',v.id),o.performance_key);
  return jsonb_build_object('status',outcome,'reasons',reasons,'idempotent',false);
 end if;
 slug:=trim(both '-' from lower(regexp_replace(translate(c.comedian||'-'||c.show||'-'||c.event_date::text,'ÁÉÍÓÚÜÑáéíóúüñ','AEIOUUNaeiouun'),'[^a-zA-Z0-9]+','-','g')))||'-'||left(replace(c.id::text,'-',''),8);
 insert into public.events(slug,comedian,show,event_date,event_time,venue,venue_address,comuna,price_from,ticket_provider,ticket_url,source_url,source_checked_at,featured,sold_out,verified,availability_status)
 values(slug,btrim(c.comedian),btrim(c.show),c.event_date,c.event_time,btrim(c.venue),c.venue_address,btrim(c.comuna),c.price_from,c.ticket_provider,c.ticket_url,c.source_url,c.source_checked_at,false,false,true,'unknown') returning id into event_id;
 update public.event_candidates set review_status='approved',published_event_id=event_id,updated_at=clock_timestamp() where id=c.id;
 insert into public.automatic_publishing_decisions(candidate_id,run_id,source,mode,policy_version,config_revision,result,reasons,evidence,performance_identity,event_id) values(c.id,p_run_id,c.ticket_provider,cfg.mode,cfg.policy_version,cfg.revision,'published','[]'::jsonb,jsonb_build_object('observation_id',o.id,'verification_id',v.id),o.performance_key,event_id);
 return jsonb_build_object('status','published','event_id',event_id,'reasons','[]'::jsonb,'idempotent',false);
end $function$
$ddl$;

revoke all on function public.radarrisas_publish_verified_candidate_v1(uuid,uuid) from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;
grant execute on function public.radarrisas_publish_verified_candidate_v1(uuid,uuid) to radarrisas_verifier;

  if md5(pg_get_functiondef('public.radarrisas_publish_verified_candidate_v1(uuid,uuid)'::regprocedure)) <> '8bc65d6a553b05b1604edbdb798ad37f'
  then raise exception 'Restored RPC differs from validated version'; end if;
end $$;
