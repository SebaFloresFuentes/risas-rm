begin;
insert into public.event_candidates (comedian, show, event_date, event_time, venue, comuna, ticket_url, source_url, review_status)
values ('Ejemplo', 'Prueba', '2025-01-01', '20:00', 'Sala', 'Santiago', 'https://example.com/evento', 'https://example.com/evento', 'rejected');
insert into public.event_candidates (event_date, event_time, venue, ticket_url, source_url, review_status, editorial_notes)
values ('2026-12-11', '22:30', null, 'https://example.com/mey-uno', 'https://example.com/mey-uno', 'pending', 'Título original: MEY ZAMORA 11 DICIEMBRE; Año inferido');
set local role radarrisas_automation;
select set_config('request.jwt.claims', '{"role":"radarrisas_automation"}', true);
do $$ begin
  if public.radarrisas_classify_candidate_history_v1('{"source_url":"https://example.com/evento","event_date":"2027-01-01","event_time":"20:00"}'::jsonb)->>'status' <> 'rejected_or_review' then
    raise exception 'Una URL rechazada no se protegió ante cambio de año';
  end if;
  if public.radarrisas_classify_candidate_history_v1('{"source_url":"https://example.com/nueva","event_date":"2027-01-01","event_time":"20:00"}'::jsonb)->>'status' <> 'no_url_match' then
    raise exception 'Clasificación inesperada';
  end if;
  if public.radarrisas_classify_candidate_history_v2('{"source_url":"https://example.com/otra","comedian":"Ejemplo","venue":"Sala","event_date":"2027-01-01","event_time":"20:00"}'::jsonb)->>'status' <> 'possible_match' then
    raise exception 'No se detectó una coincidencia alternativa en otro año';
  end if;
  if public.radarrisas_classify_candidate_history_v2('{"source_url":"https://example.com/nueva","comedian":"Otra","venue":"Otra","event_date":"2027-01-01","event_time":"20:00"}'::jsonb)->>'status' <> 'review_required' then
    raise exception 'Sin coincidencia no debe declararse como nuevo';
  end if;
  if public.radarrisas_classify_candidate_history_v2('{"source_url":"https://example.com/mey-dos","original_title":"MEY ZAMORA EN EL CLUB","venue":"Club San Miguel","event_date":"2027-12-11","event_time":"22:30"}'::jsonb)->>'status' <> 'possible_match' then
    raise exception 'No se detectó posible coincidencia con recinto ausente y distinto año';
  end if;
  if public.radarrisas_classify_candidate_history_v2('{"source_url":"https://example.com/mey-tres","comedian":"Mey Zamora","venue":"Club San Miguel","event_date":"2026-12-11","event_time":"20:00"}'::jsonb)->>'status' <> 'review_required' then
    raise exception 'Dos horarios distintos no deben clasificarse como coincidencia alternativa';
  end if;
end $$;
rollback;
