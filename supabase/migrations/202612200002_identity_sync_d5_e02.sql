-- 202612200002 — Sincronización de identidad D5 y protección temporal de revocación E0.2 (P0 v1.0).
-- Derivada, sin cambios de lógica, del borrador validado en staging (supabase/drafts/d5-identity-sync,
-- b9c31ed; aplicado en staging el 16-12-2026 con e1-apply.sh). No introduce reglas ni funcionalidades:
--   1. alinea, una sola vez y de forma atómica, las columnas de identidad de origen de las candidatas
--      PENDIENTES con su vínculo activo (D5, 202612070002);
--   2. un disparador AFTER INSERT en los vínculos hace lo mismo con los vínculos futuros;
--   3. E0.2: revocar un vínculo retira la identidad solo si es seguro; con evidencias, verificaciones o
--      decisión BLOQUEA la revocación (SQLSTATE 55006, «REVOCACION_BLOQUEADA»).
-- Es una instalación NUEVA: si cualquiera de sus objetos ya existe (p. ej. staging, donde se aplicó el
-- borrador) la migración SE DETIENE sin modificar nada; staging se concilia con
-- supabase/drafts/d5-identity-sync/reconcile/ (verificación de huellas + registro del historial), nunca
-- repitiendo el relleno. No modifica la consolidada ni las RPC de ingesta, resolución o publicación.
-- Orden: después de la consolidada (D5 202612070002); independiente del cerrojo 202612200001 y del archivado.
-- Reversión: supabase/rollback/202612200002_identity_sync_d5_e02_rollback.sql.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '120s';

do $$
declare v_missing text; v_present text;
begin
  -- Dependencias indispensables (integridad de identidad).
  select string_agg(x, ', ') into v_missing from (
    select 'tabla event_candidate_identity_links' x where to_regclass('public.event_candidate_identity_links') is null
    union all select 'tabla event_candidates' where to_regclass('public.event_candidates') is null
    union all select 'tabla event_evidence_links' where to_regclass('public.event_evidence_links') is null
    union all select 'tabla event_source_verifications' where to_regclass('public.event_source_verifications') is null
    union all select 'tabla admin_users' where to_regclass('public.admin_users') is null
    union all select 'RPC radarrisas_ingest_source_candidate_v2' where to_regprocedure('public.radarrisas_ingest_source_candidate_v2(jsonb,boolean)') is null
    union all select 'esquema private' where to_regnamespace('private') is null
    union all select 'rol radarrisas_automation' where not exists (select 1 from pg_roles where rolname = 'radarrisas_automation')
    union all select 'rol radarrisas_verifier' where not exists (select 1 from pg_roles where rolname = 'radarrisas_verifier')
    union all select 'columna ' || c from unnest(array['source_namespace','source_record_id','source_event_date','source_event_time','review_status','published_event_id']) c
      where to_regclass('public.event_candidates') is not null and not exists (select 1 from information_schema.columns where table_schema='public' and table_name='event_candidates' and column_name=c)
    union all select 'columna revoked_at/revocation_reason de los vínculos' where to_regclass('public.event_candidate_identity_links') is not null
      and (select count(*) from information_schema.columns where table_schema='public' and table_name='event_candidate_identity_links' and column_name in ('revoked_at','revocation_reason')) <> 2
  ) q;
  if v_missing is not null then raise exception 'D5-sync: faltan dependencias (%): aplique antes la consolidada', v_missing using errcode = '22023'; end if;
  -- Instalación nueva: ningún objeto propio puede existir (ni parcialmente). No se sobrescribe nada.
  select string_agg(x, ', ') into v_present from (
    select 'tabla event_candidate_identity_syncs' x where to_regclass('public.event_candidate_identity_syncs') is not null
    union all select 'función ' || p.proname from pg_proc p where p.pronamespace = 'private'::regnamespace
      and p.proname in ('radarrisas_identity_syncs_immutable_v1','radarrisas_apply_identity_sync_v1','radarrisas_withdraw_identity_sync_v1','radarrisas_identity_links_sync_trigger_v1','radarrisas_evidence_link_identity_guard_v1','radarrisas_backfill_identity_columns_v1','radarrisas_rollback_identity_sync_v1')
    union all select 'disparador ' || t.tgname from pg_trigger t where not t.tgisinternal
      and t.tgname in ('event_candidate_identity_links_sync_ins','event_candidate_identity_links_sync_rev','event_evidence_links_identity_guard','event_candidate_identity_syncs_immutable')
  ) q;
  if v_present is not null then
    raise exception 'D5-sync: ya existen objetos (%). No se sobrescribe nada; concilie con drafts/d5-identity-sync/reconcile/', v_present using errcode = '55000';
  end if;
end $$;

-- Concurrencia: ninguna escritura de candidatas ni de vínculos mientras se instala y se rellena (lock_timeout = 5 s).
lock table public.event_candidate_identity_links, public.event_candidates in share row exclusive mode;

-- Registro de cada sincronización: permite reversión exacta. El estado previo
-- de las cuatro columnas es siempre «todo nulo» (solo se completan candidatas
-- sin identidad; el CHECK de la tabla impide fechas sin namespace).
create table public.event_candidate_identity_syncs (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references public.event_candidates(id) on delete restrict,
  link_id uuid not null references public.event_candidate_identity_links(id) on delete restrict,
  origin text not null check (origin in ('backfill', 'trigger')),
  applied_source_namespace text not null,
  applied_source_record_id text not null,
  applied_source_event_date date,
  applied_source_event_time time,
  applied_at timestamptz not null default now(),
  applied_by uuid,
  link_revoked_at timestamptz,
  rolled_back_at timestamptz,
  rolled_back_by uuid,
  rollback_reason text check (rollback_reason is null or length(btrim(rollback_reason)) between 1 and 500),
  constraint event_candidate_identity_syncs_rollback check ((rolled_back_at is null) = (rollback_reason is null))
);
create unique index event_candidate_identity_syncs_candidate on public.event_candidate_identity_syncs (candidate_id) where rolled_back_at is null;
create unique index event_candidate_identity_syncs_link on public.event_candidate_identity_syncs (link_id) where rolled_back_at is null;

alter table public.event_candidate_identity_syncs enable row level security;
revoke all on table public.event_candidate_identity_syncs from public, anon, authenticated, service_role, radarrisas_automation, radarrisas_verifier;
grant select on table public.event_candidate_identity_syncs to authenticated;
create policy event_candidate_identity_syncs_admin_read on public.event_candidate_identity_syncs
  for select to authenticated using (exists (select 1 from public.admin_users a where a.user_id = auth.uid()));

-- Solo inserción; las únicas escrituras posteriores marcan una sola vez la
-- revocación del vínculo o la reversión. Nunca se borra.
create function private.radarrisas_identity_syncs_immutable_v1()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'Los registros de sincronización no se eliminan' using errcode = '42501'; end if;
  if (new.id, new.candidate_id, new.link_id, new.origin, new.applied_source_namespace, new.applied_source_record_id, new.applied_source_event_date, new.applied_source_event_time, new.applied_at, new.applied_by)
       is distinct from
     (old.id, old.candidate_id, old.link_id, old.origin, old.applied_source_namespace, old.applied_source_record_id, old.applied_source_event_date, old.applied_source_event_time, old.applied_at, old.applied_by)
     or (old.rolled_back_at is not null)
     or (old.link_revoked_at is not null and new.link_revoked_at is distinct from old.link_revoked_at)
  then raise exception 'Registro de sincronización inmutable' using errcode = '42501'; end if;
  return new;
end $$;
revoke all on function private.radarrisas_identity_syncs_immutable_v1() from public, anon, authenticated, service_role, radarrisas_automation, radarrisas_verifier;
create trigger event_candidate_identity_syncs_immutable
  before update or delete on public.event_candidate_identity_syncs
  for each row execute function private.radarrisas_identity_syncs_immutable_v1();

-- Sincroniza UN vínculo. Devuelve: synced | already_synced | skipped_revoked |
-- skipped_not_pending. Ante discrepancia, colisión o ambigüedad ABORTA (la
-- transacción llamadora, incluida la creación del vínculo, se deshace).
create function private.radarrisas_apply_identity_sync_v1(p_link_id uuid, p_origin text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_link public.event_candidate_identity_links;
  v_c public.event_candidates;
begin
  if p_origin is null or p_origin not in ('backfill', 'trigger') then raise exception 'Origen de sincronización inválido' using errcode = '22023'; end if;
  select * into v_link from public.event_candidate_identity_links where id = p_link_id;
  if not found then raise exception 'Vínculo inexistente' using errcode = '22023'; end if;
  -- Mismo cerrojo que la ingesta v1/v2 (reentrante dentro de la misma transacción).
  perform pg_catalog.pg_advisory_xact_lock(61235, pg_catalog.hashtext('source:v1:' || pg_catalog.md5(jsonb_build_array(v_link.source_namespace, v_link.source_record_id, v_link.source_event_date, v_link.source_event_time)::text)));
  select * into v_link from public.event_candidate_identity_links where id = p_link_id;
  if v_link.revoked_at is not null then return 'skipped_revoked'; end if;
  select * into v_c from public.event_candidates where id = v_link.candidate_id for update;
  if not found then raise exception 'Candidata inexistente' using errcode = '22023'; end if;
  -- Solo candidatas pendientes y sin evento publicado: las decididas no se tocan.
  if v_c.review_status <> 'pending' or v_c.published_event_id is not null then return 'skipped_not_pending'; end if;
  if v_c.source_namespace is not null or v_c.source_record_id is not null or v_c.source_event_date is not null or v_c.source_event_time is not null then
    if (v_c.source_namespace, v_c.source_record_id, v_c.source_event_date, v_c.source_event_time)
       is not distinct from (v_link.source_namespace, v_link.source_record_id, v_link.source_event_date, v_link.source_event_time) then
      return 'already_synced';
    end if;
    raise exception 'La candidata ya tiene una identidad de origen distinta de la del vínculo' using errcode = '22023';
  end if;
  if exists (select 1 from public.event_candidate_identity_links l where l.candidate_id = v_c.id and l.revoked_at is null and l.id <> v_link.id) then
    raise exception 'La candidata tiene más de un vínculo activo' using errcode = '22023';
  end if;
  if v_c.event_date is distinct from v_link.source_event_date or v_c.event_time is distinct from v_link.source_event_time then
    raise exception 'La función vigente de la candidata difiere de la del vínculo' using errcode = '22023';
  end if;
  if exists (select 1 from public.event_candidates x where x.id <> v_c.id and x.source_namespace = v_link.source_namespace and x.source_record_id = v_link.source_record_id
             and x.event_date is not distinct from v_c.event_date and x.event_time is not distinct from v_c.event_time) then
    raise exception 'La identidad del vínculo ya pertenece a otra candidata' using errcode = '23505';
  end if;
  update public.event_candidates
     set source_namespace = v_link.source_namespace, source_record_id = v_link.source_record_id,
         source_event_date = v_link.source_event_date, source_event_time = v_link.source_event_time
   where id = v_c.id and source_namespace is null and source_record_id is null and source_event_date is null and source_event_time is null
     and review_status = 'pending' and published_event_id is null;
  if not found then raise exception 'La candidata cambió durante la sincronización' using errcode = '40001'; end if;
  insert into public.event_candidate_identity_syncs (candidate_id, link_id, origin, applied_source_namespace, applied_source_record_id, applied_source_event_date, applied_source_event_time, applied_by)
  values (v_c.id, v_link.id, p_origin, v_link.source_namespace, v_link.source_record_id, v_link.source_event_date, v_link.source_event_time, auth.uid());
  return 'synced';
end $$;

-- PROTECCIÓN TEMPORAL DE REVOCACIÓN (E0.2). NO es la solución definitiva (esa es la
-- neutralización de identidades revocadas, requisito previo a habilitar el motor).
-- Se ejecuta ANTES de marcar el vínculo como revocado, en la misma transacción:
--   - sin sincronización activa para el vínculo → no hace nada (revocación normal);
--   - con sincronización: retira la identidad solo si es seguro (pendiente, sin evidencias
--     ni verificaciones dependientes, columnas intactas, guardia de URL heredada sin conflicto);
--   - en cualquier otro caso ABORTA la revocación entera con un motivo explícito
--     (SQLSTATE 55006, mensaje «REVOCACION_BLOQUEADA: <motivo>»), sin borrar ni cambiar nada.
-- Cerrojo: mismo orden que la sincronización y la ingesta (cerrojo de identidad → candidata FOR UPDATE).
create function private.radarrisas_withdraw_identity_sync_v1(p_link_id uuid, p_reason text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_link public.event_candidate_identity_links;
  v_s public.event_candidate_identity_syncs;
  v_c public.event_candidates;
  v_ev integer; v_ver integer; v_why text;
begin
  select * into v_link from public.event_candidate_identity_links where id = p_link_id;
  if not found then return 'no_sync'; end if;
  perform pg_catalog.pg_advisory_xact_lock(61235, pg_catalog.hashtext('source:v1:' || pg_catalog.md5(jsonb_build_array(v_link.source_namespace, v_link.source_record_id, v_link.source_event_date, v_link.source_event_time)::text)));
  select * into v_s from public.event_candidate_identity_syncs where link_id = p_link_id and rolled_back_at is null;
  if not found then return 'no_sync'; end if;
  select * into v_c from public.event_candidates where id = v_s.candidate_id for update;
  select count(*) into v_ev from public.event_evidence_links el where el.candidate_id = v_c.id;
  select count(*) into v_ver from public.event_source_verifications sv where sv.observation_id in (select el.observation_id from public.event_evidence_links el where el.candidate_id = v_c.id);
  v_why := case
    when v_ev > 0 then 'evidence_dependent'
    when v_c.review_status <> 'pending' or v_c.published_event_id is not null then 'candidate_decided'
    when (v_c.source_namespace, v_c.source_record_id, v_c.source_event_date, v_c.source_event_time)
         is distinct from (v_s.applied_source_namespace, v_s.applied_source_record_id, v_s.applied_source_event_date, v_s.applied_source_event_time) then 'identity_changed_after_sync'
    end;
  if v_why is null then
    begin
      update public.event_candidates set source_namespace = null, source_record_id = null, source_event_date = null, source_event_time = null where id = v_c.id;
    exception when unique_violation then v_why := 'legacy_url_guard';
    end;
  end if;
  if v_why is not null then
    raise exception 'REVOCACION_BLOQUEADA: %', v_why using errcode = '55006',
      detail = jsonb_build_object('link_id', p_link_id, 'candidate_id', v_c.id, 'reason', v_why, 'evidence_links', v_ev, 'verifications', v_ver, 'review_status', v_c.review_status, 'published', v_c.published_event_id is not null)::text,
      hint = 'Protección temporal: la identidad sincronizada sigue siendo la vigente. Rechace la candidata (decisión editorial) o consulte el procedimiento; la neutralización definitiva está pendiente.';
  end if;
  update public.event_candidate_identity_syncs set rolled_back_at = now(), rolled_back_by = auth.uid(), rollback_reason = left(coalesce(nullif(btrim(p_reason), ''), 'retiro'), 500) where id = v_s.id;
  return 'withdrawn';
end $$;

create function private.radarrisas_identity_links_sync_trigger_v1()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform private.radarrisas_apply_identity_sync_v1(new.id, 'trigger');
  else
    perform private.radarrisas_withdraw_identity_sync_v1(new.id, 'Vínculo revocado: ' || coalesce(new.revocation_reason, ''));
  end if;
  return new;
end $$;
create trigger event_candidate_identity_links_sync_ins after insert on public.event_candidate_identity_links
  for each row execute function private.radarrisas_identity_links_sync_trigger_v1();
-- BEFORE: la revocación y el retiro de la identidad son una sola unidad atómica y la protección puede abortarla.
create trigger event_candidate_identity_links_sync_rev before update of revoked_at on public.event_candidate_identity_links
  for each row when (old.revoked_at is null and new.revoked_at is not null) execute function private.radarrisas_identity_links_sync_trigger_v1();

-- Asociación vs revocación concurrentes: toda asociación de evidencias bloquea la candidata
-- (FOR SHARE) y vuelve a comprobar su identidad con la fila vigente; la revocación la bloquea FOR UPDATE.
-- Gana el primero: o la evidencia queda registrada (y la revocación se bloquea) o la identidad
-- se retiró antes (y la asociación se rechaza).
create function private.radarrisas_evidence_link_identity_guard_v1()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_c public.event_candidates;
begin
  select * into v_c from public.event_candidates where id = new.candidate_id for share;
  if new.relation = 'same_source_record' and (v_c.source_record_id is null
     or exists (select 1 from public.event_candidate_identity_syncs s where s.candidate_id = v_c.id and s.rolled_back_at is null and s.link_revoked_at is not null)) then
    raise exception 'ASOCIACION_BLOQUEADA: la identidad de origen de la candidata fue retirada o revocada' using errcode = '55006';
  end if;
  return new;
end $$;
create trigger event_evidence_links_identity_guard before insert on public.event_evidence_links
  for each row execute function private.radarrisas_evidence_link_identity_guard_v1();

-- Completa las candidatas heredadas. p_apply=false solo informa. Con
-- p_apply=true aborta, sin cambios, si hay CUALQUIER anomalía.
create function private.radarrisas_backfill_identity_columns_v1(p_apply boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_active integer; v_eligible integer; v_already integer; v_not_pending integer; v_anomalies integer;
  v_synced integer := 0; v_res text; v_link uuid;
begin
  perform pg_catalog.pg_advisory_xact_lock(61236, 1);
  drop table if exists pg_temp.d5_sync_scan;
  create temp table pg_temp.d5_sync_scan on commit drop as
  select l.id link_id, l.candidate_id, c.review_status, c.published_event_id,
    case
      when c.review_status <> 'pending' or c.published_event_id is not null then 'not_pending'
      when (c.source_namespace, c.source_record_id, c.source_event_date, c.source_event_time) is not distinct from (l.source_namespace, l.source_record_id, l.source_event_date, l.source_event_time) then 'already_synced'
      when c.source_namespace is not null or c.source_record_id is not null or c.source_event_date is not null or c.source_event_time is not null then 'anomaly_other_identity'
      when (select count(*) from public.event_candidate_identity_links o where o.candidate_id = c.id and o.revoked_at is null) > 1 then 'anomaly_multiple_links'
      when c.event_date is distinct from l.source_event_date or c.event_time is distinct from l.source_event_time then 'anomaly_performance_differs'
      when exists (select 1 from public.event_candidates x where x.id <> c.id and x.source_namespace = l.source_namespace and x.source_record_id = l.source_record_id
                   and x.event_date is not distinct from c.event_date and x.event_time is not distinct from c.event_time) then 'anomaly_collision'
      when (select count(*) from public.event_candidate_identity_links o
            where o.revoked_at is null and o.source_namespace = l.source_namespace and o.source_record_id = l.source_record_id
              and o.candidate_id in (select c2.id from public.event_candidates c2 where c2.event_date is not distinct from c.event_date and c2.event_time is not distinct from c.event_time)) > 1 then 'anomaly_collision'
      else 'eligible' end as class
  from public.event_candidate_identity_links l join public.event_candidates c on c.id = l.candidate_id
  where l.revoked_at is null;
  select count(*), count(*) filter (where class = 'eligible'), count(*) filter (where class = 'already_synced'), count(*) filter (where class = 'not_pending'), count(*) filter (where class like 'anomaly%')
    into v_active, v_eligible, v_already, v_not_pending, v_anomalies from pg_temp.d5_sync_scan;
  if p_apply then
    if v_anomalies > 0 then
      raise exception 'Sincronización abortada: % anomalía(s) de identidad (%)', v_anomalies,
        (select string_agg(class || '=' || n, ', ') from (select class, count(*) n from pg_temp.d5_sync_scan where class like 'anomaly%' group by 1 order by 1) q) using errcode = '22023';
    end if;
    for v_link in select link_id from pg_temp.d5_sync_scan where class = 'eligible' order by link_id loop
      v_res := private.radarrisas_apply_identity_sync_v1(v_link, 'backfill');
      if v_res <> 'synced' then raise exception 'Sincronización inesperada (%)', v_res using errcode = '22023'; end if;
      v_synced := v_synced + 1;
    end loop;
    if v_synced <> v_eligible then raise exception 'Sincronizadas % de % elegibles', v_synced, v_eligible using errcode = '22023'; end if;
  end if;
  return jsonb_build_object('applied', p_apply, 'active_links', v_active, 'eligible', v_eligible, 'synced', v_synced, 'already_synced', v_already, 'skipped_not_pending', v_not_pending, 'anomalies', v_anomalies);
end $$;

-- Reversión: solo las candidatas aún pendientes cuyas columnas siguen siendo
-- exactamente las aplicadas; el resto se conserva y se informa.
create function private.radarrisas_rollback_identity_sync_v1(p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_s public.event_candidate_identity_syncs; v_c public.event_candidates; v_done integer := 0; v_kept integer := 0; v_kept_ev integer := 0; v_blocked integer := 0;
begin
  if nullif(btrim(p_reason), '') is null then raise exception 'Motivo obligatorio' using errcode = '22023'; end if;
  perform pg_catalog.pg_advisory_xact_lock(61236, 1);
  for v_s in select * from public.event_candidate_identity_syncs where rolled_back_at is null order by id loop
    select * into v_c from public.event_candidates where id = v_s.candidate_id for update;
    if exists (select 1 from public.event_evidence_links el where el.candidate_id = v_c.id) then
      -- Hay evidencias asociadas por la identidad sincronizada: retirarla las dejaría incoherentes. Se conserva y se informa.
      v_kept_ev := v_kept_ev + 1;
    elsif v_c.review_status = 'pending' and v_c.published_event_id is null
       and (v_c.source_namespace, v_c.source_record_id, v_c.source_event_date, v_c.source_event_time)
           is not distinct from (v_s.applied_source_namespace, v_s.applied_source_record_id, v_s.applied_source_event_date, v_s.applied_source_event_time) then
      begin
        update public.event_candidates set source_namespace = null, source_record_id = null, source_event_date = null, source_event_time = null where id = v_c.id;
        update public.event_candidate_identity_syncs set rolled_back_at = now(), rolled_back_by = auth.uid(), rollback_reason = left(btrim(p_reason), 500) where id = v_s.id;
        v_done := v_done + 1;
      exception when unique_violation then
        -- La guardia de URL heredada impide dejar la candidata sin identidad (otra candidata comparte URL, fecha y hora): se conserva.
        v_blocked := v_blocked + 1;
      end;
    else
      v_kept := v_kept + 1;
    end if;
  end loop;
  return jsonb_build_object('rolled_back', v_done, 'kept', v_kept, 'kept_with_evidence', v_kept_ev, 'kept_legacy_guard', v_blocked);
end $$;

revoke all on function private.radarrisas_apply_identity_sync_v1(uuid, text) from public, anon, authenticated, service_role, radarrisas_automation, radarrisas_verifier;
revoke all on function private.radarrisas_withdraw_identity_sync_v1(uuid, text) from public, anon, authenticated, service_role, radarrisas_automation, radarrisas_verifier;
revoke all on function private.radarrisas_identity_links_sync_trigger_v1() from public, anon, authenticated, service_role, radarrisas_automation, radarrisas_verifier;
revoke all on function private.radarrisas_evidence_link_identity_guard_v1() from public, anon, authenticated, service_role, radarrisas_automation, radarrisas_verifier;
revoke all on function private.radarrisas_backfill_identity_columns_v1(boolean) from public, anon, authenticated, service_role, radarrisas_automation, radarrisas_verifier;
revoke all on function private.radarrisas_rollback_identity_sync_v1(text) from public, anon, authenticated, service_role, radarrisas_automation, radarrisas_verifier;


-- Paso único y atómico: ante cualquier anomalía la migración entera se aborta.
do $$ declare r jsonb; begin
  r := private.radarrisas_backfill_identity_columns_v1(true);
  raise notice 'D5-sync backfill: %', r;
end $$;

-- Auditoría de permisos y disparadores (la migración falla si algo no coincide con lo esperado).
do $$
declare v_bad text;
begin
  select string_agg(x, ', ') into v_bad from (
    select 'privilegio de escritura de ' || r || ' sobre la tabla de sincronizaciones' x
      from unnest(array['anon','authenticated','service_role','radarrisas_automation','radarrisas_verifier']) r
     where has_table_privilege(r, 'public.event_candidate_identity_syncs', 'insert') or has_table_privilege(r, 'public.event_candidate_identity_syncs', 'update')
        or has_table_privilege(r, 'public.event_candidate_identity_syncs', 'delete') or has_table_privilege(r, 'public.event_candidate_identity_syncs', 'truncate')
        or has_table_privilege(r, 'public.event_candidate_identity_syncs', 'references') or has_table_privilege(r, 'public.event_candidate_identity_syncs', 'trigger')
    union all select 'select de ' || r from unnest(array['anon','service_role','radarrisas_automation','radarrisas_verifier']) r where has_table_privilege(r, 'public.event_candidate_identity_syncs', 'select')
    union all select 'EXECUTE de ' || r || ' sobre ' || p.oid::regprocedure::text
      from pg_proc p, unnest(array['anon','authenticated','service_role','radarrisas_automation','radarrisas_verifier']) r
     where p.pronamespace = 'private'::regnamespace and p.proname in ('radarrisas_identity_syncs_immutable_v1','radarrisas_apply_identity_sync_v1','radarrisas_withdraw_identity_sync_v1','radarrisas_identity_links_sync_trigger_v1','radarrisas_evidence_link_identity_guard_v1','radarrisas_backfill_identity_columns_v1','radarrisas_rollback_identity_sync_v1')
       and has_function_privilege(r, p.oid, 'execute')
    union all select 'función sin search_path vacío: ' || p.proname from pg_proc p where p.pronamespace = 'private'::regnamespace
      and p.proname in ('radarrisas_identity_syncs_immutable_v1','radarrisas_apply_identity_sync_v1','radarrisas_withdraw_identity_sync_v1','radarrisas_identity_links_sync_trigger_v1','radarrisas_evidence_link_identity_guard_v1','radarrisas_backfill_identity_columns_v1','radarrisas_rollback_identity_sync_v1')
       and not coalesce(p.proconfig, '{}'::text[]) @> array['search_path=""']
    union all select 'disparador ausente o no habilitado: ' || n from unnest(array['event_candidate_identity_links_sync_ins','event_candidate_identity_links_sync_rev','event_evidence_links_identity_guard','event_candidate_identity_syncs_immutable']) n
      where not exists (select 1 from pg_trigger t where t.tgname = n and not t.tgisinternal and t.tgenabled = 'O')
    union all select 'RLS desactivada en la tabla de sincronizaciones' where not (select relrowsecurity from pg_class where oid = 'public.event_candidate_identity_syncs'::regclass)
  ) q;
  if v_bad is not null then raise exception 'D5-sync: auditoría de permisos fallida (%)', v_bad using errcode = '42501'; end if;
end $$;

commit;
