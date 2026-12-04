-- Remove only temporary B.3 guard artifacts, and only after safe shutdown.
begin;
do $$ begin
 if not exists(select 1 from public.automatic_publishing_config where singleton and mode='MANUAL' and enabled=false and authorized_sources='{}'::jsonb) then raise exception 'B3: configuración no está cerrada'; end if;
 if exists(select 1 from public.events e join private.radarrisas_b3_synthetic_allowlist a on e.source_url=a.source_url where e.verified and e.archived_at is null) then raise exception 'B3: hay eventos sintéticos activos'; end if;
end $$;
drop trigger radarrisas_b3_guard_event_insert on public.events;
drop trigger radarrisas_b3_guard_candidate_approval on public.event_candidates;
drop function private.radarrisas_b3_guard_event_insert();
drop function private.radarrisas_b3_guard_candidate_approval();
drop table private.radarrisas_b3_synthetic_allowlist;
commit;
