-- SOLO LECTURA. Genera (una sentencia por línea, sobre stdout) el SQL que reaplica sobre una base restaurada lo que se escribió DESPUÉS del respaldo:
--   · observaciones comerciales nuevas (insert … on conflict do nothing: nunca sobrescribe historial; las existentes con contenido distinto se informan, no se pisan),
--   · columnas comerciales de events (idempotente, por id),
--   · lista de eventos y candidatas presentes aquí y ausentes allá (cambios editoriales posteriores al respaldo: revisión manual, no se recrean solos).
-- Orden de recuperación (lo ejecuta el propietario): 1) congelar escritores (RADARRISAS_WRITE_ENABLED=false) 2) exportar ESTE delta desde la producción dañada
-- 3) restaurar el respaldo 4) aplicar el delta 5) comparar las huellas «delta|esperada» con el preflight 6) tratar las líneas «review|».
set default_transaction_read_only = on;
begin read only;
select '-- delta generado ' || now()::text;
select 'begin;';
select 'set local lock_timeout = ''5s'';';
select 'insert into public.event_commercial_observations overriding system value select * from jsonb_populate_recordset(null::public.event_commercial_observations, ' || quote_literal(coalesce(jsonb_agg(to_jsonb(o) order by o.id), '[]'::jsonb)::text) || '::jsonb) on conflict do nothing;'
  from public.event_commercial_observations o;
select 'select ''review|observacion_existente_con_contenido_distinto|'' || j.id from jsonb_populate_recordset(null::public.event_commercial_observations, ' || quote_literal(coalesce(jsonb_agg(to_jsonb(o) order by o.id), '[]'::jsonb)::text) || '::jsonb) j join public.event_commercial_observations o on o.id = j.id where to_jsonb(o) is distinct from to_jsonb(j);'
  from public.event_commercial_observations o;
select 'select setval(pg_get_serial_sequence(''public.event_commercial_observations'', ''id''), greatest((select coalesce(max(id), 1) from public.event_commercial_observations), 1));';
select 'update public.events e set price_from = j.price_from, sold_out = j.sold_out, source_checked_at = j.source_checked_at, availability_status = j.availability_status, availability_source = j.availability_source, availability_evidence = j.availability_evidence, availability_last_attempt_at = j.availability_last_attempt_at, availability_verified_at = j.availability_verified_at from jsonb_populate_recordset(null::public.events, '
  || quote_literal(coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'price_from', e.price_from, 'sold_out', e.sold_out, 'source_checked_at', e.source_checked_at, 'availability_status', e.availability_status, 'availability_source', e.availability_source, 'availability_evidence', e.availability_evidence, 'availability_last_attempt_at', e.availability_last_attempt_at, 'availability_verified_at', e.availability_verified_at) order by e.id), '[]'::jsonb)::text) || '::jsonb) j where e.id = j.id;'
  from public.events e;
select 'select ''review|evento_ausente_tras_restaurar|'' || t.id from jsonb_array_elements_text(' || quote_literal(coalesce(jsonb_agg(e.id order by e.id), '[]'::jsonb)::text) || '::jsonb) as t(id) where not exists (select 1 from public.events x where x.id::text = t.id);'
  from public.events e;
select 'select ''review|candidata_ausente_tras_restaurar|'' || t.id from jsonb_array_elements_text(' || quote_literal(coalesce(jsonb_agg(c.id order by c.id), '[]'::jsonb)::text) || '::jsonb) as t(id) where not exists (select 1 from public.event_candidates x where x.id::text = t.id);'
  from public.event_candidates c;
select 'commit;';
select 'select ''delta|aplicado|ok'';';
rollback;
