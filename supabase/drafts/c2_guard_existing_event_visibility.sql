-- Draft for isolated local testing only. Do not apply to staging without
-- separate authorization and verification of the existing B.3 guard.
begin;
create function private.radarrisas_c2_guard_existing_event_visibility() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.verified is true and new.archived_at is null and
    row(new.verified,new.archived_at,new.event_date,new.event_time,new.comedian,new.show,new.venue,new.comuna,new.ticket_provider,new.ticket_url,new.source_url,new.slug,new.image_url,new.featured,new.venue_address,new.organizer)
      is distinct from
    row(old.verified,old.archived_at,old.event_date,old.event_time,old.comedian,old.show,old.venue,old.comuna,old.ticket_provider,old.ticket_url,old.source_url,old.slug,old.image_url,old.featured,old.venue_address,old.organizer) and
    not exists (
      select 1 from private.radarrisas_b3_synthetic_allowlist a
      join public.event_candidates c on c.id=a.candidate_id
      where c.published_event_id=new.id and c.source_record_id=a.source_record_id
        and c.source_url=a.source_url and c.source_record_id like 'qa-sandbox-%'
        and c.source_url like 'https://ticketplus.cl/events/qa-sandbox-%'
        and coalesce(c.editorial_notes,'') like 'SYNTHETIC STAGING FIXTURE%'
    ) then
   raise exception 'C2: activación o edición pública fuera del inventario sintético' using errcode='42501';
 end if;
 return new;
end $$;
revoke all on function private.radarrisas_c2_guard_existing_event_visibility() from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;
create trigger radarrisas_c2_guard_existing_event_visibility
before update of verified,archived_at,event_date,event_time,comedian,show,venue,comuna,ticket_provider,ticket_url,source_url,slug,image_url,featured,venue_address,organizer
on public.events for each row execute function private.radarrisas_c2_guard_existing_event_visibility();
commit;
