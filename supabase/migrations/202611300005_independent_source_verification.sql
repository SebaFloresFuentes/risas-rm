begin;
do $$ begin
 if not exists(select 1 from pg_roles where rolname='radarrisas_verifier') then create role radarrisas_verifier nologin noinherit; end if;
end $$;
grant radarrisas_verifier to authenticator;
grant usage on schema public to radarrisas_verifier;
create table private.radarrisas_verifier_principals (
 user_id uuid primary key references auth.users(id) on delete cascade,
 label text not null,
 enabled boolean not null default true,
 created_at timestamptz not null default now()
);
alter table private.radarrisas_verifier_principals enable row level security;
revoke all on private.radarrisas_verifier_principals from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;

-- One account can never act as both ingestor and verifier. Existing admin
-- claims are preserved for users who are neither registered principal.
create or replace function public.radarrisas_custom_access_token_hook(event jsonb)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare claims jsonb := coalesce(event->'claims','{}'::jsonb); uid uuid := nullif(event->>'user_id','')::uuid; ingest boolean; verify boolean;
begin
 select exists(select 1 from private.radarrisas_automation_principals where user_id=uid and enabled) into ingest;
 select exists(select 1 from private.radarrisas_verifier_principals where user_id=uid and enabled) into verify;
 if ingest and verify then raise exception 'Identidades técnicas superpuestas'; end if;
 if ingest then claims := jsonb_set(claims,'{role}',to_jsonb('radarrisas_automation'::text),true);
 elsif verify then claims := jsonb_set(claims,'{role}',to_jsonb('radarrisas_verifier'::text),true); end if;
 return jsonb_set(event,'{claims}',claims,true);
end $$;
revoke all on function public.radarrisas_custom_access_token_hook(jsonb) from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;
grant execute on function public.radarrisas_custom_access_token_hook(jsonb) to supabase_auth_admin;

create table public.event_source_verifications (
 id uuid primary key default gen_random_uuid(),
 observation_id uuid not null references public.event_evidence_observations(id),
 observation_hash text not null,
 performance_key text,
 source text not null,
 requested_url text not null,
 fetched_url text not null,
 checked_at timestamptz not null,
 expires_at timestamptz not null,
 verifier_version text not null check(verifier_version ~ '^[A-Za-z0-9._-]{1,80}$'),
 run_id uuid not null,
 verifier_user_id uuid not null references auth.users(id),
 result text not null check(result in ('verified','mismatch','unavailable')),
 attributes jsonb not null check(jsonb_typeof(attributes)='object' and octet_length(attributes::text)<=24000),
 conflicts jsonb not null check(jsonb_typeof(conflicts)='array' and octet_length(conflicts::text)<=12000),
 created_at timestamptz not null default now(),
 unique(run_id,observation_id)
);
alter table public.event_source_verifications enable row level security;
revoke all on public.event_source_verifications from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;
grant select on public.event_source_verifications to authenticated;
create policy source_verifications_admin_read on public.event_source_verifications for select to authenticated using(exists(select 1 from public.admin_users where user_id=auth.uid()));

create function public.radarrisas_get_verification_observation_v1(p_observation_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare o public.event_evidence_observations%rowtype; uid uuid:=auth.uid();
begin
 if coalesce(auth.jwt()->>'role','') <> 'radarrisas_verifier' or uid is null or not exists(select 1 from private.radarrisas_verifier_principals where user_id=uid and enabled) or exists(select 1 from private.radarrisas_automation_principals where user_id=uid and enabled) then raise exception 'Verificador no autorizado' using errcode='42501'; end if;
 select * into o from public.event_evidence_observations where id=p_observation_id;
 if not found then raise exception 'Observación inexistente' using errcode='22023'; end if;
 return jsonb_build_object('id',o.id,'source',o.source,'source_record_id',o.source_record_id,'source_url',o.source_url,'normalized_date',o.normalized_date,'normalized_time',o.normalized_time,'date_status',o.date_status,'evidence',o.evidence);
end $$;
revoke all on function public.radarrisas_get_verification_observation_v1(uuid) from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;
grant execute on function public.radarrisas_get_verification_observation_v1(uuid) to radarrisas_verifier;

create function public.radarrisas_record_source_verification_v1(p jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare o public.event_evidence_observations%rowtype; uid uuid := auth.uid(); checked timestamptz; rid uuid; inserted uuid; existing public.event_source_verifications%rowtype; result text;
begin
 if coalesce(auth.jwt()->>'role','') <> 'radarrisas_verifier' or uid is null or not exists(select 1 from private.radarrisas_verifier_principals where user_id=uid and enabled) or exists(select 1 from private.radarrisas_automation_principals where user_id=uid and enabled) then raise exception 'Verificador no autorizado' using errcode='42501'; end if;
 if jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>40000 then raise exception 'Verificación inválida' using errcode='22023'; end if;
 select * into o from public.event_evidence_observations where id=(p->>'observation_id')::uuid;
 if not found then raise exception 'Observación inexistente' using errcode='22023'; end if;
 rid := (p->>'run_id')::uuid; checked := (p->>'checked_at')::timestamptz; result := p->>'result';
 if rid is null or checked is null or checked>clock_timestamp()+interval '5 minutes' or checked<clock_timestamp()-interval '1 hour' or result not in ('verified','mismatch','unavailable') or result is null then raise exception 'Estado o fecha inválidos' using errcode='22023'; end if;
 if p->>'requested_url' is distinct from o.source_url or coalesce(p->>'fetched_url','') !~* '^https://[^/@[:space:]]+(/|$)' or jsonb_typeof(p->'attributes') is distinct from 'object' or jsonb_typeof(p->'conflicts') is distinct from 'array' then raise exception 'Procedencia inválida' using errcode='22023'; end if;
 if not (case o.source
   when 'Ticketplus' then p->>'fetched_url' ~* '^https://(www\.)?ticketplus\.cl(/|$)'
   when 'PuntoTicket' then p->>'fetched_url' ~* '^https://(www\.)?puntoticket\.com(/|$)'
   when 'Comedy Pass' then p->>'fetched_url' ~* '^https://(www\.)?comedypass\.online(/|$)'
   when 'Club San Miguel' then p->>'fetched_url' ~* '^https://(www\.)?elclubsanmiguel\.com(/|$)' or p->>'fetched_url' = 'https://linktree-premium-production.up.railway.app/api/shows'
   when 'Ticketealo' then p->>'fetched_url' ~* '^https://(www\.)?ticketealo\.cl(/|$)'
   when 'Palermo Teatro Bar' then p->>'fetched_url' ~* '^https://(www\.)?palermoteatrobar\.cl(/|$)'
   else false end) then raise exception 'Dominio de verificación no autorizado' using errcode='22023'; end if;
 if exists(select 1 from jsonb_each(p->'attributes') x where x.key not in ('title','event_date','event_time','venue','category','source_record_id','address','commune','region','evidence_excerpt') or jsonb_typeof(x.value) not in ('string','null')) or exists(select 1 from jsonb_array_elements(p->'conflicts') x where jsonb_typeof(x)<>'string') then raise exception 'Atributos de verificación inválidos' using errcode='22023'; end if;
 if result='verified' and jsonb_array_length(p->'conflicts')>0 then raise exception 'Resultado contradictorio' using errcode='22023'; end if;
 if result='verified' and (o.normalized_date is null or o.normalized_time is null or nullif(p->'attributes'->>'title','') is null or nullif(p->'attributes'->>'venue','') is null or nullif(p->'attributes'->>'category','') is null or p->'attributes'->>'event_date' is distinct from o.normalized_date::text or p->'attributes'->>'event_time' is distinct from to_char(o.normalized_time,'HH24:MI') or public.radarrisas_match_text_v1(p->'attributes'->>'title') <> public.radarrisas_match_text_v1(o.evidence->'fields'->'title'->>'value') or (nullif(o.evidence->'fields'->'venue'->>'value','') is not null and public.radarrisas_match_text_v1(p->'attributes'->>'venue') <> public.radarrisas_match_text_v1(o.evidence->'fields'->'venue'->>'value')) or (o.source_record_id is not null and p->'attributes'->>'source_record_id' is distinct from o.source_record_id)) then raise exception 'La verificación no coincide con la función' using errcode='22023'; end if;
 insert into public.event_source_verifications(observation_id,observation_hash,performance_key,source,requested_url,fetched_url,checked_at,expires_at,verifier_version,run_id,verifier_user_id,result,attributes,conflicts)
 values(o.id,o.payload_hash,o.performance_key,o.source,o.source_url,p->>'fetched_url',checked,checked+interval '24 hours',p->>'verifier_version',rid,uid,result,p->'attributes',p->'conflicts')
 on conflict(run_id,observation_id) do nothing returning id into inserted;
 if inserted is not null then return jsonb_build_object('status','inserted','id',inserted); end if;
 select * into existing from public.event_source_verifications where run_id=rid and observation_id=o.id;
 if existing.observation_hash<>o.payload_hash or existing.verifier_user_id<>uid or existing.result<>result or existing.attributes<>p->'attributes' or existing.conflicts<>p->'conflicts' or existing.checked_at<>checked or existing.fetched_url<>p->>'fetched_url' or existing.verifier_version<>p->>'verifier_version' then raise exception 'Verificación contradictoria' using errcode='23505'; end if;
 return jsonb_build_object('status','existing','id',existing.id);
end $$;
revoke all on function public.radarrisas_record_source_verification_v1(jsonb) from public,anon,authenticated,service_role,radarrisas_automation,radarrisas_verifier;
grant execute on function public.radarrisas_record_source_verification_v1(jsonb) to radarrisas_verifier;
commit;
