#!/bin/bash
# PROCEDIMIENTO DE PRODUCCIÓN v1.0 (PREPARADO, NO EJECUTADO). Lo ejecuta el PROPIETARIO, fase a fase. Destino FIJO: producción jfvvawackvodlvhrcndl.
#   Solo lectura:  bash prod-phase.sh <preflight|backup|postcheck|delta-export|archive-evidence> <HASH_COMMIT>
#   Escritura:     P0_PROD_AUTORIZADO=si-autorizado-por-el-propietario:<fase>:<hash7> P0_PROD_RESPALDO=<dir> bash prod-phase.sh <fase> <HASH_COMMIT>
#     fases: apply-consolidada | apply-archivado | apply-cerrojo | apply-d5sync | apply-revocacion  y sus rollback-* (orden inverso)
#   apply-archivado exige además P0_ELEGIBLES_N y P0_ELEGIBLES_MD5 (valores de «archive_eligible» del preflight, revisados).
# Falla cerrada: se detiene ANTES de escribir ante cualquier desviación; nunca reintenta; nunca usa «supabase db push»; una fase ya ejecutada
# se rechaza por su marca y por el estado. Modo local (ensayo): P0_LOCAL_CONTAINER=<contenedor sin red>; no abre ninguna conexión remota.
set -euo pipefail
set +x
umask 077
FASE="${1:?fase}"; EXPECTED="${2:?hash del commit}"
HERE="$(cd "$(dirname "$0")" && pwd)"
WT="${P0_WT:-$(cd "$HERE/../../.." && pwd)}"
SRC=supabase/drafts/production-application
source "$HERE/prod-lib.sh"
[ "$PROD_PROJECT" = jfvvawackvodlvhrcndl ] || { echo "PROJECT inesperado"; exit 1; }
case "$FASE" in preflight|backup|postcheck|delta-export|delta-verify|archive-evidence) ESC=0;; apply-consolidada|apply-archivado|apply-cerrojo|apply-d5sync|apply-revocacion|rollback-revocacion|rollback-d5sync|rollback-cerrojo|rollback-archivado) ESC=1;; *) echo "Fase desconocida"; exit 1;; esac
LOCAL="${P0_LOCAL_CONTAINER:-}"
BK_ROOT="${P0_BACKUP_ROOT:-$HOME/RadarRisas-backups/production}"
# 1. Código: exactamente el commit revisado, árbol limpio, rama esperada
EXP_FULL=$(git -C "$WT" rev-parse --verify --quiet "${EXPECTED}^{commit}") || { echo "Hash no reconocido"; exit 1; }
[ ${#EXPECTED} -ge 7 ] || { echo "Hash demasiado corto"; exit 1; }
[ "$(git -C "$WT" rev-parse HEAD)" = "$EXP_FULL" ] || { echo "HEAD no es el commit esperado"; exit 1; }
[ -z "$(git -C "$WT" status --porcelain)" ] || { echo "El worktree tiene cambios sin confirmar"; exit 1; }
BR="$(git -C "$WT" branch --show-current)"; [ "$BR" = "${P0_PROD_BRANCH:-local/integracion-conjunta}" ] || { echo "Rama inesperada: $BR"; exit 1; }
# 2. Autorización de UNA fase y de UN commit
if [ "$ESC" = 1 ]; then prod_auth_ok "$FASE" "${EXPECTED:0:7}" "${P0_PROD_AUTORIZADO:-}" || { echo "Sin autorización expresa para $FASE y este commit. No se hace nada."; exit 1; }; fi
# 3. Integridad de las entradas (manifiesto revisado en el mismo commit)
(cd "$WT" && shasum -a 256 -c "$SRC/prod-sha256.txt" >/dev/null 2>&1) || { echo "Alguna entrada no coincide con $SRC/prod-sha256.txt"; exit 1; }
# 4. Destino
WORK="$(mktemp -d "${TMPDIR:-/tmp}/p0-prod-$FASE-XXXXXX")"; chmod 700 "$WORK"
EVID="$BK_ROOT/p0-prod-$FASE-$(date +%Y%m%d-%H%M%S)"; mkdir -p "$EVID"; chmod 700 "$EVID"
trap 'rm -rf "$WORK"' EXIT
if [ -n "$LOCAL" ]; then
  [ "$(docker inspect -f '{{.HostConfig.NetworkMode}}' "$LOCAL" 2>/dev/null)" = none ] || { echo "El contenedor local debe estar SIN RED"; exit 1; }
  psqlf() { docker exec -i "$LOCAL" psql -U postgres -X -qAt -v ON_ERROR_STOP=1 -f - < "$1"; }
  dumpdb() { docker exec "$LOCAL" pg_dump -U postgres -Fc -n public -n private -n auth -n supabase_migrations postgres; }
  dumproles() { docker exec "$LOCAL" pg_dumpall -U postgres --roles-only --no-role-passwords; }
else
  [[ "${PROD_POOLER_HOST:-}" =~ ^aws-[0-9]+-us-west-2\.pooler\.supabase\.com$ ]] || { echo "PROD_POOLER_HOST ausente o fuera del patrón del pooler de la región"; exit 1; }
  CA_SRC="${P0_CA:-$BK_ROOT/prod-copy-20261219T145453Z/supabase-ca.crt}"
  fp=$(openssl x509 -in "$CA_SRC" -noout -fingerprint -sha256 | cut -d= -f2 | tr -d ':' | tr 'A-F' 'a-f'); [ "$fp" = 807025ad50d4ed219d2c9c7d299c004f824eb00cf7f65afef607d07b72e6cafa ] || { echo "CA no reconocida"; exit 1; }
  cp "$CA_SRC" "$WORK/supabase-ca.crt"
  PGPASSWORD="$(security find-generic-password -s radarrisas-prod-db -w)"; [ -n "$PGPASSWORD" ] || { echo "Sin contraseña en el Llavero"; exit 1; }
  export PGPASSWORD PGCONNECT_TIMEOUT=10
  CONN="host=$PROD_POOLER_HOST port=5432 user=postgres.$PROD_PROJECT dbname=postgres sslmode=verify-full sslrootcert=/run/ca.crt"
  case "$CONN" in *"$STAGING_PROJECT"*) echo "Referencia de staging en la conexión de producción"; exit 1;; esac
  dk() { docker run --rm -i -e PGPASSWORD -e PGCONNECT_TIMEOUT -v "$WORK/supabase-ca.crt:/run/ca.crt:ro" postgres:17-alpine "$@"; }
  psqlf() { dk psql "$CONN" -X -qAt -v ON_ERROR_STOP=1 -f - < "$1"; }
  dumpdb() { dk pg_dump "$CONN" -Fc -n public -n private -n auth -n supabase_migrations; }
  dumproles() { dk pg_dumpall -d "$CONN" --roles-only --no-role-passwords; }
fi
# 5. Línea base (solo lectura) y confirmación del destino
psqlf "$WT/$SRC/prod-preflight.sql" > "$EVID/preflight-before.txt"
B="$(cat "$EVID/preflight-before.txt")"
[ "$(pf_get "$B" read_only)" = on ] || { echo "La transacción no es de solo lectura"; exit 1; }
if [ -z "$LOCAL" ]; then
  [ "$(pf_get "$B" migrations | cut -d'|' -f1)" -ge 6 ] 2>/dev/null || { echo "Registro de migraciones inesperado"; exit 1; }
fi
# Cabecera de evidencia (criterio f): proyecto, modo, commit (debe ser antecesor de HEAD al validar), fecha, hash de CONTENIDO del conjunto de migraciones y registro real.
MODO=produccion; [ -z "$LOCAL" ] || MODO=local
evid_header() {
  local h; h="$(node "$WT/scripts/check-production-promotion.mjs" --migration-set-hash)" || { echo "No se pudo calcular el hash del conjunto de migraciones" >&2; return 1; }
  printf 'evidencia|proyecto|%s\nevidencia|modo|%s\nevidencia|commit|%s\nevidencia|fecha|%s\nevidencia|migrationSetSha256|%s\nevidencia|procedureManifestSha256|%s\nevidencia|motor|%s\nmigraciones|%s\n' \
    "$PROD_PROJECT" "$MODO" "$EXP_FULL" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$h" "$(shasum -a 256 "$WT/$SRC/prod-sha256.txt" | cut -d' ' -f1)" "$(pf_get "$B" engine | cut -d'|' -f1-3)" "$(pf_get "$B" migrations_list)"
}
ST=$(prod_state "$B"); echo "estado|$ST|migraciones=$(pf_get "$B" migrations)|motor=$(pf_get "$B" engine)|evidencia=$EVID"
case "$FASE" in
  preflight) echo "preflight|ok"; exit 0;;
  backup)
    OUT="$BK_ROOT/prod-copy-$(date -u +%Y%m%dT%H%M%SZ)"; mkdir -p "$OUT"; chmod 700 "$OUT"
    dumpdb > "$OUT/production.dump"; dumproles > "$OUT/roles.sql"; printf '%s\n' "$B" | grep '^cron_job|' > "$OUT/cron-jobs.txt" || true
    [ -s "$OUT/cron-jobs.txt" ] || echo "cron_job|ninguno" > "$OUT/cron-jobs.txt"
    psqlf "$WT/$SRC/prod-preflight.sql" > "$OUT/preflight.txt"
    prod_fp_equal_strict "$B" "$(cat "$OUT/preflight.txt")" || { echo "Producción cambió durante el volcado: repetir fuera de un ciclo programado"; rm -rf "$OUT"; exit 1; }
    (cd "$OUT" && shasum -a 256 production.dump roles.sql cron-jobs.txt preflight.txt > production.sha256)
    # Evidencia del respaldo (criterio f): sin contraseñas de roles (--no-role-passwords), directorio 0700 y huellas de CONTENIDO comercial presentes
    PW=false; grep -qi 'password' "$OUT/roles.sql" && PW=true
    CF=false; grep -q '^fp_events_commercial|' "$OUT/preflight.txt" && grep -q '^fp_commercial_content|' "$OUT/preflight.txt" && CF=true
    MODE=$(stat -f %Lp "$OUT" 2>/dev/null || stat -c %a "$OUT"); [ "${#MODE}" = 3 ] && MODE="0$MODE"
    printf '{"kind":"backup","projectRef":"%s","mode":"%s","dumpSha256":"%s","rolesSha256":"%s","preflightSha256":"%s","includesRolePasswords":%s,"directoryMode":"%s","contentFingerprints":%s,"createdAt":"%s"}\n' \
      "$PROD_PROJECT" "$MODO" "$(shasum -a 256 "$OUT/production.dump" | cut -d' ' -f1)" "$(shasum -a 256 "$OUT/roles.sql" | cut -d' ' -f1)" "$(shasum -a 256 "$OUT/preflight.txt" | cut -d' ' -f1)" "$PW" "$MODE" "$CF" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$OUT/backup-evidence.json"
    echo "respaldo|ok|$OUT"; exit 0;;
  delta-export)
    # Solo lectura: SQL de recuperación de lo escrito tras el respaldo + huellas ESPERADAS (las de este momento) para la verificación final. No se aplica aquí.
    FPS="$(psqlf "$WT/$SRC/prod-fp-guard.sql")"
    { for k in fp_events_commercial fp_commercial_content fp_commercial_rows fp_events_editorial fp_candidates; do printf '%s\n' "$FPS" | grep "^$k|" | sed 's/^/-- esperada|/'; done
      psqlf "$WT/$SRC/prod-delta-export.sql" | grep -v '^SET$'; } > "$EVID/delta-post-respaldo.sql"; chmod 600 "$EVID/delta-post-respaldo.sql"
    [ "$(grep -c '^-- esperada|' "$EVID/delta-post-respaldo.sql")" = 5 ] || { echo "Delta sin las 5 huellas esperadas"; exit 1; }
    echo "delta|ok|$EVID/delta-post-respaldo.sql"; exit 0;;
  delta-verify)
    # Solo lectura, sobre la base restaurada y con el delta YA aplicado (salida guardada en P0_DELTA_OUT). Declara la recuperación COMPLETA solo si:
    # el delta se aplicó entero, no hay líneas «review|» pendientes y las 5 huellas coinciden con las esperadas. Si no, INCOMPLETA: no se reanudan las escrituras.
    DF="${P0_DELTA_FILE:?Falta P0_DELTA_FILE}"; AO="${P0_DELTA_OUT:?Falta P0_DELTA_OUT}"; [ -s "$DF" ] && [ -s "$AO" ] || { echo "Falta el delta o su salida"; exit 1; }
    FPT="$(psqlf "$WT/$SRC/prod-fp-guard.sql")"; WHY=""
    grep -qx 'delta|aplicado|ok' "$AO" || WHY="$WHY;delta_no_aplicado_entero"
    NR=$(grep -c '^review|' "$AO" || true); [ "$NR" = 0 ] || WHY="$WHY;pendientes_de_revision=$NR"
    for k in fp_events_commercial fp_commercial_content fp_commercial_rows fp_events_editorial fp_candidates; do
      EXP="$(grep "^-- esperada|$k|" "$DF" | sed 's/^-- esperada|//')"; GOT="$(printf '%s\n' "$FPT" | grep "^$k|")"
      [ -n "$EXP" ] && [ "$EXP" = "$GOT" ] || WHY="$WHY;huella_distinta:$k"
    done
    if [ -z "$WHY" ]; then echo "recuperacion|COMPLETA"; exit 0; fi
    echo "recuperacion|INCOMPLETA|${WHY#;}"; echo "NO reanude las escrituras (RADARRISAS_WRITE_ENABLED) sin una decisión escrita del propietario sobre cada pendiente."; exit 1;;
  archive-evidence)
    # Solo lectura: evidencia del criterio (e) (job, ejecuciones y eventos archivados). No decide nada; la valida check-production-promotion.mjs.
    { evid_header; psqlf "$WT/$SRC/prod-archive-evidence.sql"; } > "$EVID/archive-evidence.txt"; chmod 600 "$EVID/archive-evidence.txt"
    echo "archivado|evidencia|$EVID/archive-evidence.txt"; exit 0;;
  postcheck)
    SC="$WT/supabase/drafts/staging-application"
    { psqlf "$SC/p0-catalogue-check.sql"; psqlf "$WT/$SRC/prod-postcheck.sql"; } > "$EVID/postcheck.txt"
    # La comprobación «job activo solo con A2b validada (marca)» es propia de staging (marca de comentario en la función): en producción la
    # validación es la aceptación formal del propietario. Se excluye de forma explícita y el resto debe cumplirse; catalogue_ok se recalcula.
    grep -v -e '^catalogue_ok|' -e '^check|archivado: job activo solo con A2b validada' "$EVID/postcheck.txt" > "$EVID/postcheck.tmp"
    if grep -q '^check|.*|ok|false$' "$EVID/postcheck.tmp"; then echo 'catalogue_ok|false' >> "$EVID/postcheck.tmp"; else echo 'catalogue_ok|true' >> "$EVID/postcheck.tmp"; fi
    mv "$EVID/postcheck.tmp" "$EVID/postcheck.txt"
    psqlf "$WT/$SRC/prod-catalogue.sql" | sort > "$EVID/catalogue.txt"
    # Local: solo las líneas deterministas; producción: todas (las «hosted|» dependen del entorno gestionado)
    if [ -n "$LOCAL" ]; then EXP="$(grep -v '^hosted|' "$WT/$SRC/prod-expected-catalogue.txt" | sort)"; GOT="$(grep -v '^hosted|' "$EVID/catalogue.txt")"; else EXP="$(sort "$WT/$SRC/prod-expected-catalogue.txt")"; GOT="$(cat "$EVID/catalogue.txt")"; fi
    if [ "$EXP" = "$GOT" ]; then echo "catalogue_parity|true" >> "$EVID/postcheck.txt"; else echo "catalogue_parity|false" >> "$EVID/postcheck.txt"; diff <(printf '%s\n' "$EXP") <(printf '%s\n' "$GOT") | cut -c1-600 >> "$EVID/postcheck.txt" || true; fi
    { evid_header; cat "$EVID/postcheck.txt"; } > "$EVID/postcheck.full" && mv "$EVID/postcheck.full" "$EVID/postcheck.txt"
    cat "$EVID/postcheck.txt"
    for k in 'catalogue_ok|true' 'postcheck_ok|true' 'catalogue_parity|true'; do grep -qx "$k" "$EVID/postcheck.txt" || { echo "postcheck|FALLO ($k)"; exit 1; }; done
    echo "postcheck|ok"; exit 0;;
esac
# 6. Compuertas de escritura
prod_gate "$FASE" "$ST" || exit 1
[ -n "${P0_PROD_RESPALDO:-}" ] || { echo "Falta P0_PROD_RESPALDO (directorio del respaldo previo)"; exit 1; }
prod_backup_ok "$P0_PROD_RESPALDO" "$B" 3600 || exit 1   # respaldo de ≤ 1 h y sin observaciones comerciales nuevas desde entonces
[ "$(pf_get "$B" engine | cut -d'|' -f1-3)" = "MANUAL|false|{}" ] || [ "$(pf_get "$B" engine)" = absent ] || { echo "Motor distinto de MANUAL|false|{}"; exit 1; }
M=$(pf_get "$B" now_utc | sed 's/.*minuto=//'); [ -z "$LOCAL" ] || M="${P0_LOCAL_MINUTE:-$M}"   # el minuto simulado solo existe en el ensayo local
prod_window_ok "$FASE" "$M" || { echo "Fuera de la ventana segura (minuto UTC $M). No se escribe nada."; exit 1; }
if [ -z "$LOCAL" ]; then
  command -v gh >/dev/null || { echo "gh no disponible: confirme a mano que no hay flujos en curso"; exit 1; }
  N=0; for s in in_progress queued waiting; do n=$(cd "$WT" && gh run list --status "$s" --json databaseId -q length 2>/dev/null || echo X); [ "$n" = 0 ] || N=1; done
  [ "$N" = 0 ] || { echo "Hay flujos de GitHub en curso, en cola o en espera (o gh no respondió)"; exit 1; }
fi
if [ "$FASE" = apply-archivado ]; then
  E=$(pf_get "$B" archive_eligible); [ "$E" = "${P0_ELEGIBLES_N:-x}|${P0_ELEGIBLES_MD5:-x}" ] || { echo "Elegibles ($E) distintos de los revisados (${P0_ELEGIBLES_N:-?}|${P0_ELEGIBLES_MD5:-?})"; exit 1; }
fi
# 7. Construcción del SQL (una transacción) y marca de ejecución única
case "$FASE" in
  apply-consolidada) FILE=supabase/consolidated/202612080001_production_consolidation.sql; VER=$PROD_V_CONS; NM=production_consolidation; TO=300s; NEXT=P1;;
  apply-archivado)   FILE=supabase/migrations/202612190001_archive_finished_cron.sql;       VER=$PROD_V_ARCH; NM=archive_finished_cron; TO=60s; NEXT=P2;;
  apply-cerrojo)     FILE=supabase/migrations/202612200001_engine_lock_v1.sql;               VER=$PROD_V_LOCK; NM=engine_lock_v1; TO=60s; NEXT=P3;;
  apply-d5sync)      FILE=supabase/migrations/202612200002_identity_sync_d5_e02.sql;         VER=$PROD_V_D5;   NM=identity_sync_d5_e02; TO=120s; NEXT=P4;;
  apply-revocacion)  FILE=supabase/migrations/202612200003_revoke_direct_config_setter.sql;      VER=$PROD_V_REV;  NM=revoke_direct_config_setter; TO=30s; NEXT=P5;;
  rollback-archivado) FILE=supabase/rollback/202612190001_archive_finished_cron_rollback.sql; VER=$PROD_V_ARCH; TO=60s; NEXT=P1;;
  rollback-cerrojo)   FILE=supabase/rollback/202612200001_engine_lock_v1_rollback.sql;        VER=$PROD_V_LOCK; TO=60s; NEXT=P2;;
  rollback-d5sync)    FILE=supabase/rollback/202612200002_identity_sync_d5_e02_rollback.sql;  VER=$PROD_V_D5;   TO=120s; NEXT=P3;;
  rollback-revocacion) FILE=supabase/rollback/202612200003_revoke_direct_config_setter_rollback.sql; VER=$PROD_V_REV;  TO=30s; NEXT=P4;;
esac
BODY="$(prod_body "$WT/$FILE")" || exit 1
SQL="$WORK/apply.sql"
GUARD="$(prod_guard_sql "$P0_PROD_RESPALDO/preflight.txt" "$WT/$SRC/prod-fp-guard.sql" "$P0_PROD_RESPALDO/fp_all_tables.last")" || { echo "No se pudo construir la guarda de integridad (respaldo sin las huellas de contenido): rehaga el respaldo"; exit 1; }
{ echo 'begin;'; echo "set local lock_timeout = '5s';"; echo "set local statement_timeout = '$TO';"; echo 'select pg_advisory_xact_lock(19771024);'
  printf '%s\n' "$GUARD"
  printf '%s\n' "$BODY"
  case "$FASE" in
    apply-*) printf "do \$\$ begin if exists (select 1 from supabase_migrations.schema_migrations where version = '%s') then raise exception 'La versión %s ya está registrada'; end if; end \$\$;\n" "$VER" "$VER"
             printf "insert into supabase_migrations.schema_migrations (version, name) values ('%s', '%s');\n" "$VER" "$NM";;
    rollback-*) printf "do \$\$ declare n int; begin delete from supabase_migrations.schema_migrations where version = '%s'; get diagnostics n = row_count; if n <> 1 then raise exception 'La versión %s no estaba registrada exactamente una vez'; end if; end \$\$;\n" "$VER" "$VER";;
  esac
  echo 'commit;'; printf "select 'apply|ok|%s';\n" "$VER"; } > "$SQL"
cp "$SQL" "$EVID/apply.sql"
MARK="$BK_ROOT/p0-prod-$FASE.DONE"
[ ! -e "$MARK" ] || { echo "La fase $FASE ya se ejecutó (marca $MARK). No se repite."; exit 1; }
: > "$MARK"
# 8. Ejecución: una sola vez, sin reintentos
set +e; OUTP="$(psqlf "$SQL" 2>"$EVID/apply.err")"; RC=$?; set -e
printf '%s\n' "$OUTP" > "$EVID/apply.out"
# 9. Línea base posterior (aunque la fase fallara) y veredicto
set +e; psqlf "$WT/$SRC/prod-preflight.sql" > "$EVID/preflight-after.txt" 2>>"$EVID/apply.err"; RC2=$?; set -e
if [ "$RC2" != 0 ]; then echo "No se pudo leer el estado posterior (rc=$RC2). Revise $EVID y NO reintente."; exit 1; fi
A="$(cat "$EVID/preflight-after.txt")"
if ! prod_verdict_apply "$RC" "$OUTP"; then echo "FALLO de la fase $FASE (rc=$RC): la transacción se revirtió. Estado ahora: $(prod_state "$A"). Evidencia: $EVID. NO reintente."; exit 1; fi
STA=$(prod_state "$A"); [ "$STA" = "$NEXT" ] || { echo "Estado posterior $STA distinto del esperado $NEXT. Evidencia: $EVID"; exit 1; }
# huellas protegidas: iguales salvo lo que la fase cambia por diseño (archivado puede mover fp_events_archive_state solo si hubo elegibles)
prod_fp_equal "$B" "$A" || { echo "Cambiaron huellas protegidas. Evidencia: $EVID"; exit 1; }
printf '%s\n' "$A" | grep -m1 '^fp_all_tables|' > "$P0_PROD_RESPALDO/fp_all_tables.last"   # estado final de esta fase: la guarda de la siguiente lo exige idéntico
echo "fase|$FASE|ok|estado=$STA|evidencia=$EVID"
