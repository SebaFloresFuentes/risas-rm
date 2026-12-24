-- Local draft only: staging-specific guard must already exist. Never apply to production.
begin;
create function private.radarrisas_is_exact_c2_fixture_v1(c public.event_candidates) returns boolean
language sql stable security definer set search_path='' as $$
 select c.source_namespace='club san miguel' and c.source_record_id='qa-sandbox-6b1026a1-5847-4fa1-b2cc-921ba1466241'
 and c.source_url='https://radarrisas-c2-synthetic.vercel.app/valid.json'
 and c.ticket_url='https://radarrisas-c2-synthetic.vercel.app/ticket.html'
 and coalesce(c.editorial_notes,'') like 'SYNTHETIC STAGING FIXTURE%'
 and exists(select 1 from private.radarrisas_b3_synthetic_allowlist a where a.candidate_id=c.id and a.source_record_id=c.source_record_id and a.source_url=c.source_url)
$$;
revoke all on function private.radarrisas_is_exact_c2_fixture_v1(public.event_candidates) from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;
do $migration$
declare def text; changed text; old text; replacement text;
begin
 if to_regclass('private.radarrisas_b3_synthetic_allowlist') is null then raise exception 'Guardia sintética ausente'; end if;
 -- Retain all existing verification checks. The exceptional domain is valid
 -- only for the exact pre-authorized source identity and an allowlisted row.
 select pg_get_functiondef('public.radarrisas_record_source_verification_v1(jsonb)'::regprocedure) into def;
 old := 'when ''Club San Miguel'' then p->>''fetched_url'' ~* ''^https://(www\.)?elclubsanmiguel\.com(/|$)'' or p->>''fetched_url'' = ''https://linktree-premium-production.up.railway.app/api/shows''';
 replacement := old || ' or (p->>''fetched_url'' = ''https://radarrisas-c2-synthetic.vercel.app/valid.json'' and o.source_url = ''https://radarrisas-c2-synthetic.vercel.app/valid.json'' and o.source_record_id = ''qa-sandbox-6b1026a1-5847-4fa1-b2cc-921ba1466241'' and exists (select 1 from private.radarrisas_b3_synthetic_allowlist a where a.source_record_id=o.source_record_id and a.source_url=o.source_url))';
 changed:=replace(def,old,replacement);
 if changed=def then raise exception 'Definición de verificador inesperada'; end if;
 execute changed;
 select pg_get_functiondef('private.radarrisas_b3_guard_event_insert()'::regprocedure) into def;
 changed:=replace(def,'c.source_namespace=''ticketplus''', '(c.source_namespace=''ticketplus'' or (c.source_namespace=''club san miguel'' and c.source_record_id=''qa-sandbox-6b1026a1-5847-4fa1-b2cc-921ba1466241'' and c.ticket_url=''https://radarrisas-c2-synthetic.vercel.app/ticket.html''))');
 if changed=def then raise exception 'Guardia de inserción inesperada'; end if;
 def:=changed;
 changed:=replace(def,'c.source_url like ''https://ticketplus.cl/events/qa-sandbox-%''', '(c.source_url like ''https://ticketplus.cl/events/qa-sandbox-%'' or (c.source_record_id=''qa-sandbox-6b1026a1-5847-4fa1-b2cc-921ba1466241'' and c.source_url=''https://radarrisas-c2-synthetic.vercel.app/valid.json''))');
 if changed=def then raise exception 'URL de guardia de inserción inesperada'; end if;
 execute changed;
 select pg_get_functiondef('private.radarrisas_b3_guard_candidate_approval()'::regprocedure) into def;
 changed:=replace(def,'new.source_url like ''https://ticketplus.cl/events/qa-sandbox-%''', '(new.source_url like ''https://ticketplus.cl/events/qa-sandbox-%'' or (new.source_record_id=''qa-sandbox-6b1026a1-5847-4fa1-b2cc-921ba1466241'' and new.source_namespace=''club san miguel'' and new.source_url=''https://radarrisas-c2-synthetic.vercel.app/valid.json'' and new.ticket_url=''https://radarrisas-c2-synthetic.vercel.app/ticket.html''))');
 if changed=def then raise exception 'URL de guardia de aprobación inesperada'; end if;
 execute changed;
 select pg_get_functiondef('private.radarrisas_evaluation_context_v1(uuid,timestamp with time zone)'::regprocedure) into def;
 old := 'when ''Club San Miguel'' then o.source_url ~* ''^https://(www\.)?elclubsanmiguel\.com(/|$)''';
 replacement:=old || ' or (o.source_url=c.source_url and private.radarrisas_is_exact_c2_fixture_v1(c))';
 changed:=replace(def,old,replacement);
 if changed=def then raise exception 'Contexto de fuente inesperado'; end if;
 execute changed;
 select pg_get_functiondef('public.radarrisas_publish_verified_candidate_v1(uuid,uuid)'::regprocedure) into def;
 old := 'if upper(coalesce(c.comedian,'''')) like ''PRUEBA%'' or upper(coalesce(c.show,'''')) like ''%NO PUBLICAR%'' then';
 replacement := 'if (upper(coalesce(c.comedian,'''')) like ''PRUEBA%'' or upper(coalesce(c.show,'''')) like ''%NO PUBLICAR%'') and not private.radarrisas_is_exact_c2_fixture_v1(c) then';
 changed:=replace(def,old,replacement);
 if changed=def then raise exception 'Protección de prueba inesperada'; end if;
 def:=changed;
 old := 'when ''Club San Miguel'' then o.source_url ~* ''^https://(www\.)?elclubsanmiguel\.com(/|$)''';
 replacement:=old || ' or (o.source_url=c.source_url and private.radarrisas_is_exact_c2_fixture_v1(c))';
 changed:=replace(def,old,replacement);
 if changed=def then raise exception 'Protección de fuente inesperada'; end if;
 execute changed;
end $migration$;
commit;
