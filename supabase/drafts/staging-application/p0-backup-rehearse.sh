#!/bin/bash
# Ensayo de restauración LOCAL del respaldo (contenedor Supabase sin red; no toca staging ni usa credenciales).
#   bash p0-backup-rehearse.sh <directorio-del-respaldo> [--ensayar-cadena]
# Con --ensayar-cadena ensaya además, sobre la copia restaurada, las fases P0 (pg_cron → 190001 pausado → primer ciclo → activar → cerrojo → registros).
set -euo pipefail
D="${1:?directorio del respaldo}"; CHAIN="${2:-}"
HERE="$(cd "$(dirname "$0")" && pwd)"; source "$HERE/p0-lib.sh"
WT="$(cd "$HERE/../../.." && pwd)"
IMAGE="${P0_IMAGE:-public.ecr.aws/supabase/postgres:17.12.0.000}"
C="radarrisas-p0-rehearse-$$"; trap 'docker rm -f "$C" >/dev/null 2>&1 || true' EXIT
q() { docker exec -i "$C" psql -v ON_ERROR_STOP=1 -qAt -U "${2:-postgres}" -d postgres "${@:3}" <<<"$1"; }
f() { docker exec -i "$C" psql -v ON_ERROR_STOP=1 -qAt -U "${2:-postgres}" -d postgres < "$1"; }
bash "$HERE/p0-backup-verify.sh" "$D" >/dev/null || { echo "El respaldo no pasa la verificación de integridad: ejecute p0-backup-verify.sh"; exit 1; }
docker run -d --name "$C" --network none -e POSTGRES_PASSWORD=ensayo "$IMAGE" >/dev/null
for i in $(seq 1 60); do docker exec "$C" pg_isready -U postgres >/dev/null 2>&1 && break; sleep 2; done; sleep 6
# Roles y esquemas que existen en el servidor real y no viajan en el volcado
q "do \$\$ declare r text; begin foreach r in array array['anon','authenticated','service_role','radarrisas_automation','radarrisas_verifier'] loop if not exists (select 1 from pg_roles where rolname=r) then execute format('create role %I nologin', r); end if; end loop; end \$\$; grant radarrisas_automation to postgres with admin option; grant usage on schema auth to postgres; drop schema if exists public cascade; drop schema if exists private cascade; drop schema if exists supabase_migrations cascade; create or replace function auth.jwt() returns jsonb language sql stable as \$f\$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb \$f\$; create or replace function auth.uid() returns uuid language sql stable as \$f\$ select nullif(auth.jwt()->>'sub','')::uuid \$f\$;" supabase_admin >/dev/null
docker cp "$D/auth-user-ids.csv" "$C:/tmp/ids.csv"; docker cp "$D/staging.dump" "$C:/tmp/staging.dump"
q "create temp table _ids(id uuid); \\copy _ids from '/tmp/ids.csv' csv
insert into auth.users (id, aud, role) select id, 'authenticated', 'authenticated' from _ids on conflict (id) do nothing;" supabase_admin >/dev/null
# Se restaura como postgres (--role) igual que en el servidor; el servidor local no permite ALTER DEFAULT PRIVILEGES de supabase_admin
# (único error tolerado, propio del contenedor); cualquier otro error invalida el ensayo.
docker exec "$C" pg_restore -U postgres -d postgres --no-owner --role=postgres /tmp/staging.dump > /dev/null 2> "$D/.restore-errors.txt" || true
OTROS=$(grep -E '^pg_restore: error:' "$D/.restore-errors.txt" | grep -vc 'permission denied to change default privileges' || true)
[ "${OTROS:-0}" = 0 ] || { echo "FALLÓ pg_restore con errores no tolerados:"; grep -E '^pg_restore: error:' "$D/.restore-errors.txt" | grep -v 'permission denied to change default privileges' | head -5; rm -f "$D/.restore-errors.txt"; exit 1; }
rm -f "$D/.restore-errors.txt"; echo "OK restauración sin errores (salvo ALTER DEFAULT PRIVILEGES del contenedor)"
f "$HERE/p0-preflight.sql" > /tmp/p0-restored-$$.txt
if [ "$(p0_comparable "$D/preflight-before.txt")" = "$(p0_comparable /tmp/p0-restored-$$.txt)" ]; then echo "OK la copia restaurada tiene exactamente las huellas de staging (editorial, candidatas, vínculos, sincronizaciones, decisiones, configuración, historial, migraciones, D5-sync)"; else echo "FALLO: huellas distintas entre staging y la copia restaurada:"; diff <(p0_comparable "$D/preflight-before.txt") <(p0_comparable /tmp/p0-restored-$$.txt) | head -10; rm -f /tmp/p0-restored-$$.txt; exit 1; fi
rm -f /tmp/p0-restored-$$.txt
if [ "$CHAIN" = "--ensayar-cadena" ]; then
  S="$HERE"; M="$WT/supabase/migrations"
  q "create extension if not exists pg_cron with schema pg_catalog; grant usage on schema cron to postgres; grant all privileges on all tables in schema cron to postgres;" supabase_admin >/dev/null
  build_a2a "$M/202612190001_archive_finished_cron.sql" "$S" > /tmp/p0-a2a-$$.sql
  f /tmp/p0-a2a-$$.sql > /tmp/p0-a2a-$$.out; rm -f /tmp/p0-a2a-$$.sql
  [ "$(job_state "$(cat /tmp/p0-a2a-$$.out)")" = paused ] && echo "OK A2a: migración aplicada y registrada con el job pausado (misma transacción)" || { echo "FALLO A2a"; exit 1; }; rm -f /tmp/p0-a2a-$$.out
  PRE=$(f "$S/p0-preflight.sql"); [ "$(archive_state "$PRE")" = S2 ] && echo "OK estado S2" || { echo "FALLO: estado distinto de S2"; exit 1; }
  N=$(printf '%s\n' "$PRE" | grep '^archive_eligible_now|' | cut -d'|' -f2); MD=$(printf '%s\n' "$PRE" | grep '^archive_eligible_md5|' | cut -d'|' -f2)
  docker exec -i "$C" psql -v ON_ERROR_STOP=1 -qAt -U postgres -d postgres -v "expected_n=$N" -v "expected_md5=$MD" < "$S/p0-a2b-run.sql" >/dev/null && echo "OK A2b: primer ciclo manual archivó exactamente $N (marca registrada)" || { echo "FALLO A2b"; exit 1; }
  POST=$(f "$S/p0-preflight.sql"); [ "$(archive_state "$POST")" = S3 ] && echo "OK estado S3" || { echo "FALLO: estado distinto de S3"; exit 1; }
  docker exec -i "$C" psql -v ON_ERROR_STOP=1 -qAt -U postgres -d postgres -v "expected_n=$(printf '%s\n' "$POST" | grep '^archive_eligible_now|' | cut -d'|' -f2)" -v "expected_md5=$(printf '%s\n' "$POST" | grep '^archive_eligible_md5|' | cut -d'|' -f2)" < "$S/p0-a3-activate.sql" > /tmp/p0-a3-$$.out && [ "$(job_state "$(cat /tmp/p0-a3-$$.out)")" = active ] && echo "OK A3: job activado" || { echo "FALLO A3"; exit 1; }; rm -f /tmp/p0-a3-$$.out
  f "$M/202612200001_engine_lock_v1.sql" >/dev/null && echo "OK cerrojo aplicado"
  f "$S/p0-catalogue-check.sql" | grep -qx 'catalogue_ok|true' && echo "OK catálogo real válido" || { echo "FALLO catálogo"; exit 1; }
  docker exec -i "$C" psql -v ON_ERROR_STOP=1 -qAt -U postgres -d postgres < "$WT/supabase/drafts/d5-identity-sync/reconcile/register-history.sql" >/dev/null && echo "OK registro de 202612200002 tras 36 huellas" || { echo "FALLO registro 200002"; exit 1; }
  q "select 'versiones|' || string_agg(version, ',' order by version) from (select version from supabase_migrations.schema_migrations order by version desc limit 4) q" | cut -c1-200
fi
echo "ENSAYO DE RESTAURACIÓN OK"
