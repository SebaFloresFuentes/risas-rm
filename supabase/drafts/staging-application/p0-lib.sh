#!/bin/bash
# Funciones puras del procedimiento P0 (sin red ni escritura). Probadas en scripts/test-staging-procedure-local.mjs.

# job_state <salida>: imprime EXACTAMENTE una de: paused | active | invalid. Exige una única línea
# archive_job|<id>|*/15 * * * *|active=<true|false>|SELECT private.radarrisas_archive_finished_v1();
job_state() {
  local out="$1" lines n
  lines=$(printf '%s\n' "$out" | grep -E '^archive_job\|' || true)
  n=$(printf '%s' "$lines" | grep -c . || true)
  if [ "$n" != 1 ]; then echo invalid; return 0; fi
  if ! printf '%s\n' "$lines" | grep -qxF -e "$(printf '%s' "$lines" | cut -d'|' -f1,2)|*/15 * * * *|$(printf '%s' "$lines" | cut -d'|' -f4)|SELECT private.radarrisas_archive_finished_v1();"; then echo invalid; return 0; fi
  case "$(printf '%s' "$lines" | cut -d'|' -f4)" in
    active=false) echo paused;;
    active=true) echo active;;
    *) echo invalid;;
  esac
}

# archive_state <salida del preflight>: S0 | S1 | S2 | S3 | S4 | PREMATURE | INCONSISTENT
#  S0 sin pg_cron · S1 pg_cron sin jobs ni migración (tras A1) · S2 A2a hecha (migración registrada, job único INACTIVO, sin marca)
#  S3 A2b validada (marca) con job inactivo · S4 A3 hecha (job activo con marca)
#  PREMATURE = job activo SIN marca de A2b · INCONSISTENT = cualquier otra combinación (p. ej. migración aplicada pero no registrada)
archive_state() {
  local out="$1" p cron jobs named reg fn marker js
  p=$(printf '%s\n' "$out" | grep -E '^archive_probe\|' | head -1)
  [ -n "$p" ] || { echo INCONSISTENT; return 0; }
  pf() { printf '%s' "$p" | tr '|' '\n' | grep -E "^$1=" | head -1 | cut -d= -f2-; }
  cron=$(pf cron); jobs=$(pf jobs); named=$(pf named); reg=$(pf registered); fn=$(pf fn); marker=$(pf marker)
  js=$(job_state "$out")
  if [ "$cron" = no ] && [ "$jobs" = na ] && [ "$reg" = false ] && [ "$fn" = false ] && [ "$marker" = false ]; then echo S0; return 0; fi
  if [ "$cron" != no ] && [ "$jobs" = 0 ] && [ "$named" = 0 ] && [ "$reg" = false ] && [ "$fn" = false ] && [ "$marker" = false ]; then echo S1; return 0; fi
  if [ "$cron" != no ] && [ "$jobs" = 1 ] && [ "$named" = 1 ] && [ "$reg" = true ] && [ "$fn" = true ]; then
    if [ "$js" = paused ] && [ "$marker" = false ]; then echo S2; return 0; fi
    if [ "$js" = paused ] && [ "$marker" = true ]; then echo S3; return 0; fi
    if [ "$js" = active ] && [ "$marker" = true ]; then echo S4; return 0; fi
    if [ "$js" = active ] && [ "$marker" = false ]; then echo PREMATURE; return 0; fi
  fi
  echo INCONSISTENT
}

# phase_gate <fase> <estado>: devuelve 0 si la fase puede ejecutarse en ese estado; 1 en caso contrario (con motivo en stderr).
phase_gate() {
  local fase="$1" st="$2" need
  case "$fase" in
    a1) need="S0";; a2a) need="S1";; a2b) need="S2";; a3) need="S3";; a3-observe) need="S4";;
    lock|register) need="S4";; revert-a2) need="S2 S3 S4 PREMATURE";;
    *) echo "fase sin compuerta: $fase" >&2; return 1;;
  esac
  case " $need " in *" $st "*) return 0;; esac
  echo "COMPUERTA: la fase $fase exige el estado $need y el estado actual es $st (S0 sin pg_cron, S1 tras A1, S2 tras A2a, S3 tras A2b, S4 tras A3; PREMATURE/INCONSISTENT requieren diagnóstico)" >&2
  return 1
}

# Alcance del respaldo lógico de staging (contrato compartido por p0-backup.sh, p0-backup-verify.sh y p0-backup-rehearse.sh).
# Se respaldan los esquemas que tocan las migraciones P0. auth.users NO se vuelca (hashes de contraseña): solo sus ids, para
# poder restaurar las claves foráneas en un ensayo; los roles se documentan sin contraseñas.
P0_DUMP_ARGS=(-Fc --no-owner -n public -n private -n supabase_migrations)
# Líneas del preflight que deben coincidir entre el estado vivo y la copia restaurada (excluye las que dependen de la hora).
p0_comparable() { grep -E '^(engine|fp_|d5sync_fingerprint|migration_present)' "$1" | sort; }

# build_a2a <migración> <directorio de SQL>: imprime el SQL transaccional de A2a (guardias + migración + pausa + validación + registro).
# La migración debe tener exactamente un «begin;» y terminar en un único «commit;»; ambos se conservan como delimitadores.
build_a2a() {
  local mig="$1" d="$2"
  [ "$(grep -cx 'begin;' "$mig")" = 1 ] && [ "$(grep -cx 'commit;' "$mig")" = 1 ] && [ "$(tail -n 1 "$mig")" = "commit;" ] || { echo "La migración no tiene un único begin;/commit; final" >&2; return 1; }
  awk -v pre="$d/p0-a2a-pre.sql" 'BEGIN{done=0} {print} /^begin;$/ && !done {while ((getline l < pre) > 0) print l; print "create temp table p0_snap_a on commit drop as"; while ((getline q < "'"$d"'/p0-snap-query.sql") > 0) print q; print ";"; done=1}' "$mig" | sed '$d'
  cat "$d/p0-a2a-post.sql"; echo "commit;"
}
