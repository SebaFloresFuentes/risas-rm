-- Reverts c2_synthetic_apply.sql on staging (stckxqupsgcaifpwpshv) only.
-- Requires explicit owner authorization (R7) and a closed engine. Restores the
-- exact original definitions (verified by md5 and ACL) and removes the
-- temporary guard. Synthetic candidates, events, observations, verifications,
-- decisions, claims and audit history are kept; nothing is deleted.
begin;
set local lock_timeout = '5s';
do $pre$
declare cfg public.automatic_publishing_config%rowtype;
begin
 if to_regclass('private.radarrisas_c2_original_defs') is null then raise exception 'Andamiaje C.2 no aplicado'; end if;
 select * into cfg from public.automatic_publishing_config where singleton;
 if cfg.mode<>'MANUAL' or cfg.enabled or cfg.authorized_sources<>'{}'::jsonb then raise exception 'Ejecute antes la parada de emergencia: MANUAL, apagado y sin fuentes'; end if;
 if exists(select 1 from private.radarrisas_b3_synthetic_allowlist) then raise exception 'Vacíe antes la allowlist sintética'; end if;
end $pre$;

drop trigger radarrisas_c2_guard_existing_event_visibility on public.events;
drop function private.radarrisas_c2_guard_existing_event_visibility();

do $restore$
declare r record; now_acl text;
begin
 for r in select * from private.radarrisas_c2_original_defs order by signature loop
  execute r.definition;
  select p.proacl::text into now_acl from pg_catalog.pg_proc p where p.oid=r.signature::regprocedure;
  if md5(pg_get_functiondef(r.signature::regprocedure))<>r.definition_md5 then raise exception 'Restauración no idéntica: %',r.signature; end if;
  if now_acl is distinct from r.acl then raise exception 'ACL no restaurada: %',r.signature; end if;
 end loop;
end $restore$;

drop function private.radarrisas_is_exact_c2_fixture_v1(public.event_candidates);
drop function private.radarrisas_c2_patch_once(text,text,text);
drop table private.radarrisas_c2_original_defs;
commit;
