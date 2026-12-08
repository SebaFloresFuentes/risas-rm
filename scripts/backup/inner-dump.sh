#!/bin/sh
# Se ejecuta DENTRO de un contenedor postgres:17-alpine. Vuelca la base con
# una única instantánea exportada para que el volcado y el manifiesto
# (recuentos y huellas por tabla) describan exactamente el mismo estado.
# Entrada: CONN (cadena libpq), la contraseña en la PRIMERA línea de stdin
# (no en argumentos ni en el entorno del contenedor), /w (salida, montado).
# No imprime secretos.
set -eu
IFS= read -r PGPASSWORD || true
[ -n "$PGPASSWORD" ] || { echo "Sin contraseña en stdin" >&2; exit 1; }
export PGPASSWORD
exec < /dev/null
OUT=/w
cd "$OUT"
mkfifo ctl
psql "$CONN" -X -qAt -v ON_ERROR_STOP=1 < ctl > ctl.out 2> ctl.err &
PSQL_PID=$!
exec 3> ctl

wait_marker() { # espera una línea exacta en ctl.out
  i=0
  while ! grep -qx "$1" ctl.out 2>/dev/null; do
    i=$((i + 1))
    if [ "$i" -gt 600 ] || ! kill -0 "$PSQL_PID" 2>/dev/null; then
      echo "La sesión de control falló: $(tr '\n' ' ' < ctl.err | cut -c1-300)" >&2
      exit 1
    fi
    sleep 0.2
  done
}

cat >&3 <<'SQL'
set timezone = 'UTC';
set datestyle = 'ISO, YMD';
set extra_float_digits = 1;
set intervalstyle = 'postgres';
begin isolation level repeatable read read only;
select 'SNAP:' || pg_export_snapshot();
select 'SNAP_READY';
SQL
wait_marker SNAP_READY
SNAP=$(sed -n 's/^SNAP://p' ctl.out | head -1)
[ -n "$SNAP" ] || { echo "Sin instantánea exportada" >&2; exit 1; }

# 1. Esquema y datos propios (public, private, registro de migraciones).
pg_dump "$CONN" --snapshot="$SNAP" -Fc -n public -n private -n supabase_migrations -f db.dump
# 2. Esquema de auth: solo para la restauración aislada de prueba. En un
#    proyecto Supabase nuevo auth ya existe y solo se cargan sus datos.
pg_dump "$CONN" --snapshot="$SNAP" -Fc --schema-only -n auth -f auth-schema.dump
# 3. Datos de auth (usuarios, identidades; incluye hashes de contraseña).
pg_dump "$CONN" --snapshot="$SNAP" -Fc --data-only -n auth -f auth-data.dump

# 4. Manifiesto en la MISMA instantánea: versión, extensiones, trabajos
#    pg_cron, roles propios y recuento + huella md5 de cada tabla.
cat >&3 <<'SQL'
\o meta.txt
select 'server_version_num|' || current_setting('server_version_num');
select 'extension|' || extname || '|' || extversion from pg_extension order by 1;
select 'cron_job|' || jobname || '|' || schedule || '|' || active || '|' || md5(command)
  from cron.job order by jobname;
select 'role|' || rolname || '|login=' || rolcanlogin || '|bypassrls=' || rolbypassrls
  from pg_roles where rolname like 'radarrisas\_%' order by 1;
select format('select %L || ''|'' || count(*) || ''|'' || coalesce(md5(string_agg(t::text, %L order by t::text)), ''-'') from %I.%I t',
              'table|' || n.nspname || '.' || c.relname, E'\n', n.nspname, c.relname)
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where c.relkind in ('r', 'p') and n.nspname in ('public', 'private', 'supabase_migrations', 'auth')
 order by n.nspname, c.relname
\gexec
\o
\o cron-jobs.tsv
select jobname, schedule, active, command from cron.job order by jobname;
\o
commit;
select 'META_DONE';
SQL
wait_marker META_DONE
exec 3>&-
wait "$PSQL_PID"

# 5. Roles globales: pg_dumpall sin contraseñas (Supabase no permite leerlas).
#    No forma parte de la instantánea; los roles cambian rara vez.
pg_dumpall -d "$CONN" --roles-only --no-role-passwords -f roles.sql
rm -f ctl ctl.out ctl.err
echo "INNER_OK"
