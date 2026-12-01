-- TEMPORARY STAGING-ONLY TEST HELPER. Never apply to production.
-- The hard-coded IDs are synthetic staging fixtures inventoried separately.
create or replace function public.radarrisas_staging_motor_sandbox_v1(p_candidate_id uuid,p_scenario text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.event_candidates%rowtype; cfg public.automatic_publishing_config%rowtype; r jsonb; again jsonb; run_id uuid; v_mode text; v_enabled boolean; v_sources jsonb; claims text; obs uuid; verification uuid; fields jsonb;
begin
 if coalesce(auth.jwt()->>'role','')<>'radarrisas_verifier' or auth.uid() is distinct from 'd0c13514-ed46-4c6d-bd33-4432271e2c75'::uuid then raise exception 'No autorizado' using errcode='42501';end if;
 if p_candidate_id is null or p_candidate_id not in ('3ea64a0f-b361-4fe6-8999-0e7b9794329f'::uuid,'599f9d4b-8828-4705-a719-85d3a7d06a10'::uuid) or p_scenario is null or p_scenario not in ('hybrid','extended','manual','disabled','unauthorized','expired','mismatch','missing','rejected','past','hidden','idempotent','inferred_hybrid','inferred_extended','inferred_unconfirmed','inferred_no_upcoming','inferred_time_conflict','inferred_manual') then raise exception 'Fixture no autorizado' using errcode='22023';end if;
 select * into c from public.event_candidates where id=p_candidate_id;
 if not found or c.source_namespace<>'ticketplus' or c.source_record_id not like 'qa-sandbox-%' or c.source_url not like 'https://ticketplus.cl/events/qa-sandbox-%' or coalesce(c.editorial_notes,'') not like 'SYNTHETIC STAGING FIXTURE%' then raise exception 'Registro no sintético' using errcode='22023';end if;
 perform pg_catalog.pg_advisory_xact_lock(19771024);
 select * into cfg from public.automatic_publishing_config where singleton for update;
 if not found or cfg.mode<>'MANUAL' or cfg.enabled or cfg.authorized_sources<>'{}'::jsonb then raise exception 'Configuración de staging insegura' using errcode='55000';end if;
 v_mode:=case when p_scenario in ('extended','inferred_extended') then 'EXTENDED' when p_scenario in ('manual','inferred_manual') then 'MANUAL' else 'HYBRID' end;
 v_enabled:=p_scenario<>'disabled'; v_sources:=case when p_scenario='unauthorized' then '{}'::jsonb else '{"Ticketplus":true}'::jsonb end;
 begin
  update public.automatic_publishing_config set mode=v_mode,enabled=v_enabled,authorized_sources=v_sources where singleton;
  if p_scenario like 'inferred_%' then
   -- All records and the temporary configuration are rolled back below.
   -- The outer caller is a real verifier JWT; inner claims are test fixtures.
   claims:=current_setting('request.jwt.claims',true);
   fields:=jsonb_build_object(
    'title',jsonb_build_object('value',c.show,'status','confirmed','provenance','staging-synthetic'),
    'comedy',jsonb_build_object('value','Stand Up','status','confirmed','provenance','staging-synthetic'),
    'venue',jsonb_build_object('value',c.venue,'status','confirmed','provenance','staging-synthetic'),
    'original_date',jsonb_build_object('value',jsonb_build_object('day',extract(day from c.event_date),'month',extract(month from c.event_date),'year',null)::text,'status',case when p_scenario='inferred_unconfirmed' then 'inferred' else 'confirmed' end,'provenance','staging-synthetic'),
    'original_time',jsonb_build_object('value',case when p_scenario='inferred_time_conflict' then '23:59' else to_char(c.event_time,'HH24:MI') end,'status','confirmed','provenance','staging-synthetic'));
   if p_scenario<>'inferred_no_upcoming' then fields:=fields||jsonb_build_object('active_upcoming_listing',jsonb_build_object('value','specific_upcoming_performance','status','confirmed','evidence','Fixture de cartelera futura sintética','provenance','staging-synthetic')); end if;
   perform set_config('request.jwt.claims','{"role":"radarrisas_automation"}',true);
   obs:=(public.radarrisas_record_event_evidence_v1(jsonb_build_object('run_id',gen_random_uuid(),'observed_at',clock_timestamp(),'extractor_version','staging-synthetic-temporary','source',c.ticket_provider,'source_record_id',c.source_record_id,'origin_key','origin:v1:'||repeat('f',64),'source_url',c.source_url,'ticket_url',c.ticket_url,'normalized_date',c.event_date,'normalized_time',to_char(c.event_time,'HH24:MI'),'date_status','inferred','year_inference_method','synthetic_fixture','evidence',jsonb_build_object('fields',fields,'conflicts','[]'::jsonb)))->>'id')::uuid;
   perform public.radarrisas_link_source_observation_v1(obs,c.id);
   perform set_config('request.jwt.claims',claims,true);
   verification:=(public.radarrisas_record_source_verification_v1(jsonb_build_object('observation_id',obs,'run_id',gen_random_uuid(),'checked_at',clock_timestamp(),'requested_url',c.source_url,'fetched_url',c.source_url,'verifier_version','staging-synthetic-temporary','result','verified','attributes',jsonb_build_object('title',c.show,'venue',c.venue,'category','Stand Up','commune',c.comuna,'region','rm','event_date',c.event_date::text,'event_time',to_char(c.event_time,'HH24:MI'),'source_record_id',c.source_record_id),'conflicts','[]'::jsonb))->>'id')::uuid;
   perform public.radarrisas_record_verified_ticket_link_v1(verification,c.ticket_url);
  end if;
  if p_scenario='expired' then update public.event_source_verifications set expires_at=clock_timestamp()-interval '1 second' where observation_id in (select observation_id from public.event_evidence_links where candidate_id=c.id);end if;
  if p_scenario='mismatch' then update public.event_source_verifications set result='mismatch',conflicts='["synthetic_conflict"]'::jsonb where observation_id in (select observation_id from public.event_evidence_links where candidate_id=c.id);end if;
  if p_scenario='missing' then delete from public.event_evidence_links where candidate_id=c.id;end if;
  if p_scenario='rejected' then update public.event_candidates set review_status='rejected' where id=c.id;end if;
  if p_scenario='past' then update public.event_candidates set event_date=(clock_timestamp() at time zone 'America/Santiago')::date-1 where id=c.id;end if;
  if p_scenario='hidden' then insert into public.events(slug,comedian,show,event_date,event_time,venue,comuna,ticket_provider,ticket_url,source_url,verified,sold_out,availability_status,archived_at) values('qa-sandbox-hidden-'||replace(c.id::text,'-',''),c.comedian,c.show,c.event_date,c.event_time,c.venue,c.comuna,c.ticket_provider,c.ticket_url,c.source_url,false,false,'unknown',clock_timestamp());end if;
  run_id:=gen_random_uuid(); r:=public.radarrisas_publish_verified_candidate_v1(c.id,run_id);
  if p_scenario='idempotent' then again:=public.radarrisas_publish_verified_candidate_v1(c.id,run_id);r:=jsonb_build_object('first',r,'second',again);end if;
  raise exception using errcode='P9001',message='rollback synthetic sandbox';
 exception when sqlstate 'P9001' then null;
 end;
 return r;
end $$;
revoke all on function public.radarrisas_staging_motor_sandbox_v1(uuid,text) from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;
grant execute on function public.radarrisas_staging_motor_sandbox_v1(uuid,text) to radarrisas_verifier;
