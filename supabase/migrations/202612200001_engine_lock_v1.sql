-- Cerrojo del motor de publicación automática para v1.0 (P0).
-- Mientras el cerrojo esté cerrado, la única configuración válida es
-- MANUAL | enabled=false | authorized_sources={} . Independiente de la
-- consolidada: solo requiere 202611300004 y sus RPC administrativas.
-- No modifica filas existentes ni archiva/publica nada. Los administradores
-- de la aplicación NO pueden abrirlo: solo una migración explícita (v1.1).
-- Límite honesto: el propietario/superusuario de PostgreSQL puede alterar o
-- desactivar estos disparadores; no es protección absoluta frente a él.
begin;
set local lock_timeout = '5s';

do $$
begin
  if to_regclass('public.automatic_publishing_config') is null
     or to_regclass('public.automatic_publishing_config_history') is null
     or to_regprocedure('public.radarrisas_set_automatic_publishing_config_v1(text,boolean,text,jsonb)') is null
     or to_regclass('private.radarrisas_automation_principals') is null
     or to_regclass('private.radarrisas_verifier_principals') is null then
    raise exception 'engine_lock_v1 requiere 202611300004 y 202612010001 (config, historial, RPC y principales)';
  end if;
  if (select count(*) from public.automatic_publishing_config) <> 1
     or not exists (select 1 from public.automatic_publishing_config
                    where singleton and mode = 'MANUAL' and enabled = false and authorized_sources = '{}'::jsonb) then
    raise exception 'engine_lock_v1: la configuración no es exactamente MANUAL|false|{}; no se instala el cerrojo';
  end if;
  if to_regclass('private.radarrisas_engine_lock_v1') is not null then
    raise exception 'engine_lock_v1 ya está instalado';
  end if;
end $$;

create table private.radarrisas_engine_lock_v1 (
  singleton boolean primary key default true check (singleton),
  released boolean not null default false,
  release_ref text,
  released_at timestamptz,
  constraint radarrisas_engine_lock_release_ck check (
    (not released and release_ref is null and released_at is null)
    or (released and release_ref ~ '^v1_1-unlock-[A-Za-z0-9._-]{4,80}$' and released_at is not null))
);
insert into private.radarrisas_engine_lock_v1 (singleton, released) values (true, false);
alter table private.radarrisas_engine_lock_v1 enable row level security;
revoke all on private.radarrisas_engine_lock_v1 from public, anon, authenticated, service_role, radarrisas_automation, radarrisas_verifier;

-- Un solo disparador genérico (SECURITY INVOKER, search_path vacío). El único
-- escritor legítimo de la configuración es la RPC administrativa, que corre
-- como propietario; cualquier otro rol falla además por falta de privilegios.
create function private.radarrisas_engine_lock_guard_v1()
returns trigger language plpgsql set search_path = '' as $$
declare v_closed boolean;
begin
  if tg_table_name = 'automatic_publishing_config' then
    if tg_op in ('DELETE', 'TRUNCATE') then
      raise exception 'engine_locked_v1: la configuración del motor no puede eliminarse ni reemplazarse' using errcode = 'PT423';
    end if;
    select not l.released into v_closed from private.radarrisas_engine_lock_v1 l where l.singleton;
    if v_closed is null then
      raise exception 'engine_locked_v1: falta el registro del cerrojo (fallo cerrado)' using errcode = 'PT423';
    end if;
    if v_closed and (new.mode is distinct from 'MANUAL' or new.enabled is distinct from false or new.authorized_sources is distinct from '{}'::jsonb) then
      raise exception 'engine_locked_v1: v1.0 solo admite MANUAL, motor apagado y ninguna fuente autorizada' using errcode = 'PT423';
    end if;
    return new;
  elsif tg_table_name = 'automatic_publishing_config_history' then
    raise exception 'engine_locked_v1: el historial de configuración es de solo adición' using errcode = 'PT423';
  elsif tg_table_name = 'radarrisas_engine_lock_v1' then
    if tg_op in ('DELETE', 'TRUNCATE') then
      raise exception 'engine_locked_v1: el registro del cerrojo no puede eliminarse' using errcode = 'PT423';
    end if;
    if new.singleton is distinct from old.singleton then
      raise exception 'engine_locked_v1: registro inmutable' using errcode = 'PT423';
    end if;
    return new;
  end if;
  return null;
end $$;
revoke all on function private.radarrisas_engine_lock_guard_v1() from public, anon, authenticated, service_role, radarrisas_automation, radarrisas_verifier;

create trigger radarrisas_engine_lock_config_row_v1
  before insert or update or delete on public.automatic_publishing_config
  for each row execute function private.radarrisas_engine_lock_guard_v1();
create trigger radarrisas_engine_lock_config_trunc_v1
  before truncate on public.automatic_publishing_config
  for each statement execute function private.radarrisas_engine_lock_guard_v1();
create trigger radarrisas_engine_lock_history_row_v1
  before update or delete on public.automatic_publishing_config_history
  for each row execute function private.radarrisas_engine_lock_guard_v1();
create trigger radarrisas_engine_lock_history_trunc_v1
  before truncate on public.automatic_publishing_config_history
  for each statement execute function private.radarrisas_engine_lock_guard_v1();
create trigger radarrisas_engine_lock_self_row_v1
  before update or delete on private.radarrisas_engine_lock_v1
  for each row execute function private.radarrisas_engine_lock_guard_v1();
create trigger radarrisas_engine_lock_self_trunc_v1
  before truncate on private.radarrisas_engine_lock_v1
  for each statement execute function private.radarrisas_engine_lock_guard_v1();
-- Siguen activos aunque se use session_replication_role = replica.
alter table public.automatic_publishing_config enable always trigger radarrisas_engine_lock_config_row_v1;
alter table public.automatic_publishing_config enable always trigger radarrisas_engine_lock_config_trunc_v1;
alter table public.automatic_publishing_config_history enable always trigger radarrisas_engine_lock_history_row_v1;
alter table public.automatic_publishing_config_history enable always trigger radarrisas_engine_lock_history_trunc_v1;
alter table private.radarrisas_engine_lock_v1 enable always trigger radarrisas_engine_lock_self_row_v1;
alter table private.radarrisas_engine_lock_v1 enable always trigger radarrisas_engine_lock_self_trunc_v1;

-- Comprobación de solo lectura. Autoriza solo a administradores y a los
-- principales técnicos habilitados; cualquier otro rol recibe 42501.
create function public.radarrisas_engine_lock_status_v1()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := auth.uid(); claim_role text := coalesce(auth.jwt() ->> 'role', '');
  allowed boolean := false; n integer; cfg public.automatic_publishing_config%rowtype;
  lk private.radarrisas_engine_lock_v1%rowtype; trg integer; reasons text[] := '{}';
begin
  if uid is null then raise exception 'Acceso no autorizado' using errcode = '42501'; end if;
  if exists (select 1 from public.admin_users where user_id = uid) then allowed := true;
  elsif claim_role = 'radarrisas_automation' and exists (select 1 from private.radarrisas_automation_principals where user_id = uid and enabled) then allowed := true;
  elsif claim_role = 'radarrisas_verifier' and exists (select 1 from private.radarrisas_verifier_principals where user_id = uid and enabled) then allowed := true;
  end if;
  if not allowed then raise exception 'Acceso no autorizado' using errcode = '42501'; end if;
  select count(*) into n from public.automatic_publishing_config;
  select * into cfg from public.automatic_publishing_config where singleton;
  select * into lk from private.radarrisas_engine_lock_v1 where singleton;
  select count(*) into trg from pg_catalog.pg_trigger t
   where not t.tgisinternal and t.tgenabled = 'A' and t.tgname in (
     'radarrisas_engine_lock_config_row_v1','radarrisas_engine_lock_config_trunc_v1','radarrisas_engine_lock_history_row_v1',
     'radarrisas_engine_lock_history_trunc_v1','radarrisas_engine_lock_self_row_v1','radarrisas_engine_lock_self_trunc_v1');
  if n <> 1 then reasons := reasons || 'config_rows_not_one'::text; end if;
  if n = 1 and (cfg.mode <> 'MANUAL' or cfg.enabled or cfg.authorized_sources <> '{}'::jsonb) then reasons := reasons || 'config_not_manual_false_empty'::text; end if;
  if lk.singleton is null then reasons := reasons || 'lock_record_missing'::text;
  elsif lk.released then reasons := reasons || 'lock_released'::text; end if;
  if trg <> 6 then reasons := reasons || 'lock_triggers_missing_or_disabled'::text; end if;
  return jsonb_build_object('ok', cardinality(reasons) = 0, 'locked', coalesce(not lk.released, false), 'released', lk.released,
    'config_rows', n, 'mode', cfg.mode, 'enabled', cfg.enabled, 'authorized_sources', cfg.authorized_sources,
    'revision', cfg.revision, 'triggers', trg, 'reasons', to_jsonb(reasons), 'checked_at', clock_timestamp());
end $$;
revoke all on function public.radarrisas_engine_lock_status_v1() from public, anon, authenticated, service_role, radarrisas_automation, radarrisas_verifier;
grant execute on function public.radarrisas_engine_lock_status_v1() to authenticated, radarrisas_automation, radarrisas_verifier;

-- Garantía final: instalado, cerrado y sin cambiar la configuración.
do $$
begin
  if (select count(*) from public.automatic_publishing_config where mode = 'MANUAL' and enabled = false and authorized_sources = '{}'::jsonb) <> 1
     or (select count(*) from public.automatic_publishing_config) <> 1
     or (select count(*) from private.radarrisas_engine_lock_v1 where not released) <> 1 then
    raise exception 'engine_lock_v1: estado final inesperado';
  end if;
end $$;
commit;
