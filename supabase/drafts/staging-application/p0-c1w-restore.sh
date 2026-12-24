#!/bin/bash
# C.1 grupo W: deja en marcha un contenedor LOCAL SIN RED con la copia restaurada del respaldo de staging y la cadena P0 completa
# aplicada (A2a → A2b → A3 → cerrojo 202612200001 → registro de 202612200001 → registro de 202612200002).
#   bash p0-c1w-restore.sh <directorio-del-respaldo> <nombre-del-contenedor>
# No conecta con Supabase, no usa credenciales y no escribe fuera del contenedor. El contenedor lo detiene quien lo invoca.
# Reutiliza p0-backup-verify.sh, p0-lib.sh y las mismas fases que p0-backup-rehearse.sh --ensayar-cadena.
set -euo pipefail
D="${1:?directorio del respaldo}"; C="${2:?nombre del contenedor}"
HERE="$(cd "$(dirname "$0")" && pwd)"; source "$HERE/p0-lib.sh"
WT="$(cd "$HERE/../../.." && pwd)"; S="$HERE"; M="$WT/supabase/migrations"
IMAGE="${P0_IMAGE:-public.ecr.aws/supabase/postgres:17.12.0.000}"
fail() { echo "FALLO: $1" >&2; docker rm -f "$C" >/dev/null 2>&1 || true; exit 1; }
q() { docker exec -i "$C" psql -v ON_ERROR_STOP=1 -qAt -U "${2:-postgres}" -d postgres "${@:3}" <<<"$1"; }
f() { docker exec -i "$C" psql -v ON_ERROR_STOP=1 -qAt -U "${2:-postgres}" -d postgres < "$1"; }
bash "$HERE/p0-backup-verify.sh" "$D" >/dev/null || fail "el respaldo no pasa la verificación de integridad"
docker run -d --name "$C" --network none -e POSTGRES_PASSWORD=ensayo "$IMAGE" >/dev/null
for i in $(seq 1 60); do docker exec "$C" pg_isready -U postgres >/dev/null 2>&1 && break; sleep 2; done; sleep 6
q "do \$\$ declare r text; begin foreach r in array array['anon','authenticated','service_role','radarrisas_automation','radarrisas_verifier'] loop if not exists (select 1 from pg_roles where rolname=r) then execute format('create role %I nologin', r); end if; end loop; end \$\$; alter role radarrisas_automation noinherit; alter role radarrisas_verifier noinherit; grant radarrisas_automation to postgres with admin option; grant usage on schema auth to postgres; drop schema if exists public cascade; drop schema if exists private cascade; drop schema if exists supabase_migrations cascade; create or replace function auth.jwt() returns jsonb language sql stable as \$f\$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb \$f\$; create or replace function auth.uid() returns uuid language sql stable as \$f\$ select nullif(auth.jwt()->>'sub','')::uuid \$f\$;" supabase_admin >/dev/null
docker cp "$D/auth-user-ids.csv" "$C:/tmp/ids.csv"; docker cp "$D/staging.dump" "$C:/tmp/staging.dump"
q "create temp table _ids(id uuid); \\copy _ids from '/tmp/ids.csv' csv
insert into auth.users (id, aud, role) select id, 'authenticated', 'authenticated' from _ids on conflict (id) do nothing;" supabase_admin >/dev/null
ERR="$(mktemp)"; chmod 600 "$ERR"
docker exec "$C" pg_restore -U postgres -d postgres --no-owner --role=postgres /tmp/staging.dump > /dev/null 2> "$ERR" || true
OTROS=$(grep -E '^pg_restore: error:' "$ERR" | grep -vc 'permission denied to change default privileges' || true)
TOL=$(grep -E '^pg_restore: error:' "$ERR" | grep -c 'permission denied to change default privileges' || true)
rm -f "$ERR"
[ "${OTROS:-0}" = 0 ] || fail "pg_restore con errores no tolerados"
echo "restore_tolerated_default_privilege_errors|$TOL"
PRE0=$(mktemp); f "$HERE/p0-preflight.sql" > "$PRE0"
[ "$(p0_comparable "$D/preflight-before.txt")" = "$(p0_comparable "$PRE0")" ] || { rm -f "$PRE0"; fail "huellas distintas entre el respaldo y la copia restaurada"; }; rm -f "$PRE0"
q "create extension if not exists pg_cron with schema pg_catalog; grant usage on schema cron to postgres; grant all privileges on all tables in schema cron to postgres;" supabase_admin >/dev/null
T="$(mktemp)"; chmod 600 "$T"
build_a2a "$M/202612190001_archive_finished_cron.sql" "$S" > "$T"; f "$T" > "$T.out"
[ "$(job_state "$(cat "$T.out")")" = paused ] || fail "A2a"
PRE=$(f "$S/p0-preflight.sql"); [ "$(archive_state "$PRE")" = S2 ] || fail "estado distinto de S2"
N=$(printf '%s\n' "$PRE" | grep '^archive_eligible_now|' | cut -d'|' -f2); MD=$(printf '%s\n' "$PRE" | grep '^archive_eligible_md5|' | cut -d'|' -f2)
docker exec -i "$C" psql -v ON_ERROR_STOP=1 -qAt -U postgres -d postgres -v "expected_n=$N" -v "expected_md5=$MD" < "$S/p0-a2b-run.sql" >/dev/null || fail "A2b"
POST=$(f "$S/p0-preflight.sql"); [ "$(archive_state "$POST")" = S3 ] || fail "estado distinto de S3"
docker exec -i "$C" psql -v ON_ERROR_STOP=1 -qAt -U postgres -d postgres -v "expected_n=$(printf '%s\n' "$POST" | grep '^archive_eligible_now|' | cut -d'|' -f2)" -v "expected_md5=$(printf '%s\n' "$POST" | grep '^archive_eligible_md5|' | cut -d'|' -f2)" < "$S/p0-a3-activate.sql" > "$T.out" || fail "A3"
[ "$(job_state "$(cat "$T.out")")" = active ] || fail "A3: job no activo"
rm -f "$T" "$T.out"
f "$M/202612200001_engine_lock_v1.sql" >/dev/null || fail "cerrojo"
f "$S/p0-catalogue-check.sql" | grep -qx 'catalogue_ok|true' || fail "catálogo real"
docker exec -i "$C" psql -v ON_ERROR_STOP=1 -qAt -U postgres -d postgres -v ver=202612200001 -v nm=engine_lock_v1 < "$S/p0-register-version.sql" >/dev/null || fail "registro 200001"
docker exec -i "$C" psql -v ON_ERROR_STOP=1 -qAt -U postgres -d postgres < "$WT/supabase/drafts/d5-identity-sync/reconcile/register-history.sql" >/dev/null || fail "registro 200002"
echo "READY|$C|migraciones=$(q 'select count(*) from supabase_migrations.schema_migrations')"
