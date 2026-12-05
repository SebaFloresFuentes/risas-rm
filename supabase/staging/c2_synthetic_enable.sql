-- R4 for staging (stckxqupsgcaifpwpshv) only, after c2_synthetic_apply.sql and
-- the first synthetic run. Requires explicit owner authorization. Usage:
--   psql ... -v ON_ERROR_STOP=1 -v candidate_id=<uuid> -f c2_synthetic_enable.sql
--
-- Editorial step for the exact pending fixture, equivalent to an editor's
-- review in /admin. The real pipeline ingests it as incomplete (no confirmed
-- comedian), so its history is "possible_match" and its notes carry a
-- possible-match warning; the engine correctly holds it as ambiguous. This
-- step first proves in the same transaction that no other candidate, event or
-- source record shares its link or performance, then records the editorial
-- identity (comedian and show equal to the verified synthetic title), replaces
-- the notes with a controlled acknowledgement that keeps the synthetic marker
-- as prefix (required by the B.3 guards) and emits the original notes as a
-- NOTICE for the R4 record, and adds the single allowlist row. It does not
-- change the engine configuration (HYBRID with the single source is set
-- afterwards through the audited administrative RPC). Fails closed otherwise.
begin;
select set_config('radarrisas.c2_candidate', :'candidate_id', true);
do $enable$
declare
  cid uuid := current_setting('radarrisas.c2_candidate')::uuid;
  title constant text := 'PRUEBA SINTETICA NO PUBLICAR';
  c public.event_candidates%rowtype; n int;
begin
 if to_regclass('private.radarrisas_c2_original_defs') is null then raise exception 'Andamiaje C.2 no aplicado'; end if;
 if exists(select 1 from private.radarrisas_b3_synthetic_allowlist where candidate_id<>cid) then raise exception 'La allowlist contiene otra candidata'; end if;
 select * into c from public.event_candidates x
  where x.id=cid and x.review_status='pending' and x.published_event_id is null
    and x.source_namespace='club san miguel'
    and x.source_record_id='qa-sandbox-6b1026a1-5847-4fa1-b2cc-921ba1466241'
    and x.source_url='https://radarrisas-c2-synthetic.vercel.app/valid.json'
    and x.ticket_url='https://radarrisas-c2-synthetic.vercel.app/ticket.html'
    and x.event_date='2027-12-20' and x.event_time='20:00'
    and strpos(coalesce(x.editorial_notes,''),'SYNTHETIC STAGING FIXTURE — NEVER TRANSFER TO PRODUCTION')>0
    and strpos(coalesce(x.editorial_notes,''),'Título original: '||title)>0
    and coalesce(x.comedian,title)=title and coalesce(x.show,title)=title
  for update;
 if c.id is null then raise exception 'Candidata sintética exacta pendiente no encontrada'; end if;
 -- The possible-match warning is acknowledged only if nothing else matches.
 if exists(select 1 from public.event_candidates x where x.id<>c.id and (
      (x.source_namespace=c.source_namespace and x.source_record_id=c.source_record_id)
      or x.ticket_url=c.ticket_url or x.source_url=c.source_url
      or (x.event_time=c.event_time and extract(month from x.event_date)=extract(month from c.event_date) and extract(day from x.event_date)=extract(day from c.event_date)
          and (public.radarrisas_match_text_v1(x.comedian)=public.radarrisas_match_text_v1(title) or public.radarrisas_match_text_v1(x.show)=public.radarrisas_match_text_v1(title)))))
   or exists(select 1 from (select ticket_url,source_url,event_date,event_time,comedian,show from public.events
                            union all select ticket_url,source_url,event_date,event_time,comedian,show from public.events_archive) e
             where e.ticket_url=c.ticket_url or e.source_url=c.source_url
                or (e.event_date=c.event_date and e.event_time=c.event_time and (public.radarrisas_match_text_v1(e.comedian)=public.radarrisas_match_text_v1(title) or public.radarrisas_match_text_v1(e.show)=public.radarrisas_match_text_v1(title)))) then
   raise exception 'Existe otra candidata, evento o registro coincidente: revisión manual';
 end if;
 raise notice 'Notas originales de la candidata %: %', c.id, c.editorial_notes;
 update public.event_candidates x
    set comedian=title, show=title,
        editorial_notes='SYNTHETIC STAGING FIXTURE — NEVER TRANSFER TO PRODUCTION; Título original: '||title
          ||'; cartelera: https://radarrisas-c2-synthetic.vercel.app/valid.json; ID fuente: qa-sandbox-6b1026a1-5847-4fa1-b2cc-921ba1466241'
          ||'; Identidad confirmada editorialmente para C.2: sin otra candidata, evento ni registro con este enlace, fecha y hora'
  where x.id=c.id;
 get diagnostics n = row_count;
 if n<>1 then raise exception 'Actualización editorial inesperada'; end if;
 insert into private.radarrisas_b3_synthetic_allowlist(candidate_id,source_record_id,source_url)
 values(c.id,c.source_record_id,c.source_url) on conflict do nothing;
 select * into c from public.event_candidates where id=cid;
 if not private.radarrisas_is_exact_c2_fixture_v1(c) then raise exception 'La candidata no es la fixture exacta'; end if;
 if (select count(*) from private.radarrisas_b3_synthetic_allowlist)<>1 then raise exception 'Allowlist inesperada'; end if;
end $enable$;
commit;
