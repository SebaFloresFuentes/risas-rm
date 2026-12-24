-- Incremental staging validation only; production requires separate approval.
begin;
-- The stored hash refers to the complete original observation. Prevent even
-- privileged accidental edits from changing fields while leaving that hash.
create function public.radarrisas_reject_evidence_mutation_v1()
returns trigger language plpgsql set search_path='' as $$
begin raise exception 'Las observaciones son inmutables' using errcode='55000'; end $$;
revoke all on function public.radarrisas_reject_evidence_mutation_v1() from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;
create trigger radarrisas_observation_immutable before update or delete on public.event_evidence_observations
for each row execute function public.radarrisas_reject_evidence_mutation_v1();
-- A link claim is independently attested by the verifier and bound to the
-- exact verification; ingest-provided ticket URLs alone are insufficient.
create table public.event_verified_ticket_links (
 verification_id uuid primary key references public.event_source_verifications(id),
 ticket_url text not null check (ticket_url ~* '^https://[^/@[:space:]]+(/|$)' and length(ticket_url)<=2048),
 verifier_user_id uuid not null references auth.users(id),
 created_at timestamptz not null default now()
);
alter table public.event_verified_ticket_links enable row level security;
revoke all on public.event_verified_ticket_links from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;
grant select on public.event_verified_ticket_links to authenticated;
create policy verified_ticket_links_admin_read on public.event_verified_ticket_links for select to authenticated using(exists(select 1 from public.admin_users where user_id=auth.uid()));
create function public.radarrisas_record_verified_ticket_link_v1(p_verification_id uuid,p_ticket_url text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v public.event_source_verifications%rowtype; o public.event_evidence_observations%rowtype; n integer;
begin
 if coalesce(auth.jwt()->>'role','') <> 'radarrisas_verifier' or auth.uid() is null or not exists(select 1 from private.radarrisas_verifier_principals where user_id=auth.uid() and enabled) or exists(select 1 from private.radarrisas_automation_principals where user_id=auth.uid() and enabled) then raise exception 'Acceso no autorizado' using errcode='42501'; end if;
 select * into v from public.event_source_verifications where id=p_verification_id;
 if not found or v.result<>'verified' or v.verifier_user_id<>auth.uid() or v.expires_at<=clock_timestamp() then raise exception 'Verificación inválida' using errcode='22023'; end if;
 select * into o from public.event_evidence_observations where id=v.observation_id;
 if v.observation_hash<>o.payload_hash or p_ticket_url is distinct from o.ticket_url or p_ticket_url !~* '^https://[^/@[:space:]]+(/|$)' then raise exception 'Enlace no corresponde a observación' using errcode='22023'; end if;
 insert into public.event_verified_ticket_links(verification_id,ticket_url,verifier_user_id) values(v.id,p_ticket_url,auth.uid()) on conflict(verification_id) do nothing;
 get diagnostics n = row_count;
 if n=0 and not exists(select 1 from public.event_verified_ticket_links where verification_id=v.id and ticket_url=p_ticket_url and verifier_user_id=auth.uid()) then raise exception 'Enlace previo distinto' using errcode='23505'; end if;
 return jsonb_build_object('status',case when n=1 then 'inserted' else 'existing' end);
end $$;
revoke all on function public.radarrisas_record_verified_ticket_link_v1(uuid,text) from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;
grant execute on function public.radarrisas_record_verified_ticket_link_v1(uuid,text) to radarrisas_verifier;

-- An inferred year cannot become backed merely because a verifier echoes the
-- inferred normalized date. Require a separate, source-derived attestation.
create table public.event_verified_year_evidence (
 verification_id uuid primary key references public.event_source_verifications(id),
 method text not null check(method in ('explicit_year_from_source','active_calendar_180d')),
 verifier_user_id uuid not null references auth.users(id),
 created_at timestamptz not null default now()
);
alter table public.event_verified_year_evidence enable row level security;
revoke all on public.event_verified_year_evidence from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;
grant select on public.event_verified_year_evidence to authenticated;
create policy verified_year_admin_read on public.event_verified_year_evidence for select to authenticated using(exists(select 1 from public.admin_users where user_id=auth.uid()));
create function public.radarrisas_record_verified_year_evidence_v1(p_verification_id uuid,p_method text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v public.event_source_verifications%rowtype; o public.event_evidence_observations%rowtype; original jsonb; n integer;
begin
 if coalesce(auth.jwt()->>'role','') <> 'radarrisas_verifier' or auth.uid() is null or not exists(select 1 from private.radarrisas_verifier_principals where user_id=auth.uid() and enabled) or exists(select 1 from private.radarrisas_automation_principals where user_id=auth.uid() and enabled) then raise exception 'Acceso no autorizado' using errcode='42501'; end if;
 select * into v from public.event_source_verifications where id=p_verification_id;
 if not found or v.result<>'verified' or v.verifier_user_id<>auth.uid() or v.expires_at<=clock_timestamp() or p_method not in ('explicit_year_from_source','active_calendar_180d') or p_method is null then raise exception 'Evidencia temporal inválida' using errcode='22023'; end if;
 if p_method='active_calendar_180d' then
  select * into o from public.event_evidence_observations where id=v.observation_id;
  begin original:=(o.evidence->'fields'->'original_date'->>'value')::jsonb; exception when others then raise exception 'Fecha original inválida' using errcode='22023'; end;
  if o.date_status<>'inferred' or o.evidence->'fields'->'original_date'->>'status' is distinct from 'confirmed' or o.evidence->'fields'->'original_time'->>'status' is distinct from 'confirmed' or o.evidence->'fields'->'original_time'->>'value' is distinct from to_char(o.normalized_time,'HH24:MI') or o.evidence->'fields'->'active_upcoming_listing'->>'status' is distinct from 'confirmed' or o.evidence->'fields'->'active_upcoming_listing'->>'value' is distinct from 'specific_upcoming_performance' or o.evidence->'fields'->'active_upcoming_listing'->>'method' is distinct from 'official_active_calendar' or length(coalesce(o.evidence->'fields'->'active_upcoming_listing'->>'evidence',''))<8 or nullif(o.evidence->'fields'->'active_upcoming_listing'->>'provenance','') is null or original->>'year' is not null or original->>'day' is distinct from extract(day from o.normalized_date)::int::text or original->>'month' is distinct from extract(month from o.normalized_date)::int::text or coalesce(v.attributes->>'evidence_excerpt','') not like 'active_upcoming_calendar:%' or length(v.attributes->>'evidence_excerpt')<32 or v.checked_at<clock_timestamp()-interval '48 hours' or o.observed_at<clock_timestamp()-interval '48 hours' or o.normalized_date < (o.observed_at at time zone 'America/Santiago')::date or o.normalized_date > (o.observed_at at time zone 'America/Santiago')::date+180 then raise exception 'Cartelera activa o inferencia no comprobada' using errcode='22023'; end if;
 end if;
 insert into public.event_verified_year_evidence(verification_id,method,verifier_user_id) values(v.id,p_method,auth.uid()) on conflict(verification_id) do nothing;
 get diagnostics n = row_count;
 if n=0 and not exists(select 1 from public.event_verified_year_evidence where verification_id=v.id and method=p_method and verifier_user_id=auth.uid()) then raise exception 'Evidencia previa distinta' using errcode='23505'; end if;
 return jsonb_build_object('status',case when n=1 then 'inserted' else 'existing' end);
end $$;
revoke all on function public.radarrisas_record_verified_year_evidence_v1(uuid,text) from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;
grant execute on function public.radarrisas_record_verified_year_evidence_v1(uuid,text) to radarrisas_verifier;

create function public.radarrisas_publish_verified_candidate_v1(p_candidate_id uuid,p_run_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 cfg public.automatic_publishing_config%rowtype; c public.event_candidates%rowtype;
 o public.event_evidence_observations%rowtype; v public.event_source_verifications%rowtype;
 previous public.automatic_publishing_decisions%rowtype; reasons jsonb:='[]'::jsonb;
 event_id uuid; slug text; venue_key text; commune_key text; f jsonb; outcome text:='review';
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
 if coalesce(c.editorial_notes,'') ~* '(posible (duplicado|coincidencia)|possible_match)' then reasons:=reasons||'"identity_ambiguous"'::jsonb; end if;
 if exists(select 1 from public.event_candidates x where x.id<>c.id and x.review_status in ('pending','approved') and x.event_time=c.event_time and extract(month from x.event_date)=extract(month from c.event_date) and extract(day from x.event_date)=extract(day from c.event_date) and ((public.radarrisas_match_text_v1(x.comedian)<>'' and public.radarrisas_match_text_v1(x.comedian)=public.radarrisas_match_text_v1(c.comedian)) or (public.radarrisas_match_text_v1(x.show)<>'' and public.radarrisas_match_text_v1(x.show)=public.radarrisas_match_text_v1(c.show) and (public.radarrisas_match_text_v1(x.venue)='' or public.radarrisas_match_text_v1(x.venue)=public.radarrisas_match_text_v1(c.venue))) or (x.ticket_url is not null and x.ticket_url=c.ticket_url))) then reasons:=reasons||'"identity_ambiguous"'::jsonb; end if;
 if exists(select 1 from public.events e where e.event_date=c.event_date and e.event_time=c.event_time and public.radarrisas_match_text_v1(e.comedian)=public.radarrisas_match_text_v1(c.comedian) and public.radarrisas_match_text_v1(e.show)=public.radarrisas_match_text_v1(c.show) and public.radarrisas_match_text_v1(e.venue)=public.radarrisas_match_text_v1(c.venue)) or exists(select 1 from public.events_archive e where e.event_date=c.event_date and e.event_time=c.event_time and public.radarrisas_match_text_v1(e.comedian)=public.radarrisas_match_text_v1(c.comedian) and public.radarrisas_match_text_v1(e.show)=public.radarrisas_match_text_v1(c.show) and public.radarrisas_match_text_v1(e.venue)=public.radarrisas_match_text_v1(c.venue)) then reasons:=reasons||'"historical_or_duplicate"'::jsonb; end if;
 if exists(select 1 from public.event_candidates x where x.id<>c.id and x.review_status in ('rejected','duplicate') and c.source_record_id is not null and x.source_namespace=c.source_namespace and x.source_record_id=c.source_record_id and x.source_event_date is not distinct from c.source_event_date and x.source_event_time is not distinct from c.source_event_time) then reasons:=reasons||'"historical_or_duplicate"'::jsonb; end if;
 if exists(select 1 from public.event_candidates x where x.id<>c.id and x.review_status in ('approved','rejected','duplicate') and c.source_record_id is not null and x.source_namespace=c.source_namespace and x.source_record_id=c.source_record_id and (x.source_event_date is distinct from c.source_event_date or x.source_event_time is distinct from c.source_event_time)) then reasons:=reasons||'"source_history_ambiguous"'::jsonb; end if;
 select ev.* into v from public.event_source_verifications ev join public.event_evidence_links l on l.observation_id=ev.observation_id where l.candidate_id=c.id and l.relation='same_source_record' and ev.checked_at<=clock_timestamp() order by ev.checked_at desc,case when ev.result='verified' then 1 else 0 end,ev.created_at desc,ev.id desc limit 1;
 if not found then reasons:=reasons||'"independent_verification_missing"'::jsonb;
 else
  select * into o from public.event_evidence_observations where id=v.observation_id;
  f:=o.evidence->'fields';
  if v.result<>'verified' or v.expires_at<=clock_timestamp() then reasons:=reasons||'"independent_verification_not_current"'::jsonb; end if;
  if v.observation_hash<>o.payload_hash or o.source<>c.ticket_provider or o.source_record_id is null or o.source_record_id is distinct from c.source_record_id or o.normalized_date is distinct from c.event_date or o.normalized_time is distinct from c.event_time or v.conflicts<>'[]'::jsonb or not exists(select 1 from private.radarrisas_verifier_principals where user_id=v.verifier_user_id and enabled) then reasons:=reasons||'"evidence_identity_conflict"'::jsonb; end if;
  if c.source_url is distinct from o.source_url and not exists(select 1 from public.event_verified_ticket_links t where t.verification_id=v.id and t.ticket_url=c.source_url and t.verifier_user_id=v.verifier_user_id) then reasons:=reasons||'"source_link_conflict"'::jsonb; end if;
  if not (case o.source when 'Ticketplus' then o.source_url ~* '^https://(www\.)?ticketplus\.cl(/|$)' when 'PuntoTicket' then o.source_url ~* '^https://(www\.)?puntoticket\.com(/|$)' when 'Comedy Pass' then o.source_url ~* '^https://(www\.)?comedypass\.online(/|$)' when 'Club San Miguel' then o.source_url ~* '^https://(www\.)?elclubsanmiguel\.com(/|$)' when 'Ticketealo' then o.source_url ~* '^https://(www\.)?ticketealo\.cl(/|$)' when 'Palermo Teatro Bar' then o.source_url ~* '^https://(www\.)?palermoteatrobar\.cl(/|$)' else false end) then reasons:=reasons||'"source_untrusted"'::jsonb; end if;
  if f->'title'->>'status' is distinct from 'confirmed' or length(public.radarrisas_match_text_v1(f->'title'->>'value'))<3 then reasons:=reasons||'"title_unconfirmed"'::jsonb; end if;
  if (nullif(public.radarrisas_match_text_v1(c.comedian),'') is null or position(public.radarrisas_match_text_v1(c.comedian) in public.radarrisas_match_text_v1(v.attributes->>'title'))=0) and (nullif(public.radarrisas_match_text_v1(c.show),'') is null or position(public.radarrisas_match_text_v1(c.show) in public.radarrisas_match_text_v1(v.attributes->>'title'))=0) then reasons:=reasons||'"editorial_identity_unconfirmed"'::jsonb; end if;
  if f->'comedy'->>'status' is distinct from 'confirmed' or coalesce(f->'comedy'->>'value','') !~* '(stand.?up|comedia|comedy|humor)' then reasons:=reasons||'"comedy_unconfirmed"'::jsonb; end if;
  if coalesce(v.attributes->>'category','') !~* '(stand.?up|comedia|comedy|humor)' then reasons:=reasons||'"verified_comedy_unconfirmed"'::jsonb; end if;
  if not exists(select 1 from public.event_verified_ticket_links t where t.verification_id=v.id and t.ticket_url=c.ticket_url and t.verifier_user_id=v.verifier_user_id) then reasons:=reasons||'"verified_ticket_link_missing_or_conflicting"'::jsonb; end if;
  if exists(select 1 from jsonb_array_elements_text(o.evidence->'conflicts') x where x ~* '(conflict|contradic|mismatch|discrepan)') then reasons:=reasons||'"source_conflict"'::jsonb; end if;
  venue_key:=public.radarrisas_match_text_v1(c.venue); commune_key:=public.radarrisas_match_text_v1(c.comuna);
  if public.radarrisas_match_text_v1(f->'venue'->>'value') is distinct from venue_key or public.radarrisas_match_text_v1(v.attributes->>'venue') is distinct from venue_key then reasons:=reasons||'"venue_conflict"'::jsonb; end if;
  if public.radarrisas_match_text_v1(v.attributes->>'commune') is distinct from commune_key or coalesce(v.attributes->>'region','')<>'rm' then reasons:=reasons||'"verified_geography_unconfirmed"'::jsonb; end if;
  if not ((venue_key in ('club san miguel','club de san miguel','el club san miguel') and commune_key='san miguel') or (venue_key='palermo teatro bar' and commune_key='providencia') or (f->'venue'->>'status'='confirmed' and public.radarrisas_match_text_v1(f->'venue'->>'value')=venue_key and f->'commune'->>'status'='confirmed' and public.radarrisas_match_text_v1(f->'commune'->>'value')=commune_key and f->'region'->>'value'='rm')) then reasons:=reasons||'"venue_or_geography_unconfirmed"'::jsonb; end if;
  if cfg.mode='HYBRID' and o.date_status<>'confirmed' then reasons:=reasons||'"year_inferred"'::jsonb; end if;
  if cfg.mode='EXTENDED' and o.date_status not in ('confirmed','inferred') then reasons:=reasons||'"year_ambiguous"'::jsonb; end if;
  if cfg.mode='EXTENDED' and o.date_status='inferred' and not exists(select 1 from public.event_verified_year_evidence y where y.verification_id=v.id and y.method in ('explicit_year_from_source','active_calendar_180d') and y.verifier_user_id=v.verifier_user_id) then reasons:=reasons||'"independent_year_support_missing"'::jsonb; end if;
  if cfg.mode='EXTENDED' and o.date_status='inferred' and exists(select 1 from public.event_verified_year_evidence y where y.verification_id=v.id and y.method='active_calendar_180d') and (o.observed_at<clock_timestamp()-interval '48 hours' or v.checked_at<clock_timestamp()-interval '48 hours') then reasons:=reasons||'"active_calendar_stale"'::jsonb; end if;
  if o.date_status='inferred' and exists(select 1 from (select comedian,event_date,event_time,source_url from public.events_archive union all select comedian,event_date,event_time,source_url from public.events where archived_at is not null or verified=false) h where h.event_time=c.event_time and extract(month from h.event_date)=extract(month from c.event_date) and extract(day from h.event_date)=extract(day from c.event_date) and ((public.radarrisas_match_text_v1(h.comedian)<>'' and public.radarrisas_match_text_v1(h.comedian)=public.radarrisas_match_text_v1(c.comedian)) or (h.source_url is not null and lower(rtrim(split_part(h.source_url,'?',1),'/'))=lower(rtrim(split_part(c.source_url,'?',1),'/'))))) then reasons:=reasons||'"inferred_historical_ambiguity"'::jsonb; end if;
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
end $$;
revoke all on function public.radarrisas_publish_verified_candidate_v1(uuid,uuid) from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;
grant execute on function public.radarrisas_publish_verified_candidate_v1(uuid,uuid) to radarrisas_verifier;
commit;
