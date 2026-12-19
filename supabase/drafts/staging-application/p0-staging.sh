#!/bin/bash
# PROCEDIMIENTO P0 DE STAGING (PREPARADO, NO EJECUTADO). Lo ejecuta el propietario fase a fase, con autorización expresa por fase.
#   Solo lectura:  bash p0-staging.sh <preflight|eligible> <HASH_COMMIT>
#   Escritura:     P0_AUTORIZADO=si-autorizado-por-el-propietario bash p0-staging.sh <pgcron|archive|archive-activate|lock|register> <HASH_COMMIT>
# Fail-closed: ante cualquier desviación se detiene ANTES de escribir; nunca reintenta; nunca usa `supabase db push`.
set -euo pipefail
set +x
umask 077
FASE="${1:?fase}"; EXPECTED_COMMIT="${2:?hash del commit de local/integracion-conjunta}"
source /Users/sebastianfloresfuentes/RadarRisas-backups/staging/d5-scripts/common.sh   # PROJECT, REPO, ca_ok, expect, load_password, remote
WT=/Users/sebastianfloresfuentes/Desktop/risas-rm-integracion-conjunta
SRC=supabase/drafts/staging-application
case "$FASE" in preflight|eligible) ESCRIBE=0;; pgcron|archive|archive-activate|lock|register) ESCRIBE=1;; *) echo "Fase desconocida"; exit 1;; esac
[ "$PROJECT" = "stckxqupsgcaifpwpshv" ] || { echo "PROJECT inesperado"; exit 1; }
if [ "$ESCRIBE" = 1 ]; then [ "${P0_AUTORIZADO:-}" = "si-autorizado-por-el-propietario" ] || { echo "Sin autorización expresa (P0_AUTORIZADO). No se hace nada."; exit 1; }; fi
# 1. El código aplicado es exactamente el commit revisado, con el árbol limpio
EXP_FULL=$(git -C "$WT" rev-parse --verify --quiet "${EXPECTED_COMMIT}^{commit}") || { echo "Hash no reconocido"; exit 1; }
[ ${#EXPECTED_COMMIT} -ge 7 ] || { echo "Hash demasiado corto"; exit 1; }
[ "$(git -C "$WT" rev-parse HEAD)" = "$EXP_FULL" ] || { echo "HEAD de $WT no es el commit esperado"; exit 1; }
[ "$(git -C "$WT" branch --show-current)" = "local/integracion-conjunta" ] || { echo "Rama inesperada"; exit 1; }
[ -z "$(git -C "$WT" status --porcelain)" ] || { echo "El worktree tiene cambios sin confirmar"; exit 1; }
# 2. Ningún flujo de staging en curso (solo escritura)
if [ "$ESCRIBE" = 1 ]; then
  command -v gh >/dev/null || { echo "gh no disponible: confirme MANUALMENTE que no hay flujos [staging] en curso"; exit 1; }
  RUNNING=$(cd "$REPO" && gh run list --status in_progress --json name -q '.[].name' 2>/dev/null | grep -c '^\[staging\]' || true)
  QUEUED=$(cd "$REPO" && gh run list --status queued --json name -q '.[].name' 2>/dev/null | grep -c '^\[staging\]' || true)
  [ "${RUNNING:-0}" = 0 ] && [ "${QUEUED:-0}" = 0 ] || { echo "Hay flujos [staging] en curso o en cola"; exit 1; }
fi
CA_SRC="$HOME/RadarRisas-backups/staging/c3-v1-20261206-160821/supabase-ca.crt"; ca_ok "$CA_SRC"
WORK="$HOME/RadarRisas-backups/staging/p0-$FASE-$(date +%Y%m%d-%H%M%S)"; mkdir -p "$WORK"; chmod 700 "$WORK"
cp "$CA_SRC" "$WORK/supabase-ca.crt"
cp "$WT/$SRC"/*.sql "$WT/$SRC"/p0-lib.sh "$WT/supabase/migrations/202612190001_archive_finished_cron.sql" "$WT/supabase/migrations/202612200001_engine_lock_v1.sql" \
   "$WT/supabase/drafts/d5-identity-sync/reconcile/register-history.sql" "$WT/supabase/drafts/d5-identity-sync/reconcile/fingerprint.sql" "$WORK/"
shasum -a 256 "$WORK"/*.sql > "$WORK/sha256-sql.txt"
load_password
source "$WT/$SRC/p0-lib.sh"
v() { grep "^$1|" "$2" | head -1 | cut -d'|' -f2-; }
pre() { remote -f /work/p0-preflight.sql > "$WORK/$1"; }
pre preflight-before.txt
# 3. Estado base común (cualquier fase): motor, versiones y D5-sync esperados
for line in 'engine|MANUAL|false|{}|rev54' 'migration_present|202612200002|false' 'migration_present|202612070003|true' 'migration_present|20261213013840|true'; do expect "$line" "$WORK/preflight-before.txt"; done
grep -qE '^d5sync_fingerprint\|36\|3d60a6666e5efcdedecae3124b07c65e$' "$WORK/preflight-before.txt" || { echo "Las 36 huellas de D5-sync/E0.2 NO coinciden: DETENER"; exit 1; }
[ "$(v role "$WORK/preflight-before.txt")" = "postgres|super=false|dbcreate=true" ] || { echo "Rol inesperado: DETENER"; exit 1; }
echo "Línea base verificada ($FASE). Evidencia: $WORK"
snap() { for k in fp_events_editorial fp_candidates fp_identity_links fp_identity_syncs fp_decisions fp_config fp_config_history; do echo "$k=$(v $k "$1")"; done; }
same_editorial() { [ "$(snap "$WORK/preflight-before.txt")" = "$(snap "$WORK/$1")" ] || { echo "CAMBIÓ contenido editorial/identidad/decisiones/configuración: DETENER"; exit 1; }; }
register() { remote -v "ver=$1" -v "nm=$2" -f /work/p0-register-version.sql; }
case "$FASE" in
  preflight) cat "$WORK/preflight-before.txt";;
  eligible) remote -f /work/p0-eligible-events.sql | tee "$WORK/eligible.txt";;
  pgcron)
    expect 'pg_cron_installed|no' "$WORK/preflight-before.txt"; expect 'cron_schema|false' "$WORK/preflight-before.txt"; expect 'pg_cron_available|1.6.4' "$WORK/preflight-before.txt"
    remote -f /work/p0-pgcron-enable.sql > "$WORK/apply.txt" 2>&1 || { echo "FALLÓ la habilitación (transacción abortada). NO reintentar: ver $WORK/apply.txt"; exit 1; }
    pre preflight-after.txt; expect 'cron_jobs|0' "$WORK/preflight-after.txt"; expect 'cron_schema|true' "$WORK/preflight-after.txt"; same_editorial preflight-after.txt;;
  archive)
    grep -q '^pg_cron_installed|1.6.4$' "$WORK/preflight-before.txt" || { echo "pg_cron no está instalada (fase pgcron primero)"; exit 1; }
    expect 'cron_jobs|0' "$WORK/preflight-before.txt"; expect 'migration_present|202612190001|false' "$WORK/preflight-before.txt"
    EXPECTED_N=$(v archive_eligible_now "$WORK/preflight-before.txt"); remote -f /work/p0-eligible-events.sql > "$WORK/eligible-before.txt"
    echo "Elegibles para el primer ciclo: $EXPECTED_N (lista en $WORK/eligible-before.txt)"
    # Creación y pausa del job en UNA misma transacción: el job se confirma ya inactivo (sin ejecución prematura).
    [ "$(grep -cx 'commit;' "$WORK/202612190001_archive_finished_cron.sql")" = 1 ] && [ "$(tail -n 1 "$WORK/202612190001_archive_finished_cron.sql")" = "commit;" ] || { echo "La migración no termina en un único commit;: DETENER"; exit 1; }
    { sed '$d' "$WORK/202612190001_archive_finished_cron.sql"; cat "$WORK/p0-archive-pause.sql"; echo "commit;"; } > "$WORK/apply-paused.sql"
    shasum -a 256 "$WORK/apply-paused.sql" >> "$WORK/sha256-sql.txt"
    remote -f /work/apply-paused.sql > "$WORK/apply.txt" 2>&1 || { echo "FALLÓ 202612190001 (transacción abortada, sin job creado). NO reintentar: ver $WORK/apply.txt"; exit 1; }
    [ "$(job_state "$(cat "$WORK/apply.txt")")" = paused ] || { echo "El job no quedó en pausa o su estado es inválido: DETENER (revisar cron.job)"; exit 1; }
    pre preflight-after-apply.txt; expect 'cron_jobs|1' "$WORK/preflight-after-apply.txt"
    [ "$(v fp_events_archive_state "$WORK/preflight-before.txt")" = "$(v fp_events_archive_state "$WORK/preflight-after-apply.txt")" ] || { echo "Aplicar la migración cambió el estado de archivado: DETENER"; exit 1; }
    same_editorial preflight-after-apply.txt
    NOW_N=$(v archive_eligible_now "$WORK/preflight-after-apply.txt"); [ "$NOW_N" = "$EXPECTED_N" ] || { echo "El conjunto elegible cambió ($EXPECTED_N → $NOW_N): reevaluar. Job en pausa."; exit 1; }
    remote -v "expected=$EXPECTED_N" -f /work/p0-archive-first-run.sql > "$WORK/first-run.txt" 2>&1 || { echo "Primer ciclo abortado (sin cambios). Job en pausa. Ver $WORK/first-run.txt"; exit 1; }
    pre preflight-after-first-run.txt; same_editorial preflight-after-first-run.txt
    expect 'archive_eligible_now|0' "$WORK/preflight-after-first-run.txt"
    register 202612190001 archive_finished_cron
    echo "Primer ciclo OK ($EXPECTED_N archivados). El job sigue EN PAUSA: revise y ejecute la fase archive-activate.";;
  archive-activate)
    expect 'migration_present|202612190001|true' "$WORK/preflight-before.txt"; expect 'cron_jobs|1' "$WORK/preflight-before.txt"
    remote -f /work/p0-archive-activate.sql > "$WORK/activate.txt"; cat "$WORK/activate.txt"
    [ "$(job_state "$(cat "$WORK/activate.txt")")" = active ] || { echo "El job no quedó activo o su estado es inválido: DETENER"; exit 1; };;
  lock)
    expect 'lock_table_present|false' "$WORK/preflight-before.txt"; expect 'migration_present|202612200001|false' "$WORK/preflight-before.txt"; expect 'migration_present|202612190001|true' "$WORK/preflight-before.txt"
    remote -f /work/202612200001_engine_lock_v1.sql > "$WORK/apply.txt" 2>&1 || { echo "FALLÓ 202612200001 (transacción abortada). NO reintentar: ver $WORK/apply.txt"; exit 1; }
    pre preflight-after.txt; expect 'lock_table_present|true' "$WORK/preflight-after.txt"; same_editorial preflight-after.txt
    remote -f /work/p0-catalogue-check.sql > "$WORK/catalogue-after-lock.txt"
    grep -qx 'catalogue_ok|true' "$WORK/catalogue-after-lock.txt" || { echo "Catálogo NO válido tras el cerrojo (ver $WORK/catalogue-after-lock.txt): NO se registra la versión. DETENER"; exit 1; }
    register 202612200001 engine_lock_v1
    echo "Cerrojo aplicado. Ejecute AHORA la comprobación obligatoria: npm run check:engine-lock (credenciales técnicas de staging).";;
  register)
    expect 'migration_present|202612190001|true' "$WORK/preflight-before.txt"; expect 'migration_present|202612200001|true' "$WORK/preflight-before.txt"
    remote -f /work/register-history.sql > "$WORK/register.txt" 2>&1 || { echo "Registro abortado (sin cambios). Ver $WORK/register.txt"; exit 1; }
    pre preflight-after.txt; expect 'migration_present|202612200002|true' "$WORK/preflight-after.txt"; same_editorial preflight-after.txt
    [ "$(v fp_schema_migrations "$WORK/preflight-after.txt" | cut -d'|' -f1)" = "56" ] || { echo "Se esperaban 56 filas en schema_migrations"; exit 1; };;
esac
echo "Fase $FASE terminada. Evidencia protegida (0700): $WORK"
