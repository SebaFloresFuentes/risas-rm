#!/bin/bash
# ENSAYO LOCAL: deja en marcha un contenedor SIN RED con una COPIA RESTAURADA del respaldo de producción (public, private, supabase_migrations
# y los ids de auth.users) y el job heredado de archivado recreado. No conecta con Supabase, no usa credenciales, no escribe fuera del contenedor.
#   bash prod-restore-local.sh <directorio-del-respaldo-con-production.dump> <nombre-del-contenedor>
set -euo pipefail
D="${1:?directorio del respaldo}"; C="${2:?nombre del contenedor}"
IMAGE="${P0_IMAGE:-public.ecr.aws/supabase/postgres:17.12.0.000}"
fail() { echo "FALLO: $1" >&2; docker rm -f "$C" >/dev/null 2>&1 || true; exit 1; }
q() { docker exec -i "$C" psql -v ON_ERROR_STOP=1 -qAt -U "${2:-postgres}" -d postgres <<<"$1"; }
(cd "$D" && shasum -a 256 -c production.sha256 >/dev/null 2>&1) || fail "el respaldo no pasa la verificación de integridad"
docker run -d --name "$C" --network none -e POSTGRES_PASSWORD=ensayo "$IMAGE" >/dev/null
for i in $(seq 1 60); do docker exec "$C" pg_isready -U postgres >/dev/null 2>&1 && break; sleep 2; done; sleep 6
q "do \$\$ declare r text; begin foreach r in array array['anon','authenticated','service_role','radarrisas_automation'] loop if not exists (select 1 from pg_roles where rolname=r) then execute format('create role %I nologin%s', r, case when r = 'radarrisas_automation' then ' noinherit' else '' end); end if; end loop; end \$\$;" supabase_admin >/dev/null
docker cp "$D/production.dump" "$C:/tmp/p.dump"
# Privilegios por defecto como en el entorno gestionado (confirmados en solo lectura en producción): en public, el rol postgres concede solo a service_role
q "alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated; alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated; alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;" >/dev/null
IDS=$(docker exec "$C" pg_restore -f - --data-only -n auth -t users /tmp/p.dump | awk '/^COPY auth.users/{f=1;next} /^\\\./{f=0} f{split($0,a,"\t"); print a[2]}')
for id in $IDS; do [[ "$id" =~ ^[0-9a-f-]{36}$ ]] || fail "id de usuario inesperado"; q "insert into auth.users (id, aud, role) values ('$id','authenticated','authenticated') on conflict do nothing" supabase_admin >/dev/null; done
q "create schema if not exists private; create schema if not exists supabase_migrations;" >/dev/null
# Fidelidad de ACL: pg_dump solo escribe los GRANT/REVOKE que difieren del estado base; un grant por defecto a service_role que producción ya revocó
# (p. ej. 202611250003 sobre ingesta/observación comercial) reaparecería al restaurar. Se quitan los privilegios por defecto de service_role mientras
# se restaura y se reponen después, para que los objetos restaurados conserven exactamente la ACL del respaldo y los creados por la cadena reciban el valor gestionado.
q "alter default privileges for role postgres in schema public revoke all on functions from service_role; alter default privileges for role postgres in schema public revoke all on tables from service_role; alter default privileges for role postgres in schema public revoke all on sequences from service_role;" >/dev/null
ERR="$(mktemp)"; chmod 600 "$ERR"
docker exec "$C" pg_restore -U postgres -d postgres --no-owner --role=postgres -n public -n private -n supabase_migrations /tmp/p.dump > /dev/null 2> "$ERR" || true
grep -E "^pg_restore: error:" "$ERR" | grep -v "permission denied to change default privileges" | head -8 >&2 || true
OTROS=$(grep -E '^pg_restore: error:' "$ERR" | grep -vc 'permission denied to change default privileges' || true); rm -f "$ERR"
[ "${OTROS:-0}" = 0 ] || fail "pg_restore con errores no tolerados ($OTROS)"
q "alter default privileges for role postgres in schema public grant execute on functions to service_role; alter default privileges for role postgres in schema public grant all on tables to service_role; alter default privileges for role postgres in schema public grant all on sequences to service_role;" >/dev/null
q "create extension if not exists pg_cron with schema pg_catalog; grant usage on schema cron to postgres; grant all privileges on all tables in schema cron to postgres;" supabase_admin >/dev/null
q "select cron.schedule('radarrisas-archive-expired-events','5 * * * *','SELECT public.archive_expired_events();');" >/dev/null
echo "READY|$C|eventos=$(q 'select count(*) from public.events')|migraciones=$(q 'select count(*) from supabase_migrations.schema_migrations')"
