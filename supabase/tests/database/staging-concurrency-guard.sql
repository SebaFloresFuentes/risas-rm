-- TEMPORARY STAGING B.3 SAFETY GUARD. Never apply to production.
-- Empty allowlist fails closed: no real or synthetic publication is allowed.
-- Installation/removal requires separate explicit administrator authorization.
begin;
create table private.radarrisas_b3_synthetic_allowlist (
 candidate_id uuid primary key references public.event_candidates(id),
 source_record_id text not null,
 source_url text not null
);
revoke all on private.radarrisas_b3_synthetic_allowlist from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;

create function private.radarrisas_b3_guard_event_insert() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if not exists (
  select 1 from private.radarrisas_b3_synthetic_allowlist a
  join public.event_candidates c on c.id=a.candidate_id
  where c.review_status='pending' and c.source_namespace='ticketplus'
   and c.source_record_id=a.source_record_id and c.source_record_id like 'qa-sandbox-%'
   and c.source_url=a.source_url and c.source_url like 'https://ticketplus.cl/events/qa-sandbox-%'
   and coalesce(c.editorial_notes,'') like 'SYNTHETIC STAGING FIXTURE%'
   and new.comedian=btrim(c.comedian) and new.show=btrim(c.show)
   and new.event_date=c.event_date and new.event_time=c.event_time
   and new.venue=btrim(c.venue) and new.comuna=btrim(c.comuna)
   and new.ticket_url=c.ticket_url
   and new.slug in (
    trim(both '-' from lower(regexp_replace(translate(c.comedian||'-'||c.show||'-'||c.event_date::text,'ÁÉÍÓÚÜÑáéíóúüñ','AEIOUUNaeiouun'),'[^a-zA-Z0-9]+','-','g')))||'-'||left(replace(c.id::text,'-',''),8),
    'published-'||replace(c.id::text,'-','')
   )
 ) then raise exception 'B3: publicación fuera del inventario sintético' using errcode='42501'; end if;
 return new;
end $$;
revoke all on function private.radarrisas_b3_guard_event_insert() from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;
create trigger radarrisas_b3_guard_event_insert before insert on public.events for each row execute function private.radarrisas_b3_guard_event_insert();

create function private.radarrisas_b3_guard_candidate_approval() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if (new.review_status='approved' or new.published_event_id is not null) and
    (old.review_status is distinct from new.review_status or old.published_event_id is distinct from new.published_event_id) and
    not exists(select 1 from private.radarrisas_b3_synthetic_allowlist a where a.candidate_id=new.id and a.source_record_id=new.source_record_id and a.source_url=new.source_url and new.source_record_id like 'qa-sandbox-%' and new.source_url like 'https://ticketplus.cl/events/qa-sandbox-%' and coalesce(new.editorial_notes,'') like 'SYNTHETIC STAGING FIXTURE%')
 then raise exception 'B3: aprobación fuera del inventario sintético' using errcode='42501'; end if;
 return new;
end $$;
revoke all on function private.radarrisas_b3_guard_candidate_approval() from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;
create trigger radarrisas_b3_guard_candidate_approval before update of review_status,published_event_id on public.event_candidates for each row execute function private.radarrisas_b3_guard_candidate_approval();
commit;
