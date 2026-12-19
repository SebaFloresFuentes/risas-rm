#!/bin/bash
# RESPALDO RESTAURABLE DE STAGING (PREPARADO, NO EJECUTADO). Lo ejecuta el propietario. SOLO LECTURA sobre staging:
# todas las sesiones usan default_transaction_read_only=on. Escribe únicamente en un directorio local 0700 fuera de Git.
#   P0_RESPALDO_AUTORIZADO=si-autorizado-por-el-propietario bash p0-backup.sh <HASH_COMMIT>
set -euo pipefail
set +x
umask 077
[ "${P0_RESPALDO_AUTORIZADO:-}" = "si-autorizado-por-el-propietario" ] || { echo "Sin autorización expresa (P0_RESPALDO_AUTORIZADO). No se hace nada."; exit 1; }
EXPECTED_COMMIT="${1:?hash del commit de local/integracion-conjunta}"
source /Users/sebastianfloresfuentes/RadarRisas-backups/staging/d5-scripts/common.sh   # PROJECT, REPO, ca_ok, load_password, CONN
WT=/Users/sebastianfloresfuentes/Desktop/risas-rm-integracion-conjunta
SRC=supabase/drafts/staging-application
source "$WT/$SRC/p0-lib.sh"
[ "$PROJECT" = "stckxqupsgcaifpwpshv" ] || { echo "PROJECT inesperado"; exit 1; }
EXP_FULL=$(git -C "$WT" rev-parse --verify --quiet "${EXPECTED_COMMIT}^{commit}") || { echo "Hash no reconocido"; exit 1; }
[ ${#EXPECTED_COMMIT} -ge 7 ] && [ "$(git -C "$WT" rev-parse HEAD)" = "$EXP_FULL" ] && [ -z "$(git -C "$WT" status --porcelain)" ] || { echo "El worktree no está en el commit esperado o no está limpio"; exit 1; }
command -v gh >/dev/null || { echo "gh no disponible: confirme MANUALMENTE que no hay flujos [staging] en curso"; exit 1; }
RUNNING=$(cd "$REPO" && gh run list --status in_progress --json name -q '.[].name' 2>/dev/null | grep -c '^\[staging\]' || true)
QUEUED=$(cd "$REPO" && gh run list --status queued --json name -q '.[].name' 2>/dev/null | grep -c '^\[staging\]' || true)
[ "${RUNNING:-0}" = 0 ] && [ "${QUEUED:-0}" = 0 ] || { echo "Hay flujos [staging] en curso o en cola"; exit 1; }
CA_SRC="$HOME/RadarRisas-backups/staging/c3-v1-20261206-160821/supabase-ca.crt"; ca_ok "$CA_SRC"
OUT="$HOME/RadarRisas-backups/staging/p0-respaldo-$(date +%Y%m%d-%H%M%S)"; mkdir -p "$OUT"; chmod 700 "$OUT"
cp "$CA_SRC" "$OUT/supabase-ca.crt"; cp "$WT/$SRC/p0-preflight.sql" "$OUT/"
load_password
ro() { docker run --rm -i -e PGPASSWORD -e PGCONNECT_TIMEOUT -e PGOPTIONS='-c default_transaction_read_only=on' -v "$OUT/supabase-ca.crt:/run/ca.crt:ro" -v "$OUT:/work" postgres:17-alpine "$@"; }
PSQL=(psql "$CONN" -X -qAt -v ON_ERROR_STOP=1)
ro "${PSQL[@]}" -f /work/p0-preflight.sql > "$OUT/preflight-before.txt"
echo "Línea base: $(grep -c . "$OUT/preflight-before.txt") líneas. Volcado de solo lectura en curso…"
ro pg_dump "$CONN" "${P0_DUMP_ARGS[@]}" -f /work/staging.dump
ro "${PSQL[@]}" -c '\copy (select id from auth.users order by id) to /work/auth-user-ids.csv csv'
ro "${PSQL[@]}" -c "select rolname||'|login='||rolcanlogin||'|super='||rolsuper||'|inherit='||rolinherit||'|bypassrls='||rolbypassrls from pg_roles where rolname !~ '^pg_' order by 1" > "$OUT/roles.txt"
ro "${PSQL[@]}" -c "select 'member|'||r.rolname||'|'||m.rolname from pg_auth_members am join pg_roles r on r.oid=am.roleid join pg_roles m on m.oid=am.member where m.rolname !~ '^pg_' order by 1" >> "$OUT/roles.txt"
ro "${PSQL[@]}" -f /work/p0-preflight.sql > "$OUT/preflight-after.txt"
[ "$(p0_comparable "$OUT/preflight-before.txt")" = "$(p0_comparable "$OUT/preflight-after.txt")" ] || { echo "STAGING CAMBIÓ durante el respaldo: el volcado NO es coherente con la línea base. Repetir el respaldo. Directorio: $OUT"; exit 1; }
ro pg_restore --list /work/staging.dump > "$OUT/toc.txt"
{ echo "commit=$EXP_FULL"; echo "proyecto=$PROJECT"; echo "fecha_utc=$(date -u +%Y-%m-%dT%H:%M:%SZ)"; echo "alcance=public,private,supabase_migrations (auth.users: solo ids)"; } > "$OUT/MANIFEST.txt"
rm -f "$OUT/supabase-ca.crt"   # copia de la CA no necesaria en el respaldo
( cd "$OUT" && shasum -a 256 staging.dump auth-user-ids.csv roles.txt preflight-before.txt preflight-after.txt toc.txt MANIFEST.txt p0-preflight.sql > SHA256SUMS )
chmod 600 "$OUT"/*
echo "Respaldo terminado: $OUT"; echo "SHA-256 del volcado: $(grep ' staging.dump$' "$OUT/SHA256SUMS" | cut -d' ' -f1)"
echo "Siguiente: bash p0-backup-verify.sh '$OUT' y luego p0-backup-rehearse.sh '$OUT'."
