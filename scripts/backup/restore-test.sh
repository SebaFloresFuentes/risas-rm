#!/bin/bash
# Restauración de prueba AISLADA de un respaldo cifrado:
#   restore-test.sh CONFIG ARCHIVO.tar.p7m
#
# 0. Comprueba el HMAC del archivo cifrado ANTES de descifrar (lib.sh).
# 1. Descifra con la clave privada (frase de paso en el Llavero).
# 2. Comprueba SHA256SUMS.
# 3. Restaura en PostgreSQL 17 dentro de Docker con --network none, con
#    sustitutos sin login de los roles de Supabase.
# 4. Recalcula recuento y huella md5 de cada tabla y exige que coincidan con
#    el manifiesto tomado en la misma instantánea que el volcado.
# No usa red, no lee credenciales de la base y no imprime secretos.
set -euo pipefail
umask 077
CONFIG="${1:?Uso: restore-test.sh CONFIG ARCHIVO}"; ARCHIVE="${2:?Falta el archivo}"
# shellcheck disable=SC1090
. "$CONFIG"
: "${KEY:?}" "${KEYCHAIN_KEY_SERVICE:=radarrisas-backup-key}" "${PG_IMAGE:=postgres:17-alpine}"
HERE="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=lib.sh
. "$HERE/lib.sh"

# Texto plano solo bajo DEST/state (0700); una ejecución interrumpida se
# limpia en el siguiente respaldo. Sin DEST (recuperación manual): $TMPDIR.
if [ -n "${DEST:-}" ] && [ -d "$DEST/state" ]; then WORK="$(mktemp -d "$DEST/state/restore.XXXXXX")"; else WORK="$(mktemp -d)"; fi
chmod 700 "$WORK"
NAME="rr-restore-test-$$"
cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap cleanup EXIT

pass="$(backup_pass)"
[ -n "$pass" ] || { echo "Sin frase de paso de la clave privada"; exit 1; }
RR_MAC_PASS="$pass" mac_verify "$ARCHIVE" || exit 1
PASS="$pass" openssl smime -decrypt -binary -inform DER -in "$ARCHIVE" -inkey "$KEY" -passin env:PASS -out "$WORK/b.tar"
pass=""
mkdir "$WORK/b"; tar -C "$WORK/b" -xf "$WORK/b.tar"; rm -f "$WORK/b.tar"
(cd "$WORK/b" && shasum -a 256 -c SHA256SUMS >/dev/null) || { echo "SHA256SUMS no coincide"; exit 1; }
chmod 755 "$WORK/b"; chmod 644 "$WORK/b"/*
echo "Integridad correcta: $(grep -c '^table|' "$WORK/b/meta.txt") tablas en el manifiesto"

docker run -d --rm --network none --name "$NAME" -e POSTGRES_HOST_AUTH_METHOD=trust -e TZ=UTC \
  -v "$WORK/b:/b:ro" "$PG_IMAGE" >/dev/null
for _ in $(seq 1 60); do docker exec "$NAME" pg_isready -U postgres -q && break; sleep 1; done; sleep 2
psql_c() { docker exec -i "$NAME" psql -U postgres -X -qAt -v ON_ERROR_STOP=1 "$@"; }

# Sustitutos de los roles y extensiones que Supabase crea por su cuenta.
psql_c >/dev/null <<'SQL'
do $$ declare r text; begin
  foreach r in array array['anon','authenticated','service_role','authenticator','supabase_admin',
    'supabase_auth_admin','supabase_storage_admin','supabase_realtime_admin','supabase_functions_admin',
    'supabase_replication_admin','supabase_read_only_user','dashboard_user','pgbouncer',
    'radarrisas_automation','radarrisas_verifier'] loop
    if not exists (select 1 from pg_roles where rolname = r) then execute format('create role %I nologin', r); end if;
  end loop; end $$;
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists "uuid-ossp" with schema extensions;
SQL

restore() { # restore ARCHIVO REGISTRO [opciones de pg_restore]
  local f="$1" l="$2"; shift 2
  docker exec "$NAME" pg_restore -U postgres -d postgres --no-owner "$@" "/b/$f" > "$WORK/$l" 2>&1 || true
}
# Orden obligatorio (también en una recuperación real): las claves foráneas
# de public hacia auth.users se crean en post-data, después de cargar auth.
restore auth-schema.dump auth-schema.log
restore db.dump db-pre.log --section=pre-data
restore auth-data.dump auth-data.log
restore db.dump db-data.log --section=data
restore db.dump db-post.log --section=post-data
# Errores admitidos: solo los que produce el entorno sustituto (esquema public
# ya existente). Cualquier otro error invalida la prueba.
unexpected="$(cat "$WORK"/*.log | grep 'error:' | grep -v 'schema "public" already exists' || true)"
if [ -n "$unexpected" ]; then
  echo "Errores inesperados en la restauración:"; echo "$unexpected" | cut -c1-200 | head -20; exit 1
fi

# Misma consulta que el manifiesto, sobre la copia restaurada.
psql_c > "$WORK/restored.txt" <<'SQL'
set timezone = 'UTC'; set datestyle = 'ISO, YMD'; set extra_float_digits = 1; set intervalstyle = 'postgres';
select format('select %L || ''|'' || count(*) || ''|'' || coalesce(md5(string_agg(t::text, %L order by t::text)), ''-'') from %I.%I t',
              'table|' || n.nspname || '.' || c.relname, E'\n', n.nspname, c.relname)
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where c.relkind in ('r', 'p') and n.nspname in ('public', 'private', 'supabase_migrations', 'auth')
 order by n.nspname, c.relname
\gexec
SQL
grep '^table|' "$WORK/b/meta.txt" | sort > "$WORK/expected.txt"
grep '^table|' "$WORK/restored.txt" | sort > "$WORK/got.txt"
if ! diff -q "$WORK/expected.txt" "$WORK/got.txt" >/dev/null; then
  echo "La copia restaurada NO coincide con el manifiesto:"; diff "$WORK/expected.txt" "$WORK/got.txt" | head -20 | cut -c1-160; exit 1
fi
echo "Restauración aislada correcta: $(wc -l < "$WORK/got.txt" | tr -d ' ') tablas con recuento y huella idénticos"
grep '^table|public.events|' "$WORK/got.txt" | cut -d'|' -f2,3 | sed 's/^/events: /'
