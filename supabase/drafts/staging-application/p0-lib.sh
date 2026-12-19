#!/bin/bash
# Funciones puras del procedimiento P0 (sin red ni escritura). Probadas en scripts/test-staging-procedure-local.mjs.
# job_state <salida>: imprime EXACTAMENTE una de las palabras  paused | active | invalid.
# Exige una única línea archive_job|<id>|<cron>|active=<true|false>|<comando> con el cronograma y comando esperados.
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

# Alcance del respaldo lógico de staging (contrato compartido por p0-backup.sh, p0-backup-verify.sh y p0-backup-rehearse.sh).
# Se respaldan los esquemas que tocan las migraciones P0. auth.users NO se vuelca (hashes de contraseña): solo sus ids, para
# poder restaurar las claves foráneas en un ensayo; los roles se documentan sin contraseñas.
P0_DUMP_ARGS=(-Fc --no-owner -n public -n private -n supabase_migrations)
# Líneas del preflight que deben coincidir entre el estado vivo y la copia restaurada (excluye las que dependen de la hora).
p0_comparable() { grep -E '^(engine|fp_|d5sync_fingerprint|migration_present)' "$1" | sort; }
