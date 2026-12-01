-- Controls only. No publication RPC is installed by this migration.
begin;
create table public.automatic_publishing_config (
  singleton boolean primary key default true check (singleton),
  mode text not null check (mode in ('MANUAL','HYBRID','EXTENDED')),
  enabled boolean not null default false,
  policy_version text not null check (policy_version ~ '^[A-Za-z0-9._-]{1,80}$'),
  authorized_sources jsonb not null default '{}'::jsonb check (jsonb_typeof(authorized_sources)='object'),
  revision bigint not null default 1 check (revision > 0),
  changed_at timestamptz not null default now(),
  changed_by uuid
);
insert into public.automatic_publishing_config(singleton,mode,enabled,policy_version,authorized_sources)
values(true,'MANUAL',false,'a2-v1','{}'::jsonb);

create table public.automatic_publishing_config_history (
  revision bigint primary key,
  mode text not null,
  enabled boolean not null,
  policy_version text not null,
  authorized_sources jsonb not null,
  changed_at timestamptz not null,
  changed_by uuid
);
insert into public.automatic_publishing_config_history
select revision,mode,enabled,policy_version,authorized_sources,changed_at,changed_by from public.automatic_publishing_config;

create table public.automatic_publishing_decisions (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references public.event_candidates(id),
  run_id uuid not null,
  source text,
  mode text,
  policy_version text,
  config_revision bigint,
  evaluated_at timestamptz not null default now(),
  result text not null check (result in ('blocked','review','published')),
  reasons jsonb not null check (jsonb_typeof(reasons)='array'),
  evidence jsonb not null default '{}'::jsonb check (jsonb_typeof(evidence)='object'),
  performance_identity text,
  event_id uuid references public.events(id),
  unique(run_id,candidate_id)
);

alter table public.automatic_publishing_config enable row level security;
alter table public.automatic_publishing_config_history enable row level security;
alter table public.automatic_publishing_decisions enable row level security;
revoke all on public.automatic_publishing_config,public.automatic_publishing_config_history,public.automatic_publishing_decisions from public,anon,authenticated,service_role,radarrisas_automation;
grant select on public.automatic_publishing_config,public.automatic_publishing_config_history,public.automatic_publishing_decisions to authenticated;
create policy auto_config_admin_read on public.automatic_publishing_config for select to authenticated using (exists(select 1 from public.admin_users where user_id=auth.uid()));
create policy auto_config_history_admin_read on public.automatic_publishing_config_history for select to authenticated using (exists(select 1 from public.admin_users where user_id=auth.uid()));
create policy auto_decisions_admin_read on public.automatic_publishing_decisions for select to authenticated using (exists(select 1 from public.admin_users where user_id=auth.uid()));

-- The same global transaction lock is used by manual publication. Future
-- automatic publication MUST take this lock before reading the config and
-- retain it through commit, so disabling waits for earlier transactions.
create function public.radarrisas_set_automatic_publishing_config_v1(p_mode text,p_enabled boolean,p_policy_version text,p_sources jsonb)
returns bigint language plpgsql security definer set search_path='' as $$
declare v_revision bigint; v_entry record;
begin
  if auth.uid() is null or not exists(select 1 from public.admin_users where user_id=auth.uid()) then
    raise exception 'Acceso administrativo no autorizado' using errcode='42501';
  end if;
  if p_mode is null or p_mode not in ('MANUAL','HYBRID','EXTENDED') or p_enabled is null or p_policy_version is null or p_policy_version !~ '^[A-Za-z0-9._-]{1,80}$' or jsonb_typeof(p_sources) is distinct from 'object' then
    raise exception 'Configuración inválida' using errcode='22023';
  end if;
  for v_entry in select key,value from jsonb_each(p_sources) loop
    if v_entry.key not in ('Ticketplus','PuntoTicket','Comedy Pass','Club San Miguel','Ticketealo','Palermo Teatro Bar') or jsonb_typeof(v_entry.value) <> 'boolean' then
      raise exception 'Autorización de fuente inválida' using errcode='22023';
    end if;
  end loop;
  perform pg_catalog.pg_advisory_xact_lock(19771024);
  update public.automatic_publishing_config set mode=p_mode,enabled=p_enabled,policy_version=p_policy_version,authorized_sources=p_sources,revision=revision+1,changed_at=clock_timestamp(),changed_by=auth.uid() where singleton returning revision into v_revision;
  if v_revision is null then raise exception 'Configuración ausente' using errcode='55000'; end if;
  insert into public.automatic_publishing_config_history select revision,mode,enabled,policy_version,authorized_sources,changed_at,changed_by from public.automatic_publishing_config where singleton;
  return v_revision;
end $$;
revoke all on function public.radarrisas_set_automatic_publishing_config_v1(text,boolean,text,jsonb) from public,anon,authenticated,service_role,radarrisas_automation;
grant execute on function public.radarrisas_set_automatic_publishing_config_v1(text,boolean,text,jsonb) to authenticated;

-- Fail closed until a server-side evaluator can establish trustworthy
-- provenance and parity with A.2. It cannot publish or mutate any records.
create function public.radarrisas_automatic_publication_gate_v1(p_candidate_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare cfg public.automatic_publishing_config%rowtype; c public.event_candidates%rowtype; reasons jsonb := '[]'::jsonb;
begin
  if coalesce(auth.jwt()->>'role','') <> 'radarrisas_automation' then raise exception 'Acceso no autorizado' using errcode='42501'; end if;
  select * into cfg from public.automatic_publishing_config where singleton;
  if not found then return jsonb_build_object('status','blocked','reasons',jsonb_build_array('config_missing')); end if;
  if cfg.policy_version <> 'a2-v1' or exists (select 1 from jsonb_each(cfg.authorized_sources) e where e.key not in ('Ticketplus','PuntoTicket','Comedy Pass','Club San Miguel','Ticketealo','Palermo Teatro Bar') or jsonb_typeof(e.value) <> 'boolean') then
    return jsonb_build_object('status','blocked','reasons',jsonb_build_array('config_invalid'));
  end if;
  select * into c from public.event_candidates where id=p_candidate_id;
  if not found then return jsonb_build_object('status','blocked','reasons',jsonb_build_array('candidate_missing')); end if;
  if cfg.enabled is not true then reasons := reasons || jsonb_build_array('disabled'); end if;
  if cfg.mode='MANUAL' then reasons := reasons || jsonb_build_array('manual_mode'); end if;
  if coalesce(cfg.authorized_sources->>c.ticket_provider,'false') <> 'true' then reasons := reasons || jsonb_build_array('source_not_authorized'); end if;
  if c.review_status <> 'pending' then reasons := reasons || jsonb_build_array('candidate_not_pending'); end if;
  reasons := reasons || jsonb_build_array('server_evidence_verification_not_implemented');
  return jsonb_build_object('status','blocked','mode',cfg.mode,'policy_version',cfg.policy_version,'config_revision',cfg.revision,'reasons',reasons);
end $$;
revoke all on function public.radarrisas_automatic_publication_gate_v1(uuid) from public,anon,authenticated,service_role,radarrisas_automation;
grant execute on function public.radarrisas_automatic_publication_gate_v1(uuid) to radarrisas_automation;
commit;
