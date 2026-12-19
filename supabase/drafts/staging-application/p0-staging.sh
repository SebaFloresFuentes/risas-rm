#!/bin/bash
# PROCEDIMIENTO P0 DE STAGING (PREPARADO, NO EJECUTADO). Lo ejecuta el propietario fase a fase, con autorización expresa POR FASE.
#   Solo lectura:  bash p0-staging.sh <preflight|eligible|a3-observe> <HASH_COMMIT>
#   Escritura:     P0_AUTORIZADO=si-autorizado-por-el-propietario bash p0-staging.sh <a1|a2a|a2b|a3|lock|register|revert-a2> <HASH_COMMIT>
#   a2b y a3 exigen además  P0_ELEGIBLES_N=<n> P0_ELEGIBLES_MD5=<md5>  (valores de la fase «eligible» revisados por el propietario).
# Fail-closed: máquina de estados S0..S4 (compuerta por fase); ante cualquier desviación se detiene ANTES de escribir; nunca reintenta;
# nunca usa `supabase db push`. Una fase repetida o fuera de orden se rechaza por su estado.
set -euo pipefail
set +x
umask 077
FASE="${1:?fase}"; EXPECTED_COMMIT="${2:?hash del commit de local/integracion-conjunta}"
source /Users/sebastianfloresfuentes/RadarRisas-backups/staging/d5-scripts/common.sh   # PROJECT, REPO, ca_ok, expect, load_password, remote
WT="${P0_WT:-/Users/sebastianfloresfuentes/Desktop/risas-rm-integracion-conjunta}"
SRC=supabase/drafts/staging-application
case "$FASE" in preflight|eligible|a3-observe) ESCRIBE=0;; a1|a2a|a2b|a3|lock|register|revert-a2) ESCRIBE=1;; *) echo "Fase desconocida"; exit 1;; esac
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
shasum -a 256 "$WORK"/*.sql "$WORK"/p0-lib.sh > "$WORK/sha256-sql.txt"
source "$WORK/p0-lib.sh"
load_password
v() { grep "^$1|" "$2" | head -1 | cut -d'|' -f2-; }
pre() { remote -f /work/p0-preflight.sql > "$WORK/$1"; }
pre preflight-before.txt
# 3. Estado base común: motor, versiones y D5-sync esperados
for line in 'engine|MANUAL|false|{}|rev54' 'migration_present|202612200002|false' 'migration_present|202612070003|true' 'migration_present|20261213013840|true'; do
  if [ "$FASE" = register ] && [ "$line" = 'migration_present|202612200002|false' ]; then continue; fi
  expect "$line" "$WORK/preflight-before.txt"
done
grep -qE '^d5sync_fingerprint\|36\|3d60a6666e5efcdedecae3124b07c65e$' "$WORK/preflight-before.txt" || { echo "Las 36 huellas de D5-sync/E0.2 NO coinciden: DETENER"; exit 1; }
[ "$(v role "$WORK/preflight-before.txt")" = "postgres|super=false|dbcreate=true" ] || { echo "Rol inesperado: DETENER"; exit 1; }
ST=$(archive_state "$(cat "$WORK/preflight-before.txt")")
echo "Línea base verificada ($FASE). Estado del archivado: $ST. Evidencia: $WORK"
case "$FASE" in preflight|eligible) ;; *) phase_gate "$FASE" "$ST" || exit 1;; esac
snap() { for k in fp_events_editorial fp_candidates fp_identity_links fp_identity_syncs fp_decisions fp_config fp_config_history; do echo "$k=$(v $k "$1")"; done; }
same_editorial() { [ "$(snap "$WORK/preflight-before.txt")" = "$(snap "$WORK/$1")" ] || { echo "CAMBIÓ contenido editorial/identidad/decisiones/configuración: DETENER"; exit 1; }; }
register() { remote -v "ver=$1" -v "nm=$2" -f /work/p0-register-version.sql; }
need_eleg() {
  [ -n "${P0_ELEGIBLES_N:-}" ] && [ -n "${P0_ELEGIBLES_MD5:-}" ] || { echo "Falta P0_ELEGIBLES_N / P0_ELEGIBLES_MD5 (de la fase eligible revisada)"; exit 1; }
  [ "$P0_ELEGIBLES_N" = "$(v archive_eligible_now "$WORK/preflight-before.txt")" ] && [ "$P0_ELEGIBLES_MD5" = "$(v archive_eligible_md5 "$WORK/preflight-before.txt")" ] \
    || { echo "La elegibilidad actual ($(v archive_eligible_now "$WORK/preflight-before.txt")) difiere de la revisada ($P0_ELEGIBLES_N): repetir «eligible» y revisar. No se escribe nada."; exit 1; }
}
case "$FASE" in
  preflight) cat "$WORK/preflight-before.txt";;
  eligible)
    remote -f /work/p0-eligible-events.sql | tee "$WORK/eligible.txt"
    echo "Para A2b/A3 use: P0_ELEGIBLES_N=$(v archive_eligible_now "$WORK/preflight-before.txt") P0_ELEGIBLES_MD5=$(v archive_eligible_md5 "$WORK/preflight-before.txt")";;
  a1)
    expect 'pg_cron_available|1.6.4' "$WORK/preflight-before.txt"
    remote -f /work/p0-pgcron-enable.sql > "$WORK/apply.txt" 2>&1 || { echo "FALLÓ A1 (transacción abortada). NO reintentar: ver $WORK/apply.txt"; exit 1; }
    pre preflight-after.txt; [ "$(archive_state "$(cat "$WORK/preflight-after.txt")")" = S1 ] || { echo "Tras A1 el estado no es S1: DETENER"; exit 1; }
    same_editorial preflight-after.txt; echo "A1 OK: estado S1.";;
  a2a)
    # Guardias + migración + pausa + validación + REGISTRO en UNA transacción: aplicada ⇔ registrada ⇔ job inactivo. Si falla, nada se confirma.
    build_a2a "$WORK/202612190001_archive_finished_cron.sql" "$WORK" > "$WORK/a2a.sql" || exit 1
    shasum -a 256 "$WORK/a2a.sql" >> "$WORK/sha256-sql.txt"
    remote -f /work/a2a.sql > "$WORK/apply.txt" 2>&1 || { echo "FALLÓ A2a (transacción abortada: sin job, sin objetos, sin registro). NO reintentar sin diagnóstico: ver $WORK/apply.txt"; exit 1; }
    pre preflight-after.txt; [ "$(archive_state "$(cat "$WORK/preflight-after.txt")")" = S2 ] || { echo "Tras A2a el estado no es S2: DETENER (ver revert-a2)"; exit 1; }
    [ "$(v fp_events_archive_state "$WORK/preflight-before.txt")" = "$(v fp_events_archive_state "$WORK/preflight-after.txt")" ] || { echo "A2a cambió el estado de archivado: DETENER"; exit 1; }
    same_editorial preflight-after.txt
    echo "A2a OK: migración registrada y job INACTIVO (S2). Siguiente: revisar «eligible» y, con autorización, a2b.";;
  a2b)
    need_eleg
    remote -v "expected_n=$P0_ELEGIBLES_N" -v "expected_md5=$P0_ELEGIBLES_MD5" -f /work/p0-a2b-run.sql > "$WORK/a2b.txt" 2>&1 || { echo "A2b abortada (transacción revertida: sin archivados, sin marca; sigue S2). Ver $WORK/a2b.txt"; exit 1; }
    pre preflight-after.txt; [ "$(archive_state "$(cat "$WORK/preflight-after.txt")")" = S3 ] || { echo "Tras A2b el estado no es S3: DETENER"; exit 1; }
    same_editorial preflight-after.txt; expect 'archive_eligible_now|0' "$WORK/preflight-after.txt"
    echo "A2b OK: $(grep '^a2b|archivados|' "$WORK/a2b.txt") (ids en $WORK/a2b.txt). Estado S3. El job sigue INACTIVO; A3 requiere su propia autorización.";;
  a3)
    need_eleg
    remote -v "expected_n=$P0_ELEGIBLES_N" -v "expected_md5=$P0_ELEGIBLES_MD5" -f /work/p0-a3-activate.sql > "$WORK/a3.txt" 2>&1 || { echo "A3 abortada (sin activar; sigue S3). Ver $WORK/a3.txt"; exit 1; }
    [ "$(job_state "$(cat "$WORK/a3.txt")")" = active ] || { echo "El job no quedó activo o su estado es inválido: DETENER"; exit 1; }
    pre preflight-after.txt; [ "$(archive_state "$(cat "$WORK/preflight-after.txt")")" = S4 ] || { echo "Tras A3 el estado no es S4: DETENER"; exit 1; }
    same_editorial preflight-after.txt
    echo "A3 OK: job activo (S4). Observe la primera ejecución programada con la fase a3-observe (≤ 15 min).";;
  a3-observe)
    D=""; for d in $(ls -dt "$HOME"/RadarRisas-backups/staging/p0-a3-20* 2>/dev/null); do [ -f "$d/preflight-after.txt" ] && grep -q '^a3|activado|' "$d/a3.txt" 2>/dev/null && { D="$d"; break; }; done
    [ -n "$D" ] || { echo "No hay evidencia de una fase a3 completada"; exit 1; }
    [ "$(snap "$D/preflight-after.txt")" = "$(snap "$WORK/preflight-before.txt")" ] || { echo "CAMBIÓ contenido editorial desde A3: DETENER"; exit 1; }
    RUNS=$(printf '%s' "$(grep '^archive_probe|' "$WORK/preflight-before.txt")" | tr '|' '\n' | grep '^runs_ok=' | cut -d= -f2)
    case "$RUNS" in ''|na|0) echo "Aún no hay ejecuciones correctas del job: repita a3-observe más tarde (≤ 15 min tras A3)."; exit 2;; esac
    echo "Observación OK: $RUNS ejecuciones correctas; contenido editorial intacto; elegibles ahora: $(v archive_eligible_now "$WORK/preflight-before.txt").";;
  lock)
    RUNS=$(printf '%s' "$(grep '^archive_probe|' "$WORK/preflight-before.txt")" | tr '|' '\n' | grep '^runs_ok=' | cut -d= -f2)
    case "$RUNS" in ''|na|0) echo "El job de archivado no tiene ejecuciones correctas observadas: no se aplica el cerrojo"; exit 1;; esac
    expect 'lock_table_present|false' "$WORK/preflight-before.txt"; expect 'migration_present|202612200001|false' "$WORK/preflight-before.txt"; expect 'migration_present|202612190001|true' "$WORK/preflight-before.txt"
    remote -f /work/202612200001_engine_lock_v1.sql > "$WORK/apply.txt" 2>&1 || { echo "FALLÓ 202612200001 (transacción abortada). NO reintentar: ver $WORK/apply.txt"; exit 1; }
    pre preflight-after.txt; expect 'lock_table_present|true' "$WORK/preflight-after.txt"; same_editorial preflight-after.txt
    remote -f /work/p0-catalogue-check.sql > "$WORK/catalogue-after-lock.txt"
    grep -qx 'catalogue_ok|true' "$WORK/catalogue-after-lock.txt" || { echo "Catálogo NO válido tras el cerrojo (ver $WORK/catalogue-after-lock.txt): NO se registra la versión. DETENER"; exit 1; }
    register 202612200001 engine_lock_v1
    echo "Cerrojo aplicado y registrado. Ejecute AHORA la comprobación obligatoria: npm run check:engine-lock.";;
  register)
    expect 'migration_present|202612200001|true' "$WORK/preflight-before.txt"
    remote -f /work/register-history.sql > "$WORK/register.txt" 2>&1 || { echo "Registro abortado (sin cambios). Ver $WORK/register.txt"; exit 1; }
    pre preflight-after.txt; expect 'migration_present|202612200002|true' "$WORK/preflight-after.txt"; same_editorial preflight-after.txt
    [ "$(v fp_schema_migrations "$WORK/preflight-after.txt" | cut -d'|' -f1)" = "56" ] || { echo "Se esperaban 56 filas en schema_migrations"; exit 1; };;
  revert-a2)
    remote -f /work/p0-a2-revert.sql > "$WORK/revert.txt" 2>&1 || { echo "Reversión abortada (transacción revertida). Ver $WORK/revert.txt"; exit 1; }
    pre preflight-after.txt; [ "$(archive_state "$(cat "$WORK/preflight-after.txt")")" = S1 ] || { echo "Tras la reversión el estado no es S1: DETENER"; exit 1; }
    same_editorial preflight-after.txt
    echo "Reversión OK: estado S1. Los eventos ya archivados NO se desarchivan (lista en la evidencia de a2b).";;
esac
echo "Fase $FASE terminada. Evidencia protegida (0700): $WORK"
