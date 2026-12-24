-- Append-only source observations. This is provenance, not proof of truth or publication authority.
begin;
create table public.event_evidence_observations (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null,
  observed_at timestamptz not null,
  extractor_version text not null check (extractor_version ~ '^[a-zA-Z0-9._-]{1,80}$'),
  source text not null check (source in ('Ticketplus','PuntoTicket','Comedy Pass','Club San Miguel','Ticketealo','Palermo Teatro Bar')),
  source_record_id text check (source_record_id is null or length(source_record_id) between 1 and 512),
  origin_key text not null check (origin_key ~ '^origin:v1:[a-f0-9]{64}$'),
  performance_key text check (performance_key is null or performance_key ~ '^performance:v1:[a-f0-9]{64}$'),
  source_url text not null check (length(source_url) <= 2048 and source_url ~* '^https://[^/@[:space:]]+(/|$)'),
  ticket_url text check (ticket_url is null or (length(ticket_url) <= 2048 and ticket_url ~* '^https://[^/@[:space:]]+(/|$)')),
  normalized_date date,
  normalized_time time,
  date_status text not null check (date_status in ('confirmed','inferred','ambiguous','unknown','contradictory')),
  year_inference_method text,
  evidence jsonb not null check (jsonb_typeof(evidence) = 'object' and octet_length(evidence::text) <= 24000),
  payload_hash text not null,
  created_at timestamptz not null default now(),
  constraint evidence_inferred_method check (date_status <> 'inferred' or nullif(btrim(year_inference_method),'') is not null),
  constraint evidence_performance_complete check (performance_key is null or (normalized_date is not null and normalized_time is not null))
);
create unique index event_evidence_observation_run_identity_idx on public.event_evidence_observations
  (run_id,source,origin_key,performance_key) nulls not distinct;
create index event_evidence_source_identity_idx on public.event_evidence_observations (source,origin_key,normalized_date,normalized_time);

-- Relations are reviewed assertions, not an automatic merge of candidates.
create table public.event_evidence_links (
  observation_id uuid not null references public.event_evidence_observations(id),
  candidate_id uuid not null references public.event_candidates(id),
  relation text not null check (relation in ('same_performance','possible_match','contradictory')),
  created_at timestamptz not null default now(),
  primary key (observation_id,candidate_id)
);
alter table public.event_evidence_observations enable row level security;
alter table public.event_evidence_links enable row level security;
revoke all on public.event_evidence_observations, public.event_evidence_links from public, anon, authenticated, service_role, radarrisas_automation;
grant select on public.event_evidence_observations, public.event_evidence_links to authenticated;
create policy evidence_admin_read on public.event_evidence_observations for select to authenticated using (exists (select 1 from public.admin_users a where a.user_id = auth.uid()));
create policy evidence_links_admin_read on public.event_evidence_links for select to authenticated using (exists (select 1 from public.admin_users a where a.user_id = auth.uid()));

create function public.radarrisas_record_event_evidence_v1(p_observation jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid; v_hash text; v_existing_hash text;
  v_run uuid; v_source text; v_origin text; v_performance text;
  v_observed timestamptz; v_date date; v_time time; v_status text; v_method text;
begin
  if coalesce(auth.jwt()->>'role','') <> 'radarrisas_automation' then raise exception 'Acceso no autorizado' using errcode='42501'; end if;
  if jsonb_typeof(p_observation) is distinct from 'object' or octet_length(p_observation::text)>32000 or jsonb_typeof(p_observation->'evidence') is distinct from 'object' then raise exception 'Observación inválida' using errcode='22023'; end if;
  v_run := (p_observation->>'run_id')::uuid;
  v_source := p_observation->>'source'; v_origin := p_observation->>'origin_key';
  v_performance := nullif(p_observation->>'performance_key','');
  v_observed := (p_observation->>'observed_at')::timestamptz;
  v_date := nullif(p_observation->>'normalized_date','')::date;
  v_time := nullif(p_observation->>'normalized_time','')::time;
  v_status := p_observation->>'date_status'; v_method := nullif(p_observation->>'year_inference_method','');
  if v_run is null or v_observed is null or v_observed > now() + interval '5 minutes' or v_observed < now() - interval '7 days' then raise exception 'Fecha de observación inválida' using errcode='22023'; end if;
  if jsonb_typeof(p_observation->'evidence'->'fields') is distinct from 'object' or jsonb_typeof(p_observation->'evidence'->'conflicts') is distinct from 'array' then raise exception 'Evidencia estructurada inválida' using errcode='22023'; end if;
  if v_performance is not null and (v_date is null or v_time is null or v_performance <> 'performance:v1:' || encode(sha256(convert_to(format('["%s","%s"]',v_date::text,to_char(v_time,'HH24:MI')),'UTF8')),'hex')) then raise exception 'Identidad de función inconsistente' using errcode='22023'; end if;
  if exists (select 1 from jsonb_each(p_observation->'evidence'->'fields') f where jsonb_typeof(f.value) is distinct from 'object' or coalesce(f.value->>'status','') not in ('confirmed','inferred','unknown','contradictory') or nullif(btrim(f.value->>'provenance'),'') is null) then raise exception 'Campo de evidencia inválido' using errcode='22023'; end if;
  if exists (select 1 from jsonb_array_elements(p_observation->'evidence'->'conflicts') c where jsonb_typeof(c) <> 'string') then raise exception 'Conflictos inválidos' using errcode='22023'; end if;
  if v_status not in ('confirmed','inferred','ambiguous','unknown','contradictory') or v_status is null then raise exception 'Confianza temporal inválida' using errcode='22023'; end if;
  v_hash := pg_catalog.md5(p_observation::text);
  insert into public.event_evidence_observations(run_id,observed_at,extractor_version,source,source_record_id,origin_key,performance_key,source_url,ticket_url,normalized_date,normalized_time,date_status,year_inference_method,evidence,payload_hash)
  values(v_run,v_observed,p_observation->>'extractor_version',v_source,nullif(p_observation->>'source_record_id',''),v_origin,v_performance,p_observation->>'source_url',nullif(p_observation->>'ticket_url',''),v_date,v_time,v_status,v_method,p_observation->'evidence',v_hash)
  on conflict (run_id,source,origin_key,performance_key) do nothing returning id into v_id;
  if v_id is not null then return jsonb_build_object('status','inserted','id',v_id); end if;
  select id,payload_hash into v_id,v_existing_hash from public.event_evidence_observations where run_id=v_run and source=v_source and origin_key=v_origin and performance_key is not distinct from v_performance;
  if v_hash is distinct from v_existing_hash then raise exception 'Observación existente con contenido contradictorio' using errcode='23505'; end if;
  return jsonb_build_object('status','existing_observation','id',v_id);
end $$;
revoke all on function public.radarrisas_record_event_evidence_v1(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.radarrisas_record_event_evidence_v1(jsonb) to radarrisas_automation;
commit;
