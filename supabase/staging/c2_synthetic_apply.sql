-- TEMPORARY C.2 STAGING SCAFFOLDING (stckxqupsgcaifpwpshv). Never apply to
-- production and never place in supabase/migrations/. Requires explicit owner
-- authorization (R1). Reverted by c2_synthetic_remove.sql.
--
-- Admits exactly one synthetic fixture (namespace, record id, source URL and
-- ticket URL, editorial marker and allowlist row), adds the existing-event
-- visibility guard, and stores the original definitions, their md5 and ACL so
-- that removal restores them exactly. Any unexpected definition aborts the
-- whole transaction. 013 (inferred-year hold) and all other checks remain.
begin;
set local lock_timeout = '5s';
do $pre$
declare cfg public.automatic_publishing_config%rowtype;
begin
 if to_regclass('private.radarrisas_b3_synthetic_allowlist') is null then raise exception 'Guardia B.3 ausente'; end if;
 if to_regclass('private.radarrisas_c2_original_defs') is not null then raise exception 'Andamiaje C.2 ya aplicado'; end if;
 if to_regprocedure('public.radarrisas_claim_verification_v1(uuid,uuid,uuid)') is null then raise exception 'Migración 014 ausente'; end if;
 if position('mvp_date_not_confirmed' in pg_get_functiondef('public.radarrisas_publish_verified_candidate_v1(uuid,uuid)'::regprocedure))=0 then raise exception 'Protección 013 ausente'; end if;
 select * into cfg from public.automatic_publishing_config where singleton;
 if cfg.mode<>'MANUAL' or cfg.enabled or cfg.authorized_sources<>'{}'::jsonb then raise exception 'El motor debe estar en MANUAL, apagado y sin fuentes'; end if;
 if exists(select 1 from private.radarrisas_b3_synthetic_allowlist) then raise exception 'La allowlist debe estar vacía'; end if;
end $pre$;

create table private.radarrisas_c2_original_defs (
 signature text primary key,
 definition text not null,
 definition_md5 text not null,
 acl text,
 saved_at timestamptz not null default now()
);
revoke all on private.radarrisas_c2_original_defs from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;
insert into private.radarrisas_c2_original_defs(signature,definition,definition_md5,acl)
select s.sig, pg_get_functiondef(s.sig::regprocedure), md5(pg_get_functiondef(s.sig::regprocedure)), p.proacl::text
from (values
  ('public.radarrisas_record_source_verification_v1(jsonb)'),
  ('private.radarrisas_b3_guard_event_insert()'),
  ('private.radarrisas_b3_guard_candidate_approval()'),
  ('private.radarrisas_evaluation_context_v1(uuid,timestamp with time zone)'),
  ('public.radarrisas_publish_verified_candidate_v1(uuid,uuid)')
) s(sig) join pg_catalog.pg_proc p on p.oid=s.sig::regprocedure;
do $chk$ begin if (select count(*) from private.radarrisas_c2_original_defs)<>5 then raise exception 'Definiciones originales incompletas'; end if; end $chk$;

create function private.radarrisas_c2_patch_once(def text, old text, replacement text) returns text
language plpgsql immutable set search_path='' as $$
begin
 if old is null or length(old)=0 or (length(def)-length(replace(def,old,'')))/length(old)<>1 then
   raise exception 'Punto de parche ausente o repetido';
 end if;
 return replace(def,old,replacement);
end $$;
revoke all on function private.radarrisas_c2_patch_once(text,text,text) from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;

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
 changed:=private.radarrisas_c2_patch_once(def,old,replacement);
 if changed=def then raise exception 'Definición de verificador inesperada'; end if;
 execute changed;
 select pg_get_functiondef('private.radarrisas_b3_guard_event_insert()'::regprocedure) into def;
 changed:=private.radarrisas_c2_patch_once(def,'c.source_namespace=''ticketplus''', '(c.source_namespace=''ticketplus'' or (c.source_namespace=''club san miguel'' and c.source_record_id=''qa-sandbox-6b1026a1-5847-4fa1-b2cc-921ba1466241'' and c.ticket_url=''https://radarrisas-c2-synthetic.vercel.app/ticket.html''))');
 if changed=def then raise exception 'Guardia de inserción inesperada'; end if;
 def:=changed;
 changed:=private.radarrisas_c2_patch_once(def,'c.source_url like ''https://ticketplus.cl/events/qa-sandbox-%''', '(c.source_url like ''https://ticketplus.cl/events/qa-sandbox-%'' or (c.source_record_id=''qa-sandbox-6b1026a1-5847-4fa1-b2cc-921ba1466241'' and c.source_url=''https://radarrisas-c2-synthetic.vercel.app/valid.json''))');
 if changed=def then raise exception 'URL de guardia de inserción inesperada'; end if;
 execute changed;
 select pg_get_functiondef('private.radarrisas_b3_guard_candidate_approval()'::regprocedure) into def;
 changed:=private.radarrisas_c2_patch_once(def,'new.source_url like ''https://ticketplus.cl/events/qa-sandbox-%''', '(new.source_url like ''https://ticketplus.cl/events/qa-sandbox-%'' or (new.source_record_id=''qa-sandbox-6b1026a1-5847-4fa1-b2cc-921ba1466241'' and new.source_namespace=''club san miguel'' and new.source_url=''https://radarrisas-c2-synthetic.vercel.app/valid.json'' and new.ticket_url=''https://radarrisas-c2-synthetic.vercel.app/ticket.html''))');
 if changed=def then raise exception 'URL de guardia de aprobación inesperada'; end if;
 execute changed;
 select pg_get_functiondef('private.radarrisas_evaluation_context_v1(uuid,timestamp with time zone)'::regprocedure) into def;
 old := 'when ''Club San Miguel'' then o.source_url ~* ''^https://(www\.)?elclubsanmiguel\.com(/|$)''';
 replacement:=old || ' or (o.source_url=c.source_url and private.radarrisas_is_exact_c2_fixture_v1(c))';
 changed:=private.radarrisas_c2_patch_once(def,old,replacement);
 if changed=def then raise exception 'Contexto de fuente inesperado'; end if;
 execute changed;
 select pg_get_functiondef('public.radarrisas_publish_verified_candidate_v1(uuid,uuid)'::regprocedure) into def;
 old := 'if upper(coalesce(c.comedian,'''')) like ''PRUEBA%'' or upper(coalesce(c.show,'''')) like ''%NO PUBLICAR%'' then';
 replacement := 'if (upper(coalesce(c.comedian,'''')) like ''PRUEBA%'' or upper(coalesce(c.show,'''')) like ''%NO PUBLICAR%'') and not private.radarrisas_is_exact_c2_fixture_v1(c) then';
 changed:=private.radarrisas_c2_patch_once(def,old,replacement);
 if changed=def then raise exception 'Protección de prueba inesperada'; end if;
 def:=changed;
 old := 'when ''Club San Miguel'' then o.source_url ~* ''^https://(www\.)?elclubsanmiguel\.com(/|$)''';
 replacement:=old || ' or (o.source_url=c.source_url and private.radarrisas_is_exact_c2_fixture_v1(c))';
 changed:=private.radarrisas_c2_patch_once(def,old,replacement);
 if changed=def then raise exception 'Protección de fuente inesperada'; end if;
 execute changed;
end $migration$;

-- ACL and ownership must be unchanged by CREATE OR REPLACE.
do $acl$
declare r record;
begin
 for r in select o.signature,o.acl,p.proacl::text now_acl from private.radarrisas_c2_original_defs o join pg_catalog.pg_proc p on p.oid=o.signature::regprocedure loop
  if r.acl is distinct from r.now_acl then raise exception 'ACL alterada en %',r.signature; end if;
 end loop;
 if position('mvp_date_not_confirmed' in pg_get_functiondef('public.radarrisas_publish_verified_candidate_v1(uuid,uuid)'::regprocedure))=0 then raise exception 'Protección 013 perdida'; end if;
end $acl$;

-- Existing-event isolation: while C.2 runs, no visible event may be
-- reactivated or have public fields edited unless it is the exact allowlisted
-- fixture. Commercial columns are not listed and stay updatable.
create function private.radarrisas_c2_guard_existing_event_visibility() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.verified is true and new.archived_at is null and
    row(new.verified,new.archived_at,new.event_date,new.event_time,new.comedian,new.show,new.venue,new.comuna,new.ticket_provider,new.ticket_url,new.source_url,new.slug,new.image_url,new.featured,new.venue_address,new.organizer)
      is distinct from
    row(old.verified,old.archived_at,old.event_date,old.event_time,old.comedian,old.show,old.venue,old.comuna,old.ticket_provider,old.ticket_url,old.source_url,old.slug,old.image_url,old.featured,old.venue_address,old.organizer) and
    not exists (
      select 1 from public.event_candidates c
      where c.published_event_id=new.id and private.radarrisas_is_exact_c2_fixture_v1(c)
    ) then
   raise exception 'C2: activación o edición pública fuera de la fixture sintética' using errcode='42501';
 end if;
 return new;
end $$;
revoke all on function private.radarrisas_c2_guard_existing_event_visibility() from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;
create trigger radarrisas_c2_guard_existing_event_visibility
before update of verified,archived_at,event_date,event_time,comedian,show,venue,comuna,ticket_provider,ticket_url,source_url,slug,image_url,featured,venue_address,organizer
on public.events for each row execute function private.radarrisas_c2_guard_existing_event_visibility();
commit;
