#!/bin/bash
# SIMULACIÓN REVERTIDA DE ARCHIVADO EN STAGING (PREPARADA, NO EJECUTADA). Lo ejecuta el propietario, con autorización expresa.
#   Solo lectura:  bash p0-archive-sim.sh plan <HASH_COMMIT> <SHA256_plan> <SHA256_run>
#   Simulación:    P0_SIM_AUTORIZADO=si-autorizado-por-el-propietario P0_SIM_REF=<ref> P0_SIM_N=<n> P0_SIM_MD5=<md5> \
#                  bash p0-archive-sim.sh run <HASH_COMMIT> <SHA256_plan> <SHA256_run>
# «run» ejecuta la función real de archivado dentro de UNA transacción que NO puede confirmarse (ver p0-archive-sim-run.sql) y
# compara las huellas protegidas antes/después con lecturas independientes. Se ejecuta UNA sola vez (marca local) y nunca reintenta.
set -euo pipefail
set +x
umask 077
FASE="${1:?fase (plan|run)}"; EXPECTED_COMMIT="${2:?hash del commit de local/integracion-conjunta}"; SHA_PLAN="${3:?sha256 de p0-archive-sim-plan.sql}"; SHA_RUN="${4:?sha256 de p0-archive-sim-run.sql}"
source /Users/sebastianfloresfuentes/RadarRisas-backups/staging/d5-scripts/common.sh   # PROJECT, REPO, ca_ok, expect, load_password, remote
WT="${P0_WT:-/Users/sebastianfloresfuentes/Desktop/risas-rm-integracion-conjunta}"
SRC=supabase/drafts/staging-application
case "$FASE" in plan|run) ;; *) echo "Fase desconocida"; exit 1;; esac
[ "$PROJECT" = "stckxqupsgcaifpwpshv" ] || { echo "PROJECT inesperado"; exit 1; }
if [ "$FASE" = run ]; then
  [ "${P0_SIM_AUTORIZADO:-}" = "si-autorizado-por-el-propietario" ] || { echo "Sin autorización expresa (P0_SIM_AUTORIZADO). No se hace nada."; exit 1; }
  [ -n "${P0_SIM_REF:-}" ] && [ -n "${P0_SIM_N:-}" ] && [ -n "${P0_SIM_MD5:-}" ] || { echo "Faltan P0_SIM_REF / P0_SIM_N / P0_SIM_MD5 (de la fase plan revisada)"; exit 1; }
  MARK="$HOME/RadarRisas-backups/staging/p0-archive-sim.DONE"; [ ! -e "$MARK" ] || { echo "La simulación ya se ejecutó una vez ($MARK): no se repite sin nueva autorización"; exit 1; }
fi
# 1. Código revisado: HEAD exacto (los archivos de la simulación pueden estar sin confirmar; se fijan por SHA-256) y sin otros cambios
EXP_FULL=$(git -C "$WT" rev-parse --verify --quiet "${EXPECTED_COMMIT}^{commit}") || { echo "Hash no reconocido"; exit 1; }
[ ${#EXPECTED_COMMIT} -ge 7 ] || { echo "Hash demasiado corto"; exit 1; }
[ "$(git -C "$WT" rev-parse HEAD)" = "$EXP_FULL" ] || { echo "HEAD de $WT no es el commit esperado"; exit 1; }
[ "$(git -C "$WT" branch --show-current)" = "local/integracion-conjunta" ] || { echo "Rama inesperada"; exit 1; }
EXTRA=$(git -C "$WT" status --porcelain | grep -vE "^\?\? $SRC/p0-archive-sim(-plan\.sql|-run\.sql|-lib\.sh|\.sh)$|^\?\? scripts/test-archive-sim-local\.mjs$|^\?\? docs/procedimiento-simulacion-archivado-staging\.md$" || true)
[ -z "$EXTRA" ] || { echo "El worktree tiene cambios ajenos a la simulación"; exit 1; }
[ "$(shasum -a 256 "$WT/$SRC/p0-archive-sim-plan.sql" | cut -d' ' -f1)" = "$SHA_PLAN" ] || { echo "SHA-256 de plan.sql distinto del revisado"; exit 1; }
[ "$(shasum -a 256 "$WT/$SRC/p0-archive-sim-run.sql" | cut -d' ' -f1)" = "$SHA_RUN" ] || { echo "SHA-256 de run.sql distinto del revisado"; exit 1; }
if grep -v '^[[:space:]]*--' "$WT/$SRC/p0-archive-sim-run.sql" | grep -qiE 'commit|savepoint|prepare[[:space:]]+transaction|^[[:space:]]*end;'; then echo "run.sql contiene una sentencia de confirmación: DETENER"; exit 1; fi
# 2. Ningún flujo de staging en curso (solo «run»)
if [ "$FASE" = run ]; then
  command -v gh >/dev/null || { echo "gh no disponible"; exit 1; }
  RUNNING=$(cd "$REPO" && gh run list --status in_progress --json name -q '.[].name' 2>/dev/null | grep -c '^\[staging\]' || true)
  QUEUED=$(cd "$REPO" && gh run list --status queued --json name -q '.[].name' 2>/dev/null | grep -c '^\[staging\]' || true)
  [ "${RUNNING:-0}" = 0 ] && [ "${QUEUED:-0}" = 0 ] || { echo "Hay flujos [staging] en curso o en cola"; exit 1; }
fi
CA_SRC="$HOME/RadarRisas-backups/staging/c3-v1-20261206-160821/supabase-ca.crt"; ca_ok "$CA_SRC"
WORK="$HOME/RadarRisas-backups/staging/p0-archive-sim-$FASE-$(date +%Y%m%d-%H%M%S)"; mkdir -p "$WORK"; chmod 700 "$WORK"
cp "$CA_SRC" "$WORK/supabase-ca.crt"
cp "$WT/$SRC"/p0-archive-sim-plan.sql "$WT/$SRC"/p0-archive-sim-run.sql "$WT/$SRC"/p0-archive-sim-lib.sh "$WT/$SRC"/p0-preflight.sql "$WT/$SRC"/p0-lib.sh "$WORK/"
source "$WORK/p0-lib.sh"; source "$WORK/p0-archive-sim-lib.sh"
load_password
v() { grep "^$1|" "$2" | head -1 | cut -d'|' -f2-; }
snap() { for k in fp_events_editorial fp_events_archive_state fp_candidates fp_identity_links fp_identity_syncs fp_decisions fp_config fp_config_history; do echo "$k=$(v $k "$1")"; done; }
remote -f /work/p0-preflight.sql > "$WORK/preflight-before.txt"
for line in 'engine|MANUAL|false|{}|rev54' 'migration_present|202612200002|true'; do expect "$line" "$WORK/preflight-before.txt"; done
[ "$(archive_state "$(cat "$WORK/preflight-before.txt")")" = S4 ] || { echo "El estado del archivado no es S4 (job activo con marca): DETENER"; exit 1; }
remote -f /work/p0-archive-sim-plan.sql > "$WORK/plan.txt" 2>&1 || { echo "El plan falló (solo lectura): ver $WORK/plan.txt"; exit 1; }
R=$(sim_plan_check "$(cat "$WORK/plan.txt")") || { echo "$R"; exit 1; }
REF=$(sim_plan_field "$(cat "$WORK/plan.txt")" ref_utc); N=$(sim_plan_field "$(cat "$WORK/plan.txt")" elegibles_a_ref); MD=$(sim_plan_field "$(cat "$WORK/plan.txt")" ids_md5)
if [ "$FASE" = plan ]; then
  cat "$WORK/plan.txt"
  echo "Para «run» use: P0_SIM_REF=$REF P0_SIM_N=$N P0_SIM_MD5=$MD  (válido solo si el plan sigue igual al ejecutar)"
  echo "Fase plan terminada (solo lectura, nada escrito). Evidencia protegida (0700): $WORK"; exit 0
fi
[ "$P0_SIM_REF" = "$REF" ] && [ "$P0_SIM_N" = "$N" ] && [ "$P0_SIM_MD5" = "$MD" ] || { echo "El plan actual ($REF, $N, $MD) difiere del revisado: repetir «plan». No se escribe nada."; exit 1; }
sim_window_ok "$(sed -n 's/.*minuto_ciclo=\([0-9]*\).*/\1/p' "$WORK/plan.txt" | head -1)" || { echo "Fuera de la ventana segura frente al cron (minuto del ciclo 2–12): reintente más tarde. No se escribe nada."; exit 1; }
touch "$MARK"   # una sola ejecución: se marca ANTES de lanzar la transacción
trap 'echo "INTERRUMPIDO durante la simulación: la transacción se deshace al cerrarse la conexión. NO reintente: verifique en solo lectura (fase plan) que las huellas no cambiaron. Evidencia: $WORK"; exit 130' INT TERM
set +e
remote -v "ref=$P0_SIM_REF" -v "expected_n=$P0_SIM_N" -v "expected_md5=$P0_SIM_MD5" -f /work/p0-archive-sim-run.sql > "$WORK/run.txt" 2>&1
RC=$?
set -e
echo "psql_exit=$RC" >> "$WORK/run.txt"
VERD=$(sim_verdict "$RC" "$(cat "$WORK/run.txt")" "$P0_SIM_N") || { echo "$VERD"; echo "Simulación NO satisfactoria. Verificando que no quedó nada escrito…"; }
remote -f /work/p0-preflight.sql > "$WORK/preflight-after.txt" || { echo "NO se pudo leer el estado posterior (conexión): verifique en solo lectura que las huellas no cambiaron. NO reintente la simulación. Evidencia: $WORK"; exit 1; }
[ "$(snap "$WORK/preflight-before.txt")" = "$(snap "$WORK/preflight-after.txt")" ] || { echo "CAMBIARON las huellas protegidas tras la simulación: DETENER e investigar (ver $WORK)"; exit 1; }
[ "$(archive_state "$(cat "$WORK/preflight-after.txt")")" = S4 ] || { echo "El estado del archivado cambió: DETENER"; exit 1; }
expect 'engine|MANUAL|false|{}|rev54' "$WORK/preflight-after.txt"
case "$VERD" in OK\|*) echo "Simulación OK (revertida; huellas idénticas antes/después): ${VERD#OK|}";; *) exit 1;; esac
echo "Fase run terminada. Evidencia protegida (0700): $WORK"
