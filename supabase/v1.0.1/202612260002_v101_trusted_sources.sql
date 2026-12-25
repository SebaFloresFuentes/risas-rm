-- v1.0.1 (incremental sobre 202612260001): catálogo de enlaces confiables, estados de función y
-- destino de los enlaces de venta. Solo afecta a la sombra; no escribe candidatos ni publica.
begin;

create table if not exists public.radarrisas_trusted_domains (
  domain text primary key check (domain ~ '^[a-z0-9-]+(\.[a-z0-9-]+)+$'),
  subdomains boolean not null default false,
  check_redirects boolean not null default false
);
insert into public.radarrisas_trusted_domains (domain, subdomains, check_redirects) values
  ('comedypass.online', false, false), ('puntoticket.com', false, false), ('ticketplus.cl', false, false),
  ('passline.com', false, false), ('ticketmaster.cl', false, false), ('ticketealo.cl', false, false),
  ('clubsanmiguel.cl', false, false), ('elclubsanmiguel.com', false, false), ('palermoteatrobar.cl', false, false),
  ('lacomedia.cl', true, true), ('comediaticket.cl', true, true), ('ticketpro.cl', true, true)
on conflict (domain) do update set subdomains = excluded.subdomains, check_redirects = excluded.check_redirects;

create table if not exists public.radarrisas_performance_status (
  source text not null,
  source_url text not null,
  event_date date not null,
  event_time time not null,
  venue text,
  status text not null check (status in ('cancelled','sold_out','active')),
  observed_at timestamptz not null default now(),
  primary key (source, source_url, event_date, event_time)
);
create table if not exists public.radarrisas_link_checks (
  ticket_url text primary key,
  ok boolean not null,
  final_url text not null,
  checked_at timestamptz not null default now()
);
alter table public.radarrisas_trusted_domains enable row level security;
alter table public.radarrisas_performance_status enable row level security;
alter table public.radarrisas_link_checks enable row level security;
revoke all on table public.radarrisas_trusted_domains, public.radarrisas_performance_status, public.radarrisas_link_checks
  from public, anon, authenticated, service_role;

-- Restaura lo apartado por la reversión, si existe.
do $$ begin
  if to_regclass('public.radarrisas_v101_backup_performance_status') is not null then
    insert into public.radarrisas_performance_status select * from public.radarrisas_v101_backup_performance_status on conflict do nothing;
    drop table public.radarrisas_v101_backup_performance_status;
  end if;
end $$;

-- Dominio del catálogo que corresponde a un enlace https sin credenciales ni puerto.
create or replace function public.radarrisas_trusted_domain_v1(p_url text)
returns text language sql stable security definer set search_path = '' as $$
  select d.domain from public.radarrisas_trusted_domains d,
    lateral (select lower(substring(p_url from '^https://([A-Za-z0-9.-]+)(?:[/?#]|$)')) as host) h
  where h.host = d.domain or h.host = 'www.' || d.domain
     or (d.subdomains and right(h.host, length(d.domain) + 1) = '.' || d.domain)
  limit 1
$$;
revoke all on function public.radarrisas_trusted_domain_v1(text) from public, anon, authenticated, service_role;

create or replace function public.radarrisas_record_source_checks_v1(p_checks jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_statuses integer; v_links integer; v_published jsonb;
  s jsonb := coalesce(p_checks->'statuses', '[]'); l jsonb := coalesce(p_checks->'links', '[]');
begin
  if coalesce(auth.jwt()->>'role', '') <> 'radarrisas_automation' then
    raise exception 'Acceso de automatización no autorizado' using errcode = '42501';
  end if;
  if jsonb_typeof(s) <> 'array' or jsonb_typeof(l) <> 'array' or jsonb_array_length(s) > 1000 or jsonb_array_length(l) > 500 then
    raise exception 'Comprobaciones fuera de rango' using errcode = '22023';
  end if;
  insert into public.radarrisas_performance_status as t (source, source_url, event_date, event_time, venue, status)
  select distinct on (1, 2, 3, 4) i->>'source', i->>'source_url', (i->>'event_date')::date, (i->>'event_time')::time, i->>'venue', i->>'status'
    from jsonb_array_elements(s) i
  on conflict (source, source_url, event_date, event_time) do update set venue = excluded.venue, status = excluded.status, observed_at = now();
  get diagnostics v_statuses = row_count;
  insert into public.radarrisas_link_checks as t (ticket_url, ok, final_url)
  select distinct on (1) i->>'ticket_url', (i->>'ok')::boolean, i->>'final_url' from jsonb_array_elements(l) i
  on conflict (ticket_url) do update set ok = excluded.ok, final_url = excluded.final_url, checked_at = now();
  get diagnostics v_links = row_count;
  -- Aviso para revisión: funciones publicadas que la fuente da ahora por canceladas o agotadas.
  select coalesce(jsonb_agg(distinct jsonb_build_object('event_id', e.id, 'status', p.status)), '[]') into v_published
    from public.radarrisas_performance_status p
    join public.events e on e.event_date = p.event_date and e.event_time = p.event_time
     and public.radarrisas_match_text_v1(e.venue) = public.radarrisas_match_text_v1(p.venue)
   where p.status in ('cancelled', 'sold_out') and p.observed_at > now() - interval '24 hours'
     and e.event_date >= (now() at time zone 'America/Santiago')::date
     and not (p.status = 'sold_out' and e.sold_out);
  return jsonb_build_object('statuses', v_statuses, 'links', v_links, 'published_warnings', v_published);
end $$;
revoke all on function public.radarrisas_record_source_checks_v1(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.radarrisas_record_source_checks_v1(jsonb) to radarrisas_automation;

create or replace function public.radarrisas_shadow_evaluate_v1()
returns integer language plpgsql security definer set search_path = '' as $$
declare v_count integer; v_today date := (now() at time zone 'America/Santiago')::date;
begin
  if coalesce(auth.jwt()->>'role', '') <> 'radarrisas_automation'
     and (auth.uid() is null or not exists (select 1 from public.admin_users a where a.user_id = auth.uid())) then
    raise exception 'Acceso no autorizado' using errcode = '42501';
  end if;
  insert into public.radarrisas_shadow_decisions (candidate_id, evaluated_on, reasons, would_publish, would_publish_if_year_accepted)
  select c.id, v_today, r.reasons, cardinality(r.reasons) = 0, cardinality(array_remove(r.reasons, 'year_inferred')) = 0
  from public.event_candidates c
  left join public.radarrisas_candidate_sightings s on s.candidate_id = c.id
  cross join lateral (select array_remove(array[
    case when nullif(btrim(c.comedian), '') is null or nullif(btrim(c.venue), '') is null or nullif(btrim(c.comuna), '') is null
           or c.event_date is null or c.event_time is null then 'missing_fields' end,
    -- Sin título comercial basta «Comediante en recinto»: solo frena si tampoco hay comediante identificado.
    case when coalesce(btrim(c.show), '') in ('', 'Stand-up comedy')
           and (public.radarrisas_match_text_v1(c.comedian) = ''
             or public.radarrisas_match_text_v1(c.comedian) ~ '^(stand ?up|open ?mic|noche|show|comedia|comedy|humor|varios|elenco|artistas)( |$)')
         then 'show_not_identified' end,
    case when c.event_date is not null and c.event_date <= v_today then 'not_upcoming' end,
    case when public.radarrisas_trusted_domain_v1(c.ticket_url) is null then 'unofficial_link' end,
    -- Ticketeras con redirecciones: hace falta un destino confiable comprobado en las últimas 24 h.
    case when exists (select 1 from public.radarrisas_trusted_domains d where d.check_redirects
           and d.domain = public.radarrisas_trusted_domain_v1(c.ticket_url))
          and not exists (select 1 from public.radarrisas_link_checks k where k.ticket_url = c.ticket_url and k.ok
           and k.checked_at > now() - interval '24 hours' and public.radarrisas_trusted_domain_v1(k.final_url) is not null)
         then 'redirect_not_verified' end,
    -- Cancelada o agotada según su ficha, o según otra fuente del mismo recinto, día y hora sin nada vigente en contra.
    case when exists (select 1 from public.radarrisas_performance_status p where p.status = 'cancelled'
           and p.event_date = c.event_date and p.event_time = c.event_time
           and (p.source_url = c.source_url or public.radarrisas_match_text_v1(p.venue) = public.radarrisas_match_text_v1(c.venue)))
         then 'cancelled' end,
    case when exists (select 1 from public.radarrisas_performance_status p where p.status = 'sold_out'
           and p.event_date = c.event_date and p.event_time = c.event_time
           and (p.source_url = c.source_url or public.radarrisas_match_text_v1(p.venue) = public.radarrisas_match_text_v1(c.venue)))
         then 'sold_out' end,
    -- Vigencia: vale la lectura más reciente, sea la del alta o una observación posterior.
    case when coalesce(greatest(c.source_checked_at, s.last_seen_at), '-infinity') < now() - interval '24 hours' then 'stale_source' end,
    -- La fuente cambió un dato material y el candidato todavía no coincide con lo que dice ahora.
    case when exists (select 1 from jsonb_object_keys(s.changes) k where k in ('comedian','show','venue','comuna','ticket_url')
           and public.radarrisas_match_text_v1(to_jsonb(c)->>k) is distinct from public.radarrisas_match_text_v1(s.observed->>k))
         then 'source_changed' end,
    case when c.year_inferred then 'year_inferred' end,
    case when cardinality(c.review_flags) > 0 then 'review_flag' end,
    case when coalesce(c.history_classification, '') not in ('', 'review_required') then 'history_match' end,
    case when coalesce(c.editorial_notes, '') ~* '(posible (duplicado|coincidencia)|possible_match)' then 'possible_duplicate' end,
    case when exists (select 1 from public.events e where e.event_date = c.event_date and e.event_time = c.event_time
           and (public.radarrisas_match_text_v1(e.comedian) = public.radarrisas_match_text_v1(c.comedian)
             or public.radarrisas_match_text_v1(e.venue) = public.radarrisas_match_text_v1(c.venue))) then 'slot_already_published' end,
    case when not exists (select 1 from public.event_source_verifications v
           join public.event_evidence_observations o on o.id = v.observation_id
           where o.ticket_url = c.ticket_url and o.normalized_date::text = c.event_date::text
           and o.normalized_time::text like to_char(c.event_time, 'HH24:MI') || '%'
           and v.result = 'verified' and v.expires_at > now()) then 'not_independently_verified' end
  ]::text[], null) as reasons) r
  where c.review_status = 'pending'
  -- La decisión del día refleja la última evaluación; solo cuenta si cambió.
  on conflict (candidate_id, evaluated_on) do update set reasons = excluded.reasons,
    would_publish = excluded.would_publish, would_publish_if_year_accepted = excluded.would_publish_if_year_accepted, created_at = now()
    where radarrisas_shadow_decisions.reasons is distinct from excluded.reasons;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

commit;
