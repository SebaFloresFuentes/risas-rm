-- Isolated PostgreSQL fixture only; the draft is not the effective motor.
do $$
declare c jsonb; r jsonb; mode text; entry record;
begin
 c:='{"event_time":"20:00","history":"clear","identity":"source_record","source_competent":true,"comedy_confirmed":true,"title_confirmed":true,"editorial_identity":true,"performance_identity":true,"venue_confirmed":true,"geography_confirmed":true,"official_link":true,"no_conflicts":true,"date_status":"inferred","upcoming_evidence":true}'::jsonb;
 for entry in select * from (values ('2026-12-11',11,12),('2027-01-05',5,1),('2027-02-14',14,2),('2027-03-20',20,3)) v(d,day,month) loop
  foreach mode in array array['HYBRID','EXTENDED'] loop
   r:=private.radarrisas_informational_v1(c||jsonb_build_object('event_date',entry.d,'original_date',jsonb_build_object('day',entry.day,'month',entry.month)),mode,'2026-12-01 15:00:00+00');
   if r->>'classification'<>'eligible' then raise exception 'Fecha inferida no elegible: %',r; end if;
  end loop;
 end loop;
 r:=private.radarrisas_informational_v1(c||'{"event_date":"2026-12-01","event_time":"11:00","original_date":{"day":1,"month":12}}'::jsonb,'HYBRID','2026-12-01 15:00:00+00');
 if r->>'classification'<>'blocked' then raise exception 'Función iniciada no bloqueada'; end if;
 r:=private.radarrisas_informational_v1(c||'{"event_date":"2027-01-05","original_date":{"day":5,"month":1},"upcoming_evidence":false}'::jsonb,'HYBRID','2026-12-01 15:00:00+00');
 if r->>'classification'<>'review' then raise exception 'Anuncio próximo no acreditado'; end if;
 r:=private.radarrisas_informational_v1(c||'{"event_date":"2027-01-05","original_date":{"day":5,"month":1},"history":"historical_confirmed"}'::jsonb,'EXTENDED','2026-12-01 15:00:00+00');
 if r->>'classification'<>'blocked' then raise exception 'Histórico no bloqueado'; end if;
 r:=private.radarrisas_informational_v1(c||'{"event_date":"2027-01-05","original_date":{"day":5,"month":1}}'::jsonb,'MANUAL','2026-12-01 15:00:00+00');
 if r->>'classification'<>'review' or not (r->'reasons' ? 'modo_manual') then raise exception 'MANUAL no exige revisión'; end if;
 r:=private.radarrisas_informational_v1(c||'{"event_date":"2027-02-29","date_status":"confirmed"}'::jsonb,'HYBRID','2026-12-01 15:00:00+00');
 if r->>'classification'<>'review' or not (r->'reasons' ? 'fecha_hora_validas') then raise exception 'Fecha inválida aceptada'; end if;
 r:=private.radarrisas_informational_v1(c||'{"event_date":"2028-02-29","original_date":{"day":29,"month":2}}'::jsonb,'HYBRID','2027-12-01 15:00:00+00');
 if r->>'classification'<>'eligible' then raise exception 'Próximo año bisiesto inválido: %',r; end if;
 r:=private.radarrisas_informational_v1(c||'{"event_date":"2027-01-05","original_date":{"day":5,"month":1},"identity":"ambiguous"}'::jsonb,'HYBRID','2026-12-01 15:00:00+00');
 if r->>'classification'<>'review' then raise exception 'Identidad ambigua aceptada'; end if;
 r:=private.radarrisas_informational_v1(c||'{"event_date":"2027-01-05","original_date":{"day":5,"month":1},"no_conflicts":false}'::jsonb,'HYBRID','2026-12-01 15:00:00+00');
 if r->>'classification'<>'review' then raise exception 'Contradicción aceptada'; end if;
 r:=private.radarrisas_informational_v1(c||'{"event_date":"2027-01-05","original_date":{"day":5,"month":1},"venue_confirmed":null}'::jsonb,'HYBRID','2026-12-01 15:00:00+00');
 if r->>'classification'<>'review' then raise exception 'Recinto desconocido aceptado'; end if;
end $$;
