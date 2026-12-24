#!/bin/bash
# Integridad del respaldo (sin red, sin credenciales): SHA-256, estructura del volcado y coherencia con la línea base.
#   bash p0-backup-verify.sh <directorio-del-respaldo>
set -euo pipefail
D="${1:?directorio del respaldo}"; [ -d "$D" ] || { echo "No existe $D"; exit 1; }
HERE="$(cd "$(dirname "$0")" && pwd)"; source "$HERE/p0-lib.sh"
bad=0; fail() { echo "FALLO: $1"; bad=1; }
[ "$(stat -f '%Lp' "$D" 2>/dev/null || stat -c '%a' "$D")" = 700 ] || fail "el directorio no es 0700"
( cd "$D" && shasum -a 256 -c SHA256SUMS >/dev/null 2>&1 ) && echo "OK SHA-256 de todos los archivos" || fail "SHA-256 no coincide"
for f in staging.dump auth-user-ids.csv roles.txt preflight-before.txt preflight-after.txt toc.txt MANIFEST.txt; do [ -s "$D/$f" ] || fail "falta o está vacío: $f"; done
[ "$(p0_comparable "$D/preflight-before.txt")" = "$(p0_comparable "$D/preflight-after.txt")" ] && echo "OK línea base antes/después idénticas (staging no cambió durante el volcado)" || fail "línea base antes/después distintas"
REV="${P0_ENGINE_REV:-54}"   # staging real: rev54 (solo se cambia en el ensayo sintético local)
grep -qx "engine|MANUAL|false|{}|rev$REV" "$D/preflight-before.txt" && echo "OK motor MANUAL|false|{} rev$REV" || fail "motor distinto de MANUAL|false|{} rev$REV"
if [ "${P0_NO_DOCKER:-}" != 1 ]; then docker run --rm -v "$D:/work:ro" postgres:17-alpine pg_restore --list /work/staging.dump > "$D/.toc-check.txt" 2>/dev/null && echo "OK pg_restore --list lee el volcado" || fail "pg_restore no puede leer el volcado"; else cp "$D/toc.txt" "$D/.toc-check.txt"; fi
for t in public.events public.event_candidates public.automatic_publishing_config public.automatic_publishing_config_history public.automatic_publishing_decisions public.event_candidate_identity_links public.event_candidate_identity_syncs supabase_migrations.schema_migrations; do
  grep -Eq "TABLE DATA (${t%%.*}) ${t##*.} " "$D/.toc-check.txt" && echo "OK datos de $t en el volcado" || fail "sin datos de $t en el volcado"
done
grep -Eq 'FUNCTION public radarrisas_set_automatic_publishing_config' "$D/.toc-check.txt" && echo "OK funciones del motor presentes" || fail "faltan funciones del motor"
for fn in archive_expired_events radarrisas_archive_expired_events_v1 radarrisas_archive_finished_performances_v2; do
  grep -Eq "FUNCTION public $fn" "$D/.toc-check.txt" && echo "OK función heredada $fn en el volcado (A2a/revert-a2 la modifican)" || fail "falta la función $fn en el volcado"
done
! grep -Eq 'TABLE DATA auth ' "$D/.toc-check.txt" && echo "OK el volcado NO contiene datos del esquema auth (sin hashes de contraseña)" || fail "el volcado contiene datos de auth"
grep -Eqv '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' "$D/auth-user-ids.csv" && fail "auth-user-ids.csv contiene algo distinto de UUID (¿columnas extra?)" || echo "OK auth-user-ids.csv contiene solo UUID"
n=$(wc -l < "$D/auth-user-ids.csv" | tr -d ' '); [ "$n" -ge 1 ] && echo "OK ids de auth.users: $n" || fail "sin ids de auth.users"
! grep -qiE 'password|secret|token|apikey' "$D/roles.txt" "$D/MANIFEST.txt" || fail "roles/manifiesto contienen palabras sensibles"
rm -f "$D/.toc-check.txt"
[ "$bad" = 0 ] && echo "INTEGRIDAD OK" || { echo "INTEGRIDAD NO VÁLIDA"; exit 1; }
