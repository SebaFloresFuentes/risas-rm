-- La bandeja admite IDs conocidos con función original incompleta.
begin;
alter table public.candidate_identity_review add column source_record_id text;
create or replace function public.radarrisas_queue_weak_identity_v1(p_candidate jsonb, p_incomplete boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_source_id text := nullif(btrim(p_candidate->>'source_id'),'');
  v_url text := nullif(btrim(p_candidate->>'source_url'),'');
  v_ticket text := nullif(btrim(p_candidate->>'ticket_url'),'');
  v_title text := coalesce(nullif(btrim(p_candidate->>'original_title'),''), nullif(btrim(p_candidate->>'show'),''), nullif(btrim(p_candidate->>'comedian'),''));
  v_namespace text := public.radarrisas_match_text_v1(p_candidate->>'ticket_provider');
  v_date date := nullif(p_candidate->>'event_date','')::date;
  v_time time := nullif(p_candidate->>'event_time','')::time;
  v_key text;
  v_id uuid;
  v_existing public.event_candidates%rowtype;
begin
  if coalesce(auth.jwt()->>'role','') <> 'radarrisas_automation' then raise exception 'Acceso de automatización no autorizado' using errcode='42501'; end if;
  if jsonb_typeof(p_candidate) is distinct from 'object'
    or v_namespace='' or v_url is null or v_url !~* '^https://[^[:space:]]+$' or length(v_url)>2048 or v_title is null or length(v_title)>500
    or (v_ticket is not null and v_ticket !~* '^https://[^[:space:]]+$')
    or (p_incomplete and coalesce(p_candidate->>'region_status','') <> 'rm') then raise exception 'Observación inválida' using errcode='22023'; end if;
  if v_source_id is not null and (coalesce((p_candidate->>'source_id_verified')::boolean,false) is not true
    or p_candidate->>'source_namespace' is distinct from v_namespace
    or not exists (select 1 from public.event_candidates c where c.source_namespace=v_namespace and c.source_record_id=v_source_id
      and (c.source_event_date is null or c.source_event_time is null))) then
    raise exception 'Identidad de origen incompleta no verificable' using errcode='22023';
  end if;
  -- Misma observación heredada: no volver a crear ni editar la ficha conocida.
  select * into v_existing from public.event_candidates where discovery_key = nullif(p_candidate->>'idempotency_key','') limit 1;
  if found and public.radarrisas_match_text_v1(v_existing.ticket_provider)=v_namespace
    and public.radarrisas_match_text_v1(split_part(regexp_replace(coalesce(v_existing.editorial_notes,''),'^Título original:[[:space:]]*','','i'),';',1))=public.radarrisas_match_text_v1(v_title)
  then return jsonb_build_object('status','existing_observation'); end if;
  -- El hash representa una observación para revisión, no identifica una función.
  v_key := 'weak-review:v1:' || pg_catalog.md5(jsonb_build_array(v_namespace,v_source_id,lower(rtrim(split_part(v_url,'?',1),'/')),v_date,v_time,public.radarrisas_match_text_v1(v_title),public.radarrisas_match_text_v1(p_candidate->>'venue'))::text);
  insert into public.candidate_identity_review(review_key,source_namespace,source_record_id,source_url,ticket_url,original_title,event_date,event_time,venue,reason)
  values (v_key,v_namespace,v_source_id,v_url,v_ticket,v_title,v_date,v_time,nullif(btrim(p_candidate->>'venue'),''),case when v_source_id is null then 'Identidad de origen no verificable; contrastar URL compartida e historial antes de crear o aprobar' else 'Registro de origen sin fecha u hora completa: contrastar si es la misma función antes de crear o aprobar' end)
  on conflict(review_key) do nothing returning id into v_id;
  if v_id is null then return jsonb_build_object('status','existing_review'); end if;
  return jsonb_build_object('status','queued_review');
end $$;
commit;
