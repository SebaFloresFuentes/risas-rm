#!/usr/bin/env bash
# Base local desechable (sin red) con el esquema productivo de v1.0. Uso: scripts/db/harness.sh up|down|psql|apply <archivo...>
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
C="${RR_DB:-rr-v101-db}"
IMG=public.ecr.aws/supabase/postgres:17.12.0.000
run() { docker exec -i -e PGPASSWORD=postgres "$C" psql -q -v ON_ERROR_STOP=1 -h 127.0.0.1 -U "${RR_DB_USER:-postgres}" -d postgres "$@"; }
case "${1:-}" in
  up)
    docker rm -f "$C" >/dev/null 2>&1 || true
    docker run -d --network none --name "$C" -e POSTGRES_PASSWORD=postgres "$IMG" >/dev/null
    for _ in $(seq 60); do docker exec -e PGPASSWORD=postgres "$C" psql -h 127.0.0.1 -U postgres -c 'select 1' >/dev/null 2>&1 && break; sleep 1; done
    sleep 2
    # La imagen no trae auth.jwt() (lo crea GoTrue en Supabase): misma definición que la plataforma.
    RR_DB_USER=supabase_admin run >/dev/null <<'SQL'
create or replace function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim', true), ''), nullif(current_setting('request.jwt.claims', true), ''))::jsonb $$;
create or replace function auth.uid() returns uuid language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), auth.jwt()->>'sub')::uuid $$;
grant usage on schema auth to anon, authenticated, service_role, postgres;
grant execute on all functions in schema auth to anon, authenticated, service_role, postgres;
SQL
    M="$ROOT/supabase/migrations"
    for f in $(node -e "console.log(require('$ROOT/supabase/production-migrations.json').applied.join(' '))"); do run < "$M/$f" >/dev/null; done
    run < "$ROOT/supabase/consolidated/202612080001_production_consolidation.sql" >/dev/null
    RR_DB_USER=supabase_admin run -c "create extension if not exists pg_cron with schema pg_catalog; grant usage on schema cron to postgres; grant all privileges on all tables in schema cron to postgres;" >/dev/null
    run -c "select cron.schedule('radarrisas-archive-expired-events','5 * * * *','SELECT public.archive_expired_events();');" >/dev/null
    for f in 202612190001 202612200001 202612200002 202612200003; do run < "$M/$f"_*.sql >/dev/null; done
    echo "base v1.0 lista en $C" ;;
  apply) shift; for f in "$@"; do run < "$f"; done ;;
  psql) shift; run "$@" ;;
  down) docker rm -f "$C" >/dev/null && echo detenida ;;
  *) echo "uso: up|apply|psql|down" >&2; exit 2 ;;
esac
