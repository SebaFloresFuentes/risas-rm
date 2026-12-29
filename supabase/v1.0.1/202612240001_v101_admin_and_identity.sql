-- RadarRisas v1.0.1: identificadores estructurados, administración de publicadas, aprobación masiva y
-- evaluación en sombra. Aditiva. NO aplicada en producción. Reversión: supabase/rollback/202612240001_v101_rollback.sql
begin;

alter table public.event_candidates
  add column if not exists original_title text,
  add column if not exists source_product_id text,
  add column if not exists year_inferred boolean not null default false,
  add column if not exists history_classification text,
  add column if not exists review_flags text[] not null default '{}';

-- Las columnas mandan y son permanentes: editar las notas no las borra.
create or replace function public.radarrisas_derive_candidate_fields_v1()
returns trigger language plpgsql set search_path = '' as $$
declare n text := coalesce(new.editorial_notes, '');
begin
  if tg_op = 'UPDATE' then
    new.original_title := coalesce(old.original_title, new.original_title);
    new.source_product_id := coalesce(old.source_product_id, new.source_product_id);
    new.history_classification := coalesce(new.history_classification, old.history_classification);
    new.year_inferred := old.year_inferred or new.year_inferred;
    new.review_flags := coalesce((select array_agg(distinct f order by f) from unnest(coalesce(old.review_flags, '{}') || coalesce(new.review_flags, '{}')) f), '{}');
  end if;
  new.original_title := coalesce(new.original_title, nullif(btrim(substring(n from '[Tt][íi]tulo original:\s*([^;]+)')), ''));
  new.history_classification := coalesce(new.history_classification, substring(n from 'Historia:\s*([a-z_]+)'));
  new.year_inferred := coalesce(new.year_inferred, false) or n ~* '(año inferido|fecha inferida|date.?status.?inferred)';
  if n ~* 'contradicci[óo]n de (hora|horario|fecha)' and not ('schedule_conflict' = any (new.review_flags)) then
    new.review_flags := array_append(new.review_flags, 'schedule_conflict');
  end if;
  return new;
end $$;
revoke all on function public.radarrisas_derive_candidate_fields_v1() from public, anon, authenticated, service_role;
drop trigger if exists radarrisas_candidate_structured_v1 on public.event_candidates;
create trigger radarrisas_candidate_structured_v1 before insert or update on public.event_candidates
  for each row execute function public.radarrisas_derive_candidate_fields_v1();
update public.event_candidates set editorial_notes = editorial_notes;

-- El rol técnico solo completa identificadores vacíos de candidatos pendientes.
create or replace function public.radarrisas_set_candidate_identifiers_v1(p_candidate_id uuid, p_fields jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_title text := nullif(btrim(p_fields->>'original_title'), ''); v_product text := nullif(btrim(p_fields->>'source_product_id'), ''); v_done integer;
begin
  if coalesce(auth.jwt()->>'role', '') <> 'radarrisas_automation' then
    raise exception 'Acceso de automatización no autorizado' using errcode = '42501';
  end if;
  if length(coalesce(v_title, '')) > 500 or (v_product is not null and v_product !~ '^[A-Za-z0-9_-]{1,64}$') then
    raise exception 'Identificadores inválidos' using errcode = '22023';
  end if;
  update public.event_candidates set original_title = coalesce(original_title, v_title), source_product_id = coalesce(source_product_id, v_product)
    where id = p_candidate_id and review_status = 'pending';
  get diagnostics v_done = row_count;
  return v_done = 1;
end $$;
revoke all on function public.radarrisas_set_candidate_identifiers_v1(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.radarrisas_set_candidate_identifiers_v1(uuid, jsonb) to radarrisas_automation;

-- Administración de publicadas --------------------------------------------------------------
alter table public.events add column if not exists manual_fields text[] not null default '{}';
-- Función cancelada: sigue visible, sin botón de compra. Nunca se borra.
alter table public.events add column if not exists cancelled_at timestamptz;

create table if not exists public.radarrisas_event_admin_history (
  id bigint generated always as identity primary key,
  event_id uuid not null references public.events(id),
  actor uuid not null,
  before_data jsonb not null,
  after_data jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.radarrisas_event_admin_history enable row level security;
revoke all on table public.radarrisas_event_admin_history from public, anon, authenticated, service_role;

-- La automatización no pisa lo que un administrador fijó a mano.
create or replace function public.radarrisas_keep_manual_fields_v1()
returns trigger language plpgsql set search_path = '' as $$
begin
  if coalesce(auth.jwt()->>'role', '') = 'radarrisas_automation' then
    if 'price_from' = any (old.manual_fields) then new.price_from := old.price_from; end if;
    if 'availability' = any (old.manual_fields) then
      new.availability_status := old.availability_status; new.sold_out := old.sold_out;
      new.availability_source := old.availability_source; new.availability_evidence := old.availability_evidence;
      new.availability_verified_at := old.availability_verified_at;
    end if;
    new.manual_fields := old.manual_fields;
  end if;
  return new;
end $$;
revoke all on function public.radarrisas_keep_manual_fields_v1() from public, anon, authenticated, service_role;
drop trigger if exists radarrisas_events_manual_fields_v1 on public.events;
-- El nombre ordena este disparador antes del que sincroniza sold_out.
create trigger radarrisas_events_manual_fields_v1 before update on public.events
  for each row execute function public.radarrisas_keep_manual_fields_v1();

create or replace function public.radarrisas_admin_list_events_v1(p_search text default null, p_filter text default 'active', p_limit integer default 20, p_offset integer default 0)
returns table (total bigint, event jsonb) language plpgsql stable security definer set search_path = '' as $$
declare v_search text := nullif(btrim(p_search), '');
begin
  if auth.uid() is null or not exists (select 1 from public.admin_users a where a.user_id = auth.uid()) then
    raise exception 'Acceso administrativo no autorizado' using errcode = '42501';
  end if;
  return query
  select count(*) over (), to_jsonb(e) from public.events e
  where (v_search is null or strpos(public.radarrisas_match_text_v1(e.comedian || ' ' || e.show || ' ' || e.venue), public.radarrisas_match_text_v1(v_search)) > 0)
    and case p_filter
          when 'active' then e.verified and e.archived_at is null
          when 'sold_out' then e.sold_out and e.archived_at is null
          when 'hidden' then not e.verified
          when 'cancelled' then e.cancelled_at is not null and e.archived_at is null
          when 'archived' then e.archived_at is not null
          else true end
  order by e.event_date, e.event_time, e.id
  limit least(greatest(coalesce(p_limit, 20), 1), 100) offset greatest(coalesce(p_offset, 0), 0);
end $$;

-- Edición, retiro (verified=false) y restauración. Nunca borra. PT409 si otro cambió la ficha.
create or replace function public.radarrisas_admin_update_event_v1(p_event_id uuid, p_expected_updated_at timestamptz, p_changes jsonb)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare
  o public.events%rowtype; n public.events%rowtype; v_locks text[]; v_now timestamptz := clock_timestamp();
  v_allowed constant text[] := array['comedian','show','event_date','event_time','venue','venue_address','comuna','price_from','ticket_url','image_url','featured','availability_status','verified','release_automation','cancelled'];
begin
  if auth.uid() is null or not exists (select 1 from public.admin_users a where a.user_id = auth.uid()) then
    raise exception 'Acceso administrativo no autorizado' using errcode = '42501';
  end if;
  if jsonb_typeof(p_changes) is distinct from 'object' or exists (select 1 from jsonb_object_keys(p_changes) k where k <> all (v_allowed)) then
    raise exception 'Cambios no permitidos' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(19771024);
  select * into o from public.events where id = p_event_id for update;
  if not found then raise exception 'El evento no existe' using errcode = 'P0002'; end if;
  if o.updated_at is distinct from p_expected_updated_at then
    raise exception 'La ficha cambió mientras la editabas' using errcode = 'PT409';
  end if;
  n := jsonb_populate_record(o, p_changes - 'release_automation' - 'cancelled');
  if p_changes ? 'cancelled' then
    n.cancelled_at := case when (p_changes->>'cancelled')::boolean then coalesce(o.cancelled_at, v_now) end;
  end if;
  v_locks := o.manual_fields;
  if nullif(btrim(n.comedian), '') is null or nullif(btrim(n.show), '') is null or nullif(btrim(n.venue), '') is null
     or nullif(btrim(n.comuna), '') is null or n.event_date is null or n.event_time is null or n.verified is null or n.featured is null then
    raise exception 'Faltan datos obligatorios del evento';
  end if;
  if n.price_from < 0 then raise exception 'El precio no puede ser negativo'; end if;
  if (n.ticket_url is not null and n.ticket_url !~* '^https://[^[:space:]]+$') or (n.image_url is not null and n.image_url !~* '^https://[^[:space:]]+$') then
    raise exception 'Los enlaces deben ser HTTPS';
  end if;
  if (n.comedian, n.event_date, n.event_time, n.venue) is distinct from (o.comedian, o.event_date, o.event_time, o.venue) and exists (
    select 1 from public.events e where e.id <> o.id and e.event_date = n.event_date and e.event_time = n.event_time
      and public.radarrisas_match_text_v1(e.comedian) = public.radarrisas_match_text_v1(n.comedian)
      and public.radarrisas_match_text_v1(e.venue) = public.radarrisas_match_text_v1(n.venue)) then
    raise exception 'Esta función ya existe en la cartelera';
  end if;
  if p_changes ? 'price_from' and n.price_from is distinct from o.price_from then v_locks := array_append(v_locks, 'price_from'); end if;
  if p_changes ? 'availability_status' and n.availability_status is distinct from o.availability_status then
    v_locks := array_append(v_locks, 'availability');
    n.availability_source := case when n.availability_status = 'unknown' then null else 'manual_review' end;
    n.availability_evidence := case when n.availability_status = 'unknown' then '[]'::jsonb else '["manual:admin_panel"]'::jsonb end;
    n.availability_verified_at := case when n.availability_status = 'unknown' then null else v_now end;
  end if;
  if coalesce((p_changes->>'release_automation')::boolean, false) then v_locks := '{}'; end if;
  v_locks := coalesce((select array_agg(distinct f order by f) from unnest(v_locks) f), '{}');
  update public.events set comedian = btrim(n.comedian), show = btrim(n.show), event_date = n.event_date, event_time = n.event_time,
    venue = btrim(n.venue), venue_address = n.venue_address, comuna = btrim(n.comuna), price_from = n.price_from, ticket_url = n.ticket_url,
    image_url = n.image_url, featured = n.featured, verified = n.verified, availability_status = n.availability_status,
    availability_source = n.availability_source, availability_evidence = n.availability_evidence,
    availability_verified_at = n.availability_verified_at, manual_fields = v_locks, cancelled_at = n.cancelled_at, updated_at = v_now
  where id = o.id returning * into n;
  insert into public.radarrisas_event_admin_history (event_id, actor, before_data, after_data)
    values (o.id, auth.uid(), to_jsonb(o), to_jsonb(n));
  return n.updated_at;
end $$;

-- Aprobación masiva: la misma validación que la individual, ficha por ficha. ------------------
create or replace function public.radarrisas_admin_publish_candidates_v1(p_ids uuid[], p_reviewed_ids uuid[] default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_event uuid; v_result jsonb := '[]'::jsonb;
begin
  if auth.uid() is null or not exists (select 1 from public.admin_users a where a.user_id = auth.uid()) then
    raise exception 'Acceso administrativo no autorizado' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_ids), 0) not between 1 and 25 then
    raise exception 'Selecciona entre 1 y 25 candidatos' using errcode = '22023';
  end if;
  foreach v_id in array (select array_agg(distinct i order by i) from unnest(p_ids) i) loop
    begin
      v_event := public.publish_event_candidate_reviewed_v1(v_id, v_id = any (coalesce(p_reviewed_ids, '{}')));
      v_result := v_result || jsonb_build_object('id', v_id, 'ok', true, 'event_id', v_event);
    exception
      when raise_exception then v_result := v_result || jsonb_build_object('id', v_id, 'ok', false, 'message', sqlerrm);
      when unique_violation or check_violation then v_result := v_result || jsonb_build_object('id', v_id, 'ok', false, 'message', 'No se pudo publicar: datos en conflicto');
    end;
  end loop;
  return v_result;
end $$;

-- Publicación automática EN SOMBRA: evalúa y registra; no publica ni cambia candidatos. --------
create table if not exists public.radarrisas_shadow_decisions (
  candidate_id uuid not null references public.event_candidates(id),
  evaluated_on date not null,
  reasons text[] not null,
  would_publish boolean not null,
  would_publish_if_year_accepted boolean not null,
  created_at timestamptz not null default now(),
  primary key (candidate_id, evaluated_on)
);
alter table public.radarrisas_shadow_decisions enable row level security;
revoke all on table public.radarrisas_shadow_decisions from public, anon, authenticated, service_role;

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
  cross join lateral (select array_remove(array[
    case when nullif(btrim(c.comedian), '') is null or nullif(btrim(c.venue), '') is null or nullif(btrim(c.comuna), '') is null
           or c.event_date is null or c.event_time is null then 'missing_fields' end,
    -- Sin título comercial basta «Comediante en recinto»: solo frena si tampoco hay comediante identificado.
    case when coalesce(btrim(c.show), '') in ('', 'Stand-up comedy')
           and (public.radarrisas_match_text_v1(c.comedian) = ''
             or public.radarrisas_match_text_v1(c.comedian) ~ '^(stand ?up|open ?mic|noche|show|comedia|comedy|humor|varios|elenco|artistas)( |$)')
         then 'show_not_identified' end,
    case when c.event_date is not null and c.event_date <= v_today then 'not_upcoming' end,
    case when coalesce(c.ticket_url, '') !~* '^https://(www\.)?(comedypass\.online|puntoticket\.com|ticketplus\.cl|passline\.com|ticketmaster\.cl|ticketealo\.cl|clubsanmiguel\.cl|palermoteatrobar\.cl)/' then 'unofficial_link' end,
    case when c.source_checked_at is null or c.source_checked_at < now() - interval '24 hours' then 'stale_source' end,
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
  on conflict (candidate_id, evaluated_on) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

create or replace function public.radarrisas_admin_shadow_report_v1()
returns table (evaluated_on date, comedian text, event_date date, review_status text, reasons text[], would_publish boolean, would_publish_if_year_accepted boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not exists (select 1 from public.admin_users a where a.user_id = auth.uid()) then
    raise exception 'Acceso administrativo no autorizado' using errcode = '42501';
  end if;
  return query select d.evaluated_on, c.comedian, c.event_date, c.review_status, d.reasons, d.would_publish, d.would_publish_if_year_accepted
    from public.radarrisas_shadow_decisions d join public.event_candidates c on c.id = d.candidate_id
    order by d.evaluated_on desc, c.event_date, c.comedian limit 500;
end $$;

revoke all on function public.radarrisas_admin_list_events_v1(text, text, integer, integer),
  public.radarrisas_admin_update_event_v1(uuid, timestamptz, jsonb),
  public.radarrisas_admin_publish_candidates_v1(uuid[], uuid[]),
  public.radarrisas_shadow_evaluate_v1(), public.radarrisas_admin_shadow_report_v1()
  from public, anon, authenticated, service_role;
grant execute on function public.radarrisas_admin_list_events_v1(text, text, integer, integer),
  public.radarrisas_admin_update_event_v1(uuid, timestamptz, jsonb),
  public.radarrisas_admin_publish_candidates_v1(uuid[], uuid[]),
  public.radarrisas_shadow_evaluate_v1(), public.radarrisas_admin_shadow_report_v1() to authenticated;
grant execute on function public.radarrisas_shadow_evaluate_v1() to radarrisas_automation;

-- Duplicados: la publicación lee las columnas y avisa de la misma función con otro título o enlace.
CREATE OR REPLACE FUNCTION public.publish_event_candidate_reviewed_v1(p_candidate_id uuid, p_duplicate_reviewed boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  c public.event_candidates%rowtype;
  v_artist text;
  v_title text;
  v_url text;
  v_inferred boolean;
  v_possible boolean;
begin
  if auth.uid() is null or not exists (select 1 from public.admin_users a where a.user_id = auth.uid()) then
    raise exception 'Acceso administrativo no autorizado' using errcode = '42501';
  end if;
  -- Todas las aprobaciones usan el mismo cerrojo transaccional, antes de leer.
  perform pg_catalog.pg_advisory_xact_lock(19771024);
  select * into c from public.event_candidates where id = p_candidate_id for update;
  if not found or c.review_status <> 'pending' then raise exception 'El candidato no está pendiente'; end if;
  v_artist := public.radarrisas_match_text_v1(c.comedian);
  v_title := public.radarrisas_match_text_v1(c.show);
  v_url := lower(rtrim(split_part(btrim(coalesce(c.ticket_url, '')), '?', 1), '/'));
  v_inferred := coalesce(c.year_inferred, false) or coalesce(c.editorial_notes, '') ~* '(año inferido|fecha inferida|date.?status.?inferred)';

  -- Identidad fuerte, con fecha explícita: URL de función o identidad editorial completa.
  if not v_inferred and exists (
    select 1 from public.events e where e.event_date = c.event_date and e.event_time = c.event_time
    and not exists (select 1 from public.event_candidates origin where origin.published_event_id = e.id
      and coalesce(origin.editorial_notes, '') ~* '(año inferido|fecha inferida|date.?status.?inferred)') and (
      (v_url <> '' and v_artist <> '' and public.radarrisas_match_text_v1(c.venue) <> ''
        and lower(rtrim(split_part(btrim(coalesce(e.ticket_url, '')), '?', 1), '/')) = v_url
        and public.radarrisas_match_text_v1(e.comedian) = v_artist
        and public.radarrisas_match_text_v1(e.venue) = public.radarrisas_match_text_v1(c.venue))
      or (v_artist <> '' and v_title <> '' and public.radarrisas_match_text_v1(c.venue) <> ''
        and public.radarrisas_match_text_v1(e.comedian) = v_artist
        and public.radarrisas_match_text_v1(e.show) = v_title
        and public.radarrisas_match_text_v1(e.venue) = public.radarrisas_match_text_v1(c.venue))
    )
  ) then raise exception 'Esta función ya existe en la cartelera'; end if;

  v_possible := coalesce(c.editorial_notes, '') ~* '(posible (duplicado|coincidencia)|possible_match)';
  if not v_possible and v_artist <> '' and c.event_date is not null and c.event_time is not null then
    select exists (
      select 1 from public.events e where e.event_time = c.event_time
        and extract(month from e.event_date) = extract(month from c.event_date)
        and extract(day from e.event_date) = extract(day from c.event_date)
        and public.radarrisas_match_text_v1(e.comedian) = v_artist
      union all
      select 1 from public.event_candidates other where other.id <> c.id and other.review_status in ('pending','approved')
        and other.event_time = c.event_time
        and extract(month from other.event_date) = extract(month from c.event_date)
        and extract(day from other.event_date) = extract(day from c.event_date)
        and (public.radarrisas_match_text_v1(other.comedian) = v_artist
          or public.radarrisas_match_text_v1(other.original_title) like v_artist || ' %'
          or public.radarrisas_match_text_v1(other.editorial_notes) like 'titulo original ' || v_artist || ' %')
    ) into v_possible;
  end if;
  -- Mismo comediante, recinto, fecha y hora (vigente, retirada o archivada), aunque cambien el título o el enlace.
  if not v_possible and v_artist <> '' and public.radarrisas_match_text_v1(c.venue) <> '' then
    select exists (select 1 from public.events e where e.event_date = c.event_date and e.event_time = c.event_time
      and public.radarrisas_match_text_v1(e.comedian) = v_artist
      and public.radarrisas_match_text_v1(e.venue) = public.radarrisas_match_text_v1(c.venue)) into v_possible;
  end if;
  if 'schedule_conflict' = any (coalesce(c.review_flags, '{}')) and not coalesce(p_duplicate_reviewed, false) then
    raise exception 'Fecha u hora contradictoria en la fuente: confirma explícitamente la revisión editorial';
  end if;
  if v_possible and not coalesce(p_duplicate_reviewed, false) then
    raise exception 'Posible duplicado: confirma explícitamente la revisión editorial';
  end if;
  return public.radarrisas_publish_candidate_internal_v1(p_candidate_id);
end $function$;

-- Restaura lo que guardó una reversión anterior y retira las copias. Sin reversión no hace nada.
do $restore$
begin
  if to_regclass('public.radarrisas_v101_backup_events') is null then return; end if;
  update public.event_candidates c set original_title = coalesce(b.original_title, c.original_title),
    source_product_id = coalesce(c.source_product_id, b.source_product_id)
    from public.radarrisas_v101_backup_candidates b where b.id = c.id;
  update public.events e set manual_fields = b.manual_fields, cancelled_at = b.cancelled_at,
    verified = case when b.cancelled_at is not null then b.verified else e.verified end
    from public.radarrisas_v101_backup_events b where b.id = e.id;
  insert into public.radarrisas_event_admin_history (event_id, actor, before_data, after_data, created_at)
    select event_id, actor, before_data, after_data, created_at from public.radarrisas_v101_backup_history order by id;
  insert into public.radarrisas_shadow_decisions
    select * from public.radarrisas_v101_backup_shadow on conflict do nothing;
  drop table public.radarrisas_v101_backup_candidates, public.radarrisas_v101_backup_events,
    public.radarrisas_v101_backup_history, public.radarrisas_v101_backup_shadow;
end $restore$;

commit;
