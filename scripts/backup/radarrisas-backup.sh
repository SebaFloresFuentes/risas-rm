#!/bin/bash
# Respaldo propio y gratuito de la base de RadarRisas (sin Supabase Pro).
#
#   radarrisas-backup.sh [--force] [--restore-test-only] CONFIG
#
# UN respaldo completo al día; launchd solo COMPRUEBA cada hora
# (RunAtLoad + StartInterval). La comprobación horaria no usa red ni Docker:
# si el último respaldo correcto tiene menos de MAX_AGE_HOURS, solo completa
# la copia en la segunda ubicación si estaba pendiente y termina. Si el Mac
# estuvo apagado o suspendido, el primer intento tras volver hace el respaldo
# omitido. Con más de ALERT_HOURS sin respaldo correcto avisa con una
# notificación local (y Healthchecks, opcional y gratuito).
#
# Seguridad (falla cerrado):
# - solo lectura (transacción REPEATABLE READ READ ONLY + pg_dump);
# - conexión verify-full con la CA de Supabase comprobada por huella;
# - la contraseña se lee del Llavero dentro del proceso y nunca se imprime;
# - el texto plano vive solo en un directorio 0700 temporal y se borra;
# - el archivo final se cifra con la clave PÚBLICA (openssl smime, AES-256)
#   y se autentica con HMAC-SHA256 (lib.sh); la clave privada no es
#   necesaria para respaldar;
# - la contraseña entra al contenedor por stdin (no en argumentos, entorno
#   del contenedor ni `docker inspect`);
# - nunca escribe en la base ni en GitHub.
set -euo pipefail
umask 077

FORCE=0; RESTORE_ONLY=0
while [ $# -gt 1 ]; do
  case "$1" in
    --force) FORCE=1 ;;
    --restore-test-only) RESTORE_ONLY=1 ;;
    *) echo "Opción desconocida: $1" >&2; exit 2 ;;
  esac
  shift
done
CONFIG="${1:?Uso: radarrisas-backup.sh [--force] [--restore-test-only] CONFIG}"
[ -f "$CONFIG" ] || { echo "Sin configuración: $CONFIG" >&2; exit 2; }
# shellcheck disable=SC1090
. "$CONFIG"

HERE="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=lib.sh
. "$HERE/lib.sh"
: "${PROJECT_REF:?}" "${PGHOST_POOLER:?}" "${DEST:?}" "${CERT:?}" "${CA_FILE:?}"
: "${KEYCHAIN_DB_SERVICE:=radarrisas-prod-db}"
: "${KEYCHAIN_HC_SERVICE:=}"
: "${MAX_AGE_HOURS:=20}" "${ALERT_HOURS:=26}" "${RESTORE_EVERY_DAYS:=7}"
: "${KEEP_DAILY:=7}" "${KEEP_WEEKLY:=4}" "${KEEP_MONTHLY:=6}"
: "${OFFSITE_DIR:=}" "${PG_IMAGE:=postgres:17-alpine}"
CA_FP_EXPECTED="807025ad50d4ed219d2c9c7d299c004f824eb00cf7f65afef607d07b72e6cafa"
PROD_REF="jfvvawackvodlvhrcndl"; STAGING_REF="stckxqupsgcaifpwpshv"

mkdir -p "$DEST/archive" "$DEST/logs" "$DEST/state"
chmod 700 "$DEST" "$DEST/archive" "$DEST/logs" "$DEST/state"
LOG="$DEST/logs/backup-$(date -u +%Y%m).log"
log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" | tee -a "$LOG" >&2; }

# Un único proceso a la vez: mkdir es atómico y el candado guarda el PID.
# Solo se retira si su proceso ya no existe (caída, reinicio o apagado).
LOCK="$DEST/state/lock"
if ! mkdir "$LOCK" 2>/dev/null; then
  holder="$(cat "$LOCK/pid" 2>/dev/null || true)"
  if [ -n "$holder" ] && kill -0 "$holder" 2>/dev/null; then
    log "Otro respaldo en curso (PID $holder); se omite este intento"; exit 0
  fi
  if [ -z "$holder" ] && [ -z "$(find "$LOCK" -maxdepth 0 -mmin +10 2>/dev/null)" ]; then
    log "Candado recién creado por otro proceso; se omite este intento"; exit 0
  fi
  log "Candado huérfano (PID ${holder:-desconocido}): se retira"; rm -rf "$LOCK"
  mkdir "$LOCK" 2>/dev/null || { log "Otro proceso tomó el candado; se omite"; exit 0; }
fi
echo $$ > "$LOCK/pid"
WORK=""
cleanup() { [ -n "$WORK" ] && rm -rf "$WORK"; rm -rf "$LOCK"; }
trap cleanup EXIT
# Con el candado tomado no hay otro proceso: se borra cualquier texto plano
# que dejara una ejecución interrumpida (kill -9, apagón).
find "$DEST/state" -maxdepth 1 \( -name 'work.*' -o -name 'restore.*' \) -exec rm -rf {} + 2>/dev/null || true

ping_hc() { # ping_hc [fail]
  [ -n "$KEYCHAIN_HC_SERVICE" ] || return 0
  local url; url="$(security find-generic-password -s "$KEYCHAIN_HC_SERVICE" -w 2>/dev/null || true)"
  case "$url" in https://hc-ping.com/*) ;; *) log "Healthchecks: URL ausente o inválida; sin ping"; return 0 ;; esac
  curl -fsS -m 10 --retry 2 -o /dev/null -K - <<<"url = \"$url${1:+/$1}\"" || log "Healthchecks: aviso no enviado (red)"
}
notify() { # aviso local, como mucho cada 6 h
  [ "${RADARRISAS_BACKUP_TEST:-0}" = 1 ] && return 0
  [ "$(age_hours last-alert)" -ge 6 ] || return 0
  date -u +%s > "$DEST/state/last-alert"
  osascript -e "display notification \"$1\" with title \"RadarRisas: respaldo\"" >/dev/null 2>&1 || true
}
fail() { log "ERROR: $*"; notify "ERROR: $*"; ping_hc fail; exit 1; }

age_hours() { # horas desde la marca indicada (9999 si no existe)
  local f="$DEST/state/$1"
  [ -f "$f" ] || { echo 9999; return; }
  echo $(( ( $(date -u +%s) - $(cat "$f") ) / 3600 ))
}

# --- Modo de prueba local (solo contenedores Docker de prueba) -----------
# RADARRISAS_BACKUP_TEST=1 apunta a un contenedor «rr-backup-test-*» en la red
# «rr-backup-test-net», con contraseña por entorno. Nunca a un host remoto.
TEST_MODE=0
if [ "${RADARRISAS_BACKUP_TEST:-0}" = 1 ]; then
  case "${RADARRISAS_BACKUP_TEST_HOST:-}" in rr-backup-test-[a-z0-9-]*) ;; *) echo "Modo de prueba sin contenedor válido" >&2; exit 2 ;; esac
  case "$DEST" in */scratchpad/*|/private/tmp/*|/tmp/*) ;; *) echo "Modo de prueba solo con DEST temporal" >&2; exit 2 ;; esac
  TEST_MODE=1
fi

# --- Validación estricta del destino (solo producción o staging) ---------
case "$PROJECT_REF" in "$PROD_REF"|"$STAGING_REF") ;; *) fail "PROJECT_REF no admitido" ;; esac
[ "$TEST_MODE" = 1 ] || case "$PGHOST_POOLER" in aws-[0-9]-[a-z0-9-]*.pooler.supabase.com) ;; *) fail "Host del pooler no admitido" ;; esac
[ -f "$CA_FILE" ] && [ -f "$CERT" ] || fail "Falta la CA o el certificado de cifrado"
ca_fp="$(openssl x509 -in "$CA_FILE" -noout -fingerprint -sha256 | cut -d= -f2 | tr -d ':' | tr 'A-F' 'a-f')"
[ "$ca_fp" = "$CA_FP_EXPECTED" ] || fail "CA de Supabase no reconocida"
openssl x509 -in "$CERT" -noout -checkend 0 >/dev/null || fail "Certificado de cifrado caducado"
if [ "$TEST_MODE" = 1 ]; then
  CONN="host=$RADARRISAS_BACKUP_TEST_HOST port=5432 user=postgres dbname=postgres sslmode=disable connect_timeout=15"
else
CONN="host=$PGHOST_POOLER port=5432 user=postgres.$PROJECT_REF dbname=postgres sslmode=verify-full sslrootcert=/run/ca.crt connect_timeout=15 application_name=radarrisas-backup"
fi

run_backup() {
  WORK="$(mktemp -d "$DEST/state/work.XXXXXX")"; chmod 700 "$WORK"
  mkdir "$WORK/w"; chmod 777 "$WORK/w"   # el usuario del contenedor escribe aquí
  local pw net=()
  if [ "$TEST_MODE" = 1 ]; then pw="${RADARRISAS_BACKUP_TEST_PASSWORD:-}"; net=(--network rr-backup-test-net)
  else pw="$(security find-generic-password -s "$KEYCHAIN_DB_SERVICE" -w 2>/dev/null || true)"; fi
  [ -n "$pw" ] || fail "Sin contraseña en el Llavero ($KEYCHAIN_DB_SERVICE)"
  log "Inicio del respaldo de $PROJECT_REF"
  # La contraseña va por stdin (printf es interno de bash: no aparece en `ps`).
  if ! printf '%s\n' "$pw" | CONN="$CONN" docker run --rm -i ${net[@]+"${net[@]}"} -e CONN -e PGCONNECT_TIMEOUT=15 \
      -v "$CA_FILE:/run/ca.crt:ro" -v "$HERE/inner-dump.sh:/inner-dump.sh:ro" -v "$WORK/w:/w" \
      "$PG_IMAGE" sh /inner-dump.sh > "$WORK/inner.out" 2> "$WORK/inner.err"; then
    pw=""; fail "Volcado fallido: $(tr '\n' ' ' < "$WORK/inner.err" | cut -c1-300)"
  fi
  pw=""
  grep -qx INNER_OK "$WORK/inner.out" || fail "Volcado incompleto"
  finalize "$WORK/w"
}

# finalize DIR: valida, empaqueta, cifra, registra y aplica la retención.
finalize() {
  local dir="$1" stamp name tables
  for f in db.dump auth-schema.dump auth-data.dump meta.txt roles.sql cron-jobs.tsv; do
    [ -s "$dir/$f" ] || [ "$f" = cron-jobs.tsv ] || fail "Falta $f en el volcado"
  done
  tables="$(grep -c '^table|' "$dir/meta.txt" || true)"
  [ "$tables" -gt 0 ] || fail "Manifiesto sin tablas"
  grep -q '^table|public.events|' "$dir/meta.txt" || fail "El manifiesto no incluye public.events"
  stamp="$(date -u +%Y%m%dT%H%MZ)"; name="radarrisas-$PROJECT_REF-$stamp"
  printf 'project_ref=%s\ncreated_utc=%s\nformat=1\n' "$PROJECT_REF" "$stamp" > "$dir/README.txt"
  (cd "$dir" && shasum -a 256 db.dump auth-schema.dump auth-data.dump meta.txt roles.sql cron-jobs.tsv README.txt > SHA256SUMS)
  tar -C "$dir" -cf "$WORK/$name.tar" db.dump auth-schema.dump auth-data.dump meta.txt roles.sql cron-jobs.tsv README.txt SHA256SUMS
  openssl smime -encrypt -aes256 -binary -outform DER -in "$WORK/$name.tar" -out "$WORK/$name.tar.p7m" "$CERT"
  rm -f "$WORK/$name.tar"
  local mac
  mac="$(RR_MAC_PASS="$(backup_pass)" mac_file "$WORK/$name.tar.p7m")" || fail "Sin frase de paso para autenticar (Llavero: ${KEYCHAIN_KEY_SERVICE:-radarrisas-backup-key})"
  printf 'hmac-sha256 %s\n' "$mac" > "$WORK/$name.tar.p7m.mac"
  mv "$WORK/$name.tar.p7m" "$WORK/$name.tar.p7m.mac" "$DEST/archive/"
  chmod 600 "$DEST/archive/$name.tar.p7m" "$DEST/archive/$name.tar.p7m.mac"
  local sum size
  sum="$(shasum -a 256 "$DEST/archive/$name.tar.p7m" | cut -d' ' -f1)"
  size="$(wc -c < "$DEST/archive/$name.tar.p7m" | tr -d ' ')"
  printf '{"file":"%s.tar.p7m","sha256":"%s","bytes":%s,"tables":%s,"project_ref":"%s"}\n' \
    "$name" "$sum" "$size" "$tables" "$PROJECT_REF" >> "$DEST/archive/index.jsonl"
  date -u +%s > "$DEST/state/last-success"
  log "Respaldo correcto: $name.tar.p7m ($size bytes, $tables tablas, sha256 ${sum:0:12}…)"
  retention "$DEST/archive"
  sync_offsite
}

# Segunda ubicación (disco externo o carpeta sincronizada): solo si la
# carpeta YA existe, para no escribir en el disco interno cuando el disco
# externo no está montado. Copia lo que falte (también tras una ausencia),
# verifica el HMAC de cada copia y aplica la misma retención.
sync_offsite() {
  [ -n "$OFFSITE_DIR" ] || return 0
  if [ ! -d "$OFFSITE_DIR" ] || [ ! -w "$OFFSITE_DIR" ]; then
    log "AVISO: segunda ubicación no disponible ($OFFSITE_DIR); se reintenta en la próxima hora"; return 0
  fi
  local f b n=0
  for f in "$DEST/archive"/radarrisas-"$PROJECT_REF"-*.tar.p7m; do
    [ -f "$f" ] || continue
    b="$(basename "$f")"
    [ -f "$OFFSITE_DIR/$b" ] && [ -f "$OFFSITE_DIR/$b.mac" ] && continue
    if cp "$f" "$OFFSITE_DIR/$b.part" && cp "$f.mac" "$OFFSITE_DIR/$b.mac" && mv "$OFFSITE_DIR/$b.part" "$OFFSITE_DIR/$b" \
       && RR_MAC_PASS="$(backup_pass)" mac_verify "$OFFSITE_DIR/$b" >/dev/null; then n=$((n + 1))
    else rm -f "$OFFSITE_DIR/$b.part"; log "AVISO: copia a la segunda ubicación fallida: $b"; fi
  done
  [ "$n" = 0 ] || log "Segunda ubicación: $n archivo(s) copiados y verificados en $OFFSITE_DIR"
  retention "$OFFSITE_DIR"
}

# Retención: los KEEP_DAILY más recientes, más el último de cada semana ISO
# (KEEP_WEEKLY) y de cada mes (KEEP_MONTHLY). Nunca elimina el más reciente
# ni el último que superó la restauración de prueba; si todavía no hay
# ninguno restaurado con éxito, no elimina nada.
retention() { # retention DIRECTORIO
  local dir="$1" files keep f day week month n_d=0 seen_w="" seen_m="" n_w=0 n_m=0 verified
  verified="$(cat "$DEST/state/last-verified" 2>/dev/null || true)"
  [ -n "$verified" ] || { log "Retención en pausa: aún no hay un respaldo restaurado con éxito"; return 0; }
  files="$(ls -1 "$dir"/radarrisas-"$PROJECT_REF"-*.tar.p7m 2>/dev/null | sort -r)"
  [ -n "$files" ] || return 0
  keep=""
  for f in $files; do
    day="$(basename "$f" | sed -E 's/.*-([0-9]{8})T.*/\1/')"
    week="$(date -j -f %Y%m%d "$day" +%G-%V 2>/dev/null || date -d "$day" +%G-%V)"
    month="${day:0:6}"
    if [ $n_d -lt "$KEEP_DAILY" ]; then keep="$keep $f"; n_d=$((n_d + 1)); fi
    case " $seen_w " in *" $week "*) ;; *) seen_w="$seen_w $week"; if [ $n_w -lt "$KEEP_WEEKLY" ]; then keep="$keep $f"; n_w=$((n_w + 1)); fi ;; esac
    case " $seen_m " in *" $month "*) ;; *) seen_m="$seen_m $month"; if [ $n_m -lt "$KEEP_MONTHLY" ]; then keep="$keep $f"; n_m=$((n_m + 1)); fi ;; esac
  done
  for f in $files; do
    [ "$(basename "$f")" = "$verified" ] && continue
    case " $keep " in *" $f "*) ;; *) rm -f "$f" "$f.mac"; log "Retención: eliminado $(basename "$f") de $dir" ;; esac
  done
}

maybe_restore_test() {
  [ "$(age_hours last-restore-test)" -ge $(( RESTORE_EVERY_DAYS * 24 )) ] || [ "$RESTORE_ONLY" = 1 ] || return 0
  local latest; latest="$(ls -1 "$DEST/archive"/radarrisas-"$PROJECT_REF"-*.tar.p7m 2>/dev/null | sort | tail -1)"
  [ -n "$latest" ] || return 0
  log "Restauración de prueba aislada de $(basename "$latest")"
  if "$HERE/restore-test.sh" "$CONFIG" "$latest" >> "$LOG" 2>&1; then
    date -u +%s > "$DEST/state/last-restore-test"
    basename "$latest" > "$DEST/state/last-verified"
    log "Restauración de prueba correcta: $(basename "$latest") queda protegido en la retención"
  else
    fail "La restauración de prueba falló (ver $LOG)"
  fi
}

# --- Comprobación horaria (sin red ni Docker si el respaldo está al día) ---
AGE="$(age_hours last-success)"
if [ "$RESTORE_ONLY" = 0 ] && [ "$FORCE" = 0 ] && [ "$AGE" -lt "$MAX_AGE_HOURS" ]; then
  sync_offsite
  exit 0   # al día: nada más que hacer
fi
if [ "$AGE" -ge "$ALERT_HOURS" ] && [ "$AGE" -lt 9999 ]; then
  notify "Sin respaldo correcto desde hace $AGE h"; ping_hc fail
fi
docker info >/dev/null 2>&1 || { log "Docker no disponible: respaldo pendiente, se reintenta en la próxima hora"; exit 75; }
if [ "$RESTORE_ONLY" = 1 ]; then maybe_restore_test; exit 0; fi
[ "$AGE" -ge 9999 ] || log "Último respaldo correcto hace $AGE h"
run_backup
maybe_restore_test
ping_hc
