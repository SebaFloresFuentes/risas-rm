-- SIMULACIÓN REVERTIDA DE ARCHIVADO EN STAGING (fase «run»). NO TIENE RUTA DE CONFIRMACIÓN:
--   · no contiene ninguna sentencia que confirme una transacción ni puntos de guardado; la única transacción se abre con BEGIN y nunca se cierra;
--   · el bloque DO termina SIEMPRE con RAISE EXCEPTION 'SIM|…' (el resultado viaja en el mensaje de error), lo que aborta la
--     transacción; al terminar psql con ON_ERROR_STOP la conexión se cierra y PostgreSQL deshace todo;
--   · aislamiento REPEATABLE READ: las huellas «antes/después» ven la misma instantánea; si otra sesión confirma un cambio sobre
--     las filas tocadas, el UPDATE falla (40001) y todo se aborta sin cambios; lock_timeout/statement_timeout acotan la espera.
-- Uso: psql -v ref=2027-05-26T02:31:00Z -v expected_n=1 -v expected_md5=<md5> -f p0-archive-sim-run.sql
-- (ref, expected_n y expected_md5 provienen de la fase «plan», revisados por el propietario). Salida esperada: ERROR con 'SIM|OK|…'.
\set VERBOSITY verbose
begin isolation level repeatable read;
set local lock_timeout = '3s';
set local statement_timeout = '20s';
set local idle_in_transaction_session_timeout = '30s';
select set_config('sim.ref', :'ref', true), set_config('sim.n', :'expected_n', true), set_config('sim.md5', :'expected_md5', true) as _ \gset
do $sim$
declare
  v_ref timestamptz := current_setting('sim.ref')::timestamptz;
  v_n integer := current_setting('sim.n')::integer;
  v_md5 text := current_setting('sim.md5');
  v_fn regprocedure := to_regprocedure('private.radarrisas_archive_finished_v1(timestamp with time zone)');
  v_antes text; v_despues text; v_ed_antes text; v_ed_despues text; v_otras_antes text; v_otras_despues text;
  v_elig_n integer; v_elig_md5 text; v_prev integer; v_a integer; v_b integer; v_c integer; v_marcados integer; v_marca_ok boolean;
  v_arch_antes text[]; v_desarch integer; v_futuros_tocados integer; v_primer_fin timestamptz;
  v_otras text :=
    $o$select md5(coalesce((select string_agg(to_jsonb(c)::text,'|' order by c.id) from public.event_candidates c),'') ||
                   coalesce((select string_agg(to_jsonb(l)::text,'|' order by l.id) from public.event_candidate_identity_links l),'') ||
                   coalesce((select string_agg(to_jsonb(s)::text,'|' order by s.id) from public.event_candidate_identity_syncs s),'') ||
                   coalesce((select string_agg(to_jsonb(d)::text,'|' order by d.id) from public.automatic_publishing_decisions d),'') ||
                   coalesce((select string_agg(to_jsonb(g)::text,'|') from public.automatic_publishing_config g),'') ||
                   coalesce((select string_agg(to_jsonb(h)::text,'|' order by h.revision) from public.automatic_publishing_config_history h),'') ||
                   coalesce((select string_agg(t::text,'|' order by t::text) from public.events_archive t),'') ||
                   coalesce((select string_agg(t::text,'|' order by t::text) from public.event_commercial_observations t),''))$o$;
begin
  -- 0. Compuertas (falla cerrada): destino, estado esperado e intervalo de seguridad frente al ciclo del cron.
  if current_user <> 'postgres' then raise exception 'SIM|ABORTO|rol inesperado %', current_user; end if;
  if v_fn is null then raise exception 'SIM|ABORTO|falta la función private.radarrisas_archive_finished_v1'; end if;
  if (select count(*) from cron.job where jobname = 'radarrisas-archive-expired-events' and active and schedule = '*/15 * * * *'
        and command = 'SELECT private.radarrisas_archive_finished_v1();') <> 1 then raise exception 'SIM|ABORTO|el job de archivado no es el esperado'; end if;
  if not exists (select 1 from public.automatic_publishing_config where mode = 'MANUAL' and enabled is false and authorized_sources = '{}'::jsonb)
     then raise exception 'SIM|ABORTO|el motor no está en MANUAL|false|{}'; end if;
  if (select released from private.radarrisas_engine_lock_v1) is distinct from false then raise exception 'SIM|ABORTO|el cerrojo no está íntegro'; end if;
  if v_ref <= now() + interval '1 hour' then raise exception 'SIM|ABORTO|la referencia debe ser futura (> ahora + 1 h): solo se simula el futuro'; end if;
  if (extract(minute from now())::int % 15) not between 2 and 12 then
    raise exception 'SIM|ABORTO|dentro de ±2 min de un ciclo del cron (minuto %): reintente más tarde', extract(minute from now())::int; end if;
  -- 1. Elegibilidad esperada a la referencia = la revisada por el propietario.
  select count(*), md5(coalesce(string_agg(id::text, ',' order by id), '')) into v_elig_n, v_elig_md5 from (
    select e.id from public.events e where e.archived_at is null and
      (case when e.event_time is null then ((e.event_date + 1)::timestamp at time zone 'America/Santiago')
            else ((e.event_date + e.event_time) at time zone 'America/Santiago') + interval '120 minutes' end) <= v_ref) q;
  if v_elig_n <> v_n or v_elig_md5 <> v_md5 then raise exception 'SIM|ABORTO|la elegibilidad cambió (esperados %, actuales %)', v_n, v_elig_n; end if;
  select min(case when e.event_time is null then ((e.event_date + 1)::timestamp at time zone 'America/Santiago')
                  else ((e.event_date + e.event_time) at time zone 'America/Santiago') + interval '120 minutes' end) into v_primer_fin
    from public.events e where e.archived_at is null;
  -- 2. Huellas antes (misma instantánea REPEATABLE READ).
  select md5(coalesce(string_agg(e.id::text || ':' || coalesce(e.archived_at::text,'-') || ':' || e.updated_at::text, '|' order by e.id), '')) into v_antes from public.events e;
  select md5(coalesce(string_agg((to_jsonb(e) - 'archived_at' - 'updated_at')::text, '|' order by e.id), '')) into v_ed_antes from public.events e;
  execute v_otras into v_otras_antes;
  select coalesce(array_agg(e.id::text || '@' || e.archived_at::text order by e.id), '{}') into v_arch_antes from public.events e where e.archived_at is not null;
  -- 3. ANTES del umbral (referencia − 1 s respecto del primer fin): no debe archivar nada.
  v_prev := private.radarrisas_archive_finished_v1(v_primer_fin - interval '1 second');
  -- 4. EN el umbral exacto: archiva exactamente los esperados.
  v_a := private.radarrisas_archive_finished_v1(v_primer_fin);
  -- 5. DESPUÉS (referencia revisada): archiva lo que falte hasta la elegibilidad esperada; 6. repetición: idempotente.
  v_b := private.radarrisas_archive_finished_v1(v_ref);
  v_c := private.radarrisas_archive_finished_v1(v_ref);
  -- 7. Campos afectados: solo archived_at/updated_at de los esperados; el resto, intacto; nada desarchivado ni futuro tocado.
  select count(*) into v_marcados from public.events e where e.archived_at is not null and e.updated_at = e.archived_at and e.archived_at in (v_primer_fin, v_ref);
  select count(*) into v_futuros_tocados from public.events e where e.archived_at is not null and e.archived_at in (v_primer_fin, v_ref)
     and (case when e.event_time is null then ((e.event_date + 1)::timestamp at time zone 'America/Santiago')
               else ((e.event_date + e.event_time) at time zone 'America/Santiago') + interval '120 minutes' end) > v_ref;
  select count(*) into v_desarch from unnest(v_arch_antes) a(x) where not exists (select 1 from public.events e where e.id::text || '@' || e.archived_at::text = a.x);
  select md5(coalesce(string_agg((to_jsonb(e) - 'archived_at' - 'updated_at')::text, '|' order by e.id), '')) into v_ed_despues from public.events e;
  execute v_otras into v_otras_despues;
  select md5(coalesce(string_agg(e.id::text || ':' || coalesce(e.archived_at::text,'-') || ':' || e.updated_at::text, '|' order by e.id), '')) into v_despues from public.events e;
  if v_prev <> 0 then raise exception 'SIM|FALLO|antes del umbral archivó % (esperado 0)', v_prev; end if;
  if v_a + v_b <> v_n then raise exception 'SIM|FALLO|archivó % + % (esperado total %)', v_a, v_b, v_n; end if;
  if v_a < 1 then raise exception 'SIM|FALLO|en el umbral exacto no archivó nada'; end if;
  if v_c <> 0 then raise exception 'SIM|FALLO|la repetición no fue idempotente (%)', v_c; end if;
  if v_marcados <> v_n then raise exception 'SIM|FALLO|marcados % (esperado %)', v_marcados, v_n; end if;
  if v_futuros_tocados <> 0 then raise exception 'SIM|FALLO|se tocaron eventos no finalizados a la referencia'; end if;
  if v_ed_antes <> v_ed_despues then raise exception 'SIM|FALLO|cambió el contenido editorial/comercial de events'; end if;
  if v_otras_antes <> v_otras_despues then raise exception 'SIM|FALLO|cambió otra tabla (candidatas, identidad, decisiones, configuración, archivo, observaciones)'; end if;
  if (select count(*) from public.events e where e.archived_at is null) <> (select count(*) from public.events) - (select count(*) from public.events e where e.archived_at is not null) then
    raise exception 'SIM|FALLO|recuento incoherente'; end if;
  if v_desarch <> 0 then raise exception 'SIM|FALLO|se modificaron o desarchivaron % eventos ya archivados', v_desarch; end if;
  if v_antes = v_despues then raise exception 'SIM|FALLO|la huella de estado de archivado no cambió dentro de la transacción (la simulación no archivó)'; end if;
  -- ÉXITO: se informa y SIEMPRE se aborta (la transacción no puede confirmarse).
  raise exception 'SIM|OK|esperados=%|antes_umbral=%|en_umbral=%|tras_ref=%|repeticion=%|marcados=%|editorial_intacto=%|otras_tablas_intactas=%|desarchivados=%|futuros_tocados=%|estado_dentro_distinto=%',
    v_n, v_prev, v_a, v_b, v_c, v_marcados, (v_ed_antes = v_ed_despues), (v_otras_antes = v_otras_despues), v_desarch, v_futuros_tocados, (v_antes <> v_despues);
end
$sim$;
-- Inalcanzable: el bloque anterior siempre lanza una excepción. Una prueba estática comprueba que el archivo no confirma nada.
