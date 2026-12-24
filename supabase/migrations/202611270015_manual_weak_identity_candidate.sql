-- Solo un administrador puede convertir una observación débil en candidata.
begin;
alter table public.candidate_identity_review add column candidate_id uuid references public.event_candidates(id);
create function public.radarrisas_create_candidate_from_identity_review_v1(p_review_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_review public.candidate_identity_review%rowtype; v_id uuid;
begin
  if auth.uid() is null or not exists(select 1 from public.admin_users a where a.user_id=auth.uid()) then
    raise exception 'Acceso administrativo no autorizado' using errcode='42501';
  end if;
  select * into v_review from public.candidate_identity_review where id=p_review_id for update;
  if not found then raise exception 'La observación no existe'; end if;
  if v_review.candidate_id is not null then return v_review.candidate_id; end if;
  if v_review.review_status <> 'pending' then raise exception 'La observación ya fue revisada'; end if;
  -- El UUID es una identidad administrativa interna, no un ID de ticketera.
  insert into public.event_candidates (event_date,event_time,venue,ticket_provider,ticket_url,source_url,review_status,editorial_notes,discovery_key,source_namespace,source_record_id,source_event_date,source_event_time)
  values (v_review.event_date,v_review.event_time,v_review.venue,v_review.source_namespace,v_review.ticket_url,v_review.source_url,'pending',
    left('Título original: ' || v_review.original_title || '; Posible coincidencia: identidad de origen sin verificar; creada mediante revisión administrativa',2000),
    'manual-review:' || v_review.id::text,'revision manual',v_review.id::text,v_review.event_date,v_review.event_time)
  returning id into v_id;
  update public.candidate_identity_review set review_status='reviewed',reviewed_at=now(),reviewed_by=auth.uid(),candidate_id=v_id where id=v_review.id;
  return v_id;
end $$;
revoke all on function public.radarrisas_create_candidate_from_identity_review_v1(uuid) from public, anon, authenticated, service_role, radarrisas_automation;
grant execute on function public.radarrisas_create_candidate_from_identity_review_v1(uuid) to authenticated;
commit;
