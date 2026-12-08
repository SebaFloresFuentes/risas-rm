#!/bin/bash
# Ensayo local completo del respaldo propio, sin red externa ni credenciales
# reales:  test-local.sh VOLCADO_DE_ORIGEN.dump CA_SUPABASE.crt
# Usa un contenedor PostgreSQL 17 como origen simulado, claves de prueba
# desechables y un DEST temporal. Comprueba:
#  1. primer respaldo cifrado y autenticado (HMAC), 2.ª ubicación y restauración;
#  2. comprobación horaria al día: sin respaldo nuevo ni Docker;
#  3. respaldo omitido (Mac apagado 30 h) recuperado en el siguiente intento;
#  4. retención (7/4/6) que conserva el último respaldo verificado;
#  5. restauración aislada idéntica al manifiesto;
#  6. archivo alterado, sin HMAC o fabricado con el certificado público: rechazado;
#  7. sin clave privada en el equipo el respaldo sigue funcionando;
#  8. ejecuciones simultáneas: candado con PID vivo y candado huérfano;
#  9. ninguna contraseña en los argumentos de procesos ni en los registros;
# 10. segunda ubicación no montada: no se crea en el disco interno y se
#     completa en la siguiente comprobación horaria.
set -euo pipefail
umask 077
SRC_DUMP="${1:?volcado de origen}"; CA="${2:?CA de Supabase}"
HERE="$(cd "$(dirname "$0")" && pwd)"
T="$(mktemp -d /private/tmp/rr-backup-test.XXXXXX)"; chmod 700 "$T"
NET=rr-backup-test-net; SRC=rr-backup-test-src
cleanup() { docker rm -f "$SRC" >/dev/null 2>&1 || true; docker network rm "$NET" >/dev/null 2>&1 || true; if [ "${RR_KEEP:-0}" = 1 ]; then echo "Conservado: $T"; else rm -rf "$T"; fi; }
trap cleanup EXIT
ok() { echo "  ✔ $*"; }
die() { echo "  ✖ $*"; exit 1; }

echo "Preparando origen simulado"
docker network create "$NET" >/dev/null
SRC_PASS="$(openssl rand -hex 16)"
docker run -d --rm --name "$SRC" --network "$NET" -e POSTGRES_PASSWORD="$SRC_PASS" -e TZ=UTC \
  -v "$(cd "$(dirname "$SRC_DUMP")" && pwd)/$(basename "$SRC_DUMP"):/src.dump:ro" postgres:17-alpine >/dev/null
for _ in $(seq 1 60); do docker exec "$SRC" pg_isready -U postgres -q && break; sleep 1; done; sleep 2
docker exec -i "$SRC" psql -U postgres -X -qAt -v ON_ERROR_STOP=1 >/dev/null <<'SQL'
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
-- Sustituto de pg_cron con el trabajo productivo conocido.
create schema cron;
create table cron.job (jobid bigserial primary key, schedule text, command text, jobname text, active boolean default true);
insert into cron.job (schedule, command, jobname) values ('5 * * * *', 'SELECT public.archive_expired_events();', 'radarrisas-archive-expired-events');
SQL
docker exec "$SRC" pg_restore -U postgres -d postgres --no-owner /src.dump > "$T/src-restore.log" 2>&1 || true
[ "$(grep -c 'error:' "$T/src-restore.log" | tr -d ' ')" -le 1 ] || { grep error: "$T/src-restore.log" | head; die "origen simulado con errores"; }
EVENTS="$(docker exec "$SRC" psql -U postgres -X -qAt -c 'select count(*) from public.events')"
ok "origen simulado listo (events=$EVENTS)"

echo "Claves de cifrado de prueba"
KEY_PASS="$(openssl rand -hex 24)"
PASS="$KEY_PASS" openssl req -x509 -newkey rsa:4096 -sha256 -days 30 -subj "/CN=RadarRisas backup TEST" \
  -keyout "$T/key.pem" -passout env:PASS -out "$T/cert.pem" 2>/dev/null
cat > "$T/backup.conf" <<EOF
PROJECT_REF=stckxqupsgcaifpwpshv
PGHOST_POOLER=aws-0-test.pooler.supabase.com
DEST=$T/dest
CERT=$T/cert.pem
KEY=$T/key.pem
CA_FILE=$CA
OFFSITE_DIR=$T/offsite
MAX_AGE_HOURS=20
RESTORE_EVERY_DAYS=7
EOF
mkdir "$T/offsite"
export RADARRISAS_BACKUP_TEST=1 RADARRISAS_BACKUP_TEST_HOST="$SRC" RADARRISAS_BACKUP_TEST_PASSWORD="$SRC_PASS"
export RADARRISAS_BACKUP_TEST_KEY_PASS="$KEY_PASS"
count() { ls -1 "$T/dest/archive"/*.tar.p7m 2>/dev/null | wc -l | tr -d ' '; }

stale() { echo $(( $(date -u +%s) - 30 * 3600 )) > "$T/dest/state/last-success"; }

echo "1. Primer respaldo (incluye la restauración de prueba inicial)"
"$HERE/radarrisas-backup.sh" "$T/backup.conf" 2> "$T/run1.err" || { cat "$T/run1.err"; die "primer respaldo"; }
[ "$(count)" = 1 ] || die "se esperaba 1 archivo"
f="$(ls "$T/dest/archive"/*.tar.p7m)"
if LC_ALL=C grep -aq 'PGDMP\|CREATE TABLE\|auth.users\|SHA256SUMS' "$f"; then die "el archivo contiene texto plano"; fi
[ "$(head -c1 "$f" | xxd -p)" = 30 ] || die "el archivo no es un PKCS#7 DER"
openssl cms -cmsout -inform DER -in "$f" -print 2>/dev/null | grep -q 'aes-256-cbc' || die "cifrado distinto de AES-256"
grep -Eq '^hmac-sha256 [0-9a-f]{64}$' "$f.mac" || die "sin HMAC"
[ -f "$T/offsite/$(basename "$f")" ] && [ -f "$T/offsite/$(basename "$f").mac" ] || die "sin copia en la segunda ubicación"
[ "$(cat "$T/dest/state/last-verified")" = "$(basename "$f")" ] || die "sin marca del último verificado"
[ "$(stat -f %Lp "$T/dest" "$T/dest/archive" | sort -u)" = 700 ] || die "permisos de directorio"
[ "$(stat -f %Lp "$f" "$f.mac" | sort -u)" = 600 ] || die "permisos del archivo"
grep -q 'Restauración aislada correcta' "$T/dest/logs/"*.log || die "restauración inicial no registrada"
ok "cifrado AES-256 + HMAC-SHA256, 0700/0600, segunda ubicación verificada y restauración aislada idéntica"

echo "2. Comprobación horaria con el respaldo al día"
mkdir "$T/dest/state/work.interrumpido"; echo texto-plano > "$T/dest/state/work.interrumpido/x"
mkdir "$T/nodocker"; printf '#!/bin/sh\nexit 1\n' > "$T/nodocker/docker"; chmod +x "$T/nodocker/docker"
PATH="$T/nodocker:$PATH" "$HERE/radarrisas-backup.sh" "$T/backup.conf" 2> "$T/run2.err" || die "la comprobación horaria no debía necesitar Docker"
[ "$(count)" = 1 ] || die "no debía crear otro respaldo"
[ ! -e "$T/dest/state/work.interrumpido" ] || die "no limpió el texto plano de una ejecución interrumpida"
ok "sin respaldo nuevo ni Docker; restos de una ejecución interrumpida eliminados"

echo "3. Respaldo omitido: último correcto hace 30 h (Mac apagado o suspendido)"
stale; sleep 61
"$HERE/radarrisas-backup.sh" "$T/backup.conf" 2> "$T/run3.err" || { cat "$T/run3.err"; die "recuperación"; }
[ "$(count)" = 2 ] || die "se esperaba el respaldo recuperado"
grep -q 'Último respaldo correcto hace 30 h' "$T/dest/logs/"*.log || die "no registró la omisión"
ok "detectado (30 h) y recuperado en el primer intento disponible"

echo "4. Retención que conserva el último verificado"
first="$(ls "$T/dest/archive"/*.tar.p7m | sort | head -1)"
for d in 20250101 20260101 20260115 20260201 20260301 20260401 20260501 20260601 20260701 20260801 20260901 20261001 20261101 \
         20261124 20261125 20261126 20261127 20261128 20261129 20261130 20261201 20261202 20261203; do
  cp "$first" "$T/dest/archive/radarrisas-stckxqupsgcaifpwpshv-${d}T0300Z.tar.p7m"; cp "$first.mac" "$T/dest/archive/radarrisas-stckxqupsgcaifpwpshv-${d}T0300Z.tar.p7m.mac"
done
echo "radarrisas-stckxqupsgcaifpwpshv-20250101T0300Z.tar.p7m" > "$T/dest/state/last-verified"
stale; sleep 61
"$HERE/radarrisas-backup.sh" "$T/backup.conf" 2> "$T/run4.err" || { cat "$T/run4.err"; die "respaldo con retención"; }
n="$(count)"; [ "$n" -le $(( 7 + 4 + 6 + 1 )) ] && [ "$n" -ge 7 ] || die "retención fuera de rango ($n)"
ls "$T/dest/archive"/*20260101T0300Z.tar.p7m >/dev/null 2>&1 && die "debía eliminar uno antiguo no verificado"
ls "$T/dest/archive"/*20250101T0300Z.tar.p7m >/dev/null 2>&1 || die "eliminó el último respaldo verificado"
[ "$(ls "$T/dest/archive"/*.mac | wc -l | tr -d ' ')" = "$n" ] || die "HMAC huérfanos o ausentes"
ok "retención aplicada: $n archivos de 26; el último verificado se conserva aunque sea el más antiguo"

echo "5. Restauración aislada explícita del último respaldo"
latest="$(ls "$T/dest/archive"/*.tar.p7m | sort | tail -1)"
"$HERE/restore-test.sh" "$T/backup.conf" "$latest" > "$T/restore.out" 2>&1 || { cat "$T/restore.out"; die "restauración"; }
grep 'Restauración aislada correcta' "$T/restore.out"; grep '^events:' "$T/restore.out"
ok "copia idéntica al manifiesto de la misma instantánea"

echo "6. Archivos alterados o fabricados"
cp "$latest" "$T/tampered.p7m"; cp "$latest.mac" "$T/tampered.p7m.mac"
printf '\x00' | dd of="$T/tampered.p7m" bs=1 seek=4000 conv=notrunc 2>/dev/null
if "$HERE/restore-test.sh" "$T/backup.conf" "$T/tampered.p7m" > "$T/tampered.out" 2>&1; then die "aceptó un archivo alterado"; fi
grep -q 'HMAC no coincide' "$T/tampered.out" || die "no lo detectó el HMAC"
cp "$latest" "$T/nomac.p7m"
if "$HERE/restore-test.sh" "$T/backup.conf" "$T/nomac.p7m" > "$T/nomac.out" 2>&1; then die "aceptó un archivo sin HMAC"; fi
echo falso > "$T/fake.tar"; openssl smime -encrypt -aes256 -binary -outform DER -in "$T/fake.tar" -out "$T/forged.p7m" "$T/cert.pem"
printf 'hmac-sha256 %064d\n' 0 > "$T/forged.p7m.mac"
if "$HERE/restore-test.sh" "$T/backup.conf" "$T/forged.p7m" > "$T/forged.out" 2>&1; then die "aceptó un archivo fabricado"; fi
ok "rechazados antes de descifrar: alterado, sin HMAC y fabricado con el certificado público"

echo "7. Respaldo sin la clave privada (solo certificado público)"
mv "$T/key.pem" "$T/key.offline.pem"
stale; date -u +%s > "$T/dest/state/last-restore-test"; sleep 61
"$HERE/radarrisas-backup.sh" "$T/backup.conf" 2> "$T/run7.err" || { cat "$T/run7.err"; die "respaldo sin clave privada"; }
mv "$T/key.offline.pem" "$T/key.pem"
ok "el respaldo diario no necesita la clave privada"

echo "8. Ejecuciones simultáneas"
before="$(count)"; newest_before="$(ls "$T/dest/archive"/*.tar.p7m | sort | tail -1)"; sleep 300 & holder=$!
mkdir "$T/dest/state/lock"; echo "$holder" > "$T/dest/state/lock/pid"; stale
"$HERE/radarrisas-backup.sh" "$T/backup.conf" 2> "$T/run8.err"
[ "$(count)" = "$before" ] || die "respaldó con otro proceso en curso"
grep -q "Otro respaldo en curso (PID $holder)" "$T/dest/logs/"*.log || die "no registró el candado"
kill "$holder"; wait "$holder" 2>/dev/null || true
date -u +%s > "$T/dest/state/last-restore-test"; sleep 61
"$HERE/radarrisas-backup.sh" "$T/backup.conf" 2> "$T/run8b.err" || { cat "$T/run8b.err"; die "candado huérfano"; }
[ "$(ls "$T/dest/archive"/*.tar.p7m | sort | tail -1)" != "$newest_before" ] || die "no retomó el candado huérfano"
grep -q 'Candado huérfano (PID' "$T/dest/logs/"*.log || die "no registró el candado huérfano"
[ ! -e "$T/dest/state/lock" ] || die "candado no liberado"
ok "con PID vivo se omite; un candado huérfano se retira y el respaldo continúa"

echo "9. Contraseñas fuera de argumentos de procesos y registros"
stale; date -u +%s > "$T/dest/state/last-restore-test"; sleep 61
"$HERE/radarrisas-backup.sh" "$T/backup.conf" 2> "$T/run9.err" & pid=$!
: > "$T/ps.txt"; while kill -0 "$pid" 2>/dev/null; do ps -Ao args >> "$T/ps.txt" 2>/dev/null; for c in $(docker ps --format "{{.Names}}" 2>/dev/null | grep -vx "$SRC"); do docker inspect "$c" >> "$T/ps.txt" 2>/dev/null || true; done; sleep 0.3; done
wait "$pid" || { cat "$T/run9.err"; die "respaldo 9"; }
for secret in "$SRC_PASS" "$KEY_PASS"; do
  if grep -qF "$secret" "$T/ps.txt" "$T/dest/logs/"* "$T"/run*.err; then die "una contraseña apareció en procesos, docker inspect o registros"; fi
done
ok "ninguna contraseña en ps, docker inspect ni registros ($(wc -l < "$T/ps.txt" | tr -d ' ') líneas muestreadas)"

echo "10. Segunda ubicación no montada"
mv "$T/offsite" "$T/offsite.desmontado"
stale; date -u +%s > "$T/dest/state/last-restore-test"; sleep 61
"$HERE/radarrisas-backup.sh" "$T/backup.conf" 2> "$T/run10.err" || { cat "$T/run10.err"; die "respaldo 10"; }
[ ! -e "$T/offsite" ] || die "creó la segunda ubicación en el disco interno"
grep -q 'segunda ubicación no disponible' "$T/dest/logs/"*.log || die "no avisó"
mv "$T/offsite.desmontado" "$T/offsite"
"$HERE/radarrisas-backup.sh" "$T/backup.conf" 2> "$T/run10b.err" || die "comprobación horaria"
newest="$(basename "$(ls "$T/dest/archive"/*.tar.p7m | sort | tail -1)")"
[ -f "$T/offsite/$newest" ] && [ -f "$T/offsite/$newest.mac" ] || die "no completó la copia pendiente"
ok "sin escribir en el disco interno; copia pendiente completada y verificada en la comprobación horaria"

echo "TODAS LAS PRUEBAS CORRECTAS"
