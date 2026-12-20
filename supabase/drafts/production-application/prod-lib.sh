#!/bin/bash
# Funciones PURAS del procedimiento de producción (sin red ni escritura). Probadas en scripts/test-prod-apply-local.mjs.
PROD_PROJECT=jfvvawackvodlvhrcndl
STAGING_PROJECT=stckxqupsgcaifpwpshv
# Versiones y archivos de cada fase (orden de aplicación)
PROD_V_CONS=202612080001; PROD_V_ARCH=202612190001; PROD_V_LOCK=202612200001; PROD_V_D5=202612200002; PROD_V_REV=202612200003

# pf_get <salida> <clave>: primer valor (resto de la línea tras «clave|»).
pf_get() { printf '%s\n' "$1" | grep -m1 "^$2|" | cut -d'|' -f2- ; }

# prod_state <salida del preflight>: P0 | P1 | P2 | P3 | P4 | P5 | INCONSISTENT
#  El registro de migraciones decide la fase; las reversiones conservan objetos como evidencia, por eso en P1–P3 solo se exige que existan los de su fase.
#  P0 base (6 migraciones, job heredado '5 * * * *', sin objetos nuevos) · P1 consolidada · P2 archivado · P3 cerrojo · P4 D5-sync · P5 revocación (final)
prod_state() {
  local o="$1" list cons arch lock d5 acl job
  list=$(pf_get "$o" migrations_list); [ -n "$list" ] || { echo INCONSISTENT; return 0; }
  cons=$(pf_get "$o" obj_consolidada); arch=$(pf_get "$o" obj_archivado); lock=$(pf_get "$o" obj_cerrojo); d5=$(pf_get "$o" obj_d5sync)
  acl=$(pf_get "$o" setter_acl); job=$(printf '%s\n' "$o" | grep '^cron_job|' | cut -d'|' -f3-)
  local base="202611240000,202611250001,202611250002,202611250003,202611250004,202611250005"
  if [ "$list" = "$base" ] && [ "$cons" = false ] && [ "$arch" = false ] && [ "$lock" = false ] && [ "$d5" = false ] \
     && [ "$job" = "radarrisas-archive-expired-events|5 * * * *|active=true|SELECT public.archive_expired_events();" ]; then echo P0; return 0; fi
  if [ "$list" = "$base,$PROD_V_CONS" ] && [ "$cons" = true ] \
     && [ "$job" = "radarrisas-archive-expired-events|5 * * * *|active=true|SELECT public.archive_expired_events();" ]; then echo P1; return 0; fi
  local newjob="radarrisas-archive-expired-events|*/15 * * * *|active=true|SELECT private.radarrisas_archive_finished_v1();"
  if [ "$list" = "$base,$PROD_V_CONS,$PROD_V_ARCH" ] && [ "$arch" = true ] && [ "$job" = "$newjob" ]; then echo P2; return 0; fi
  if [ "$list" = "$base,$PROD_V_CONS,$PROD_V_ARCH,$PROD_V_LOCK" ] && [ "$lock" = true ] && [ "$job" = "$newjob" ]; then echo P3; return 0; fi
  if [ "$list" = "$base,$PROD_V_CONS,$PROD_V_ARCH,$PROD_V_LOCK,$PROD_V_D5" ] && [ "$d5" = true ] && [ "$job" = "$newjob" ] && [ "$acl" != '{postgres=X/postgres}' ]; then echo P4; return 0; fi
  if [ "$list" = "$base,$PROD_V_CONS,$PROD_V_ARCH,$PROD_V_LOCK,$PROD_V_D5,$PROD_V_REV" ] && [ "$job" = "$newjob" ] && [ "$acl" = '{postgres=X/postgres}' ]; then echo P5; return 0; fi
  echo INCONSISTENT
}
# prod_gate <fase> <estado>: 0 si la fase puede ejecutarse. Cada fase de escritura exige el estado previo EXACTO.
prod_gate() {
  local fase="$1" st="$2" need
  case "$fase" in
    preflight|postcheck) return 0;;
    apply-consolidada) need=P0;; apply-archivado) need=P1;; apply-cerrojo) need=P2;; apply-d5sync) need=P3;; apply-revocacion) need=P4;;
    rollback-revocacion) need=P5;; rollback-d5sync) need=P4;; rollback-cerrojo) need=P3;; rollback-archivado) need=P2;;
    *) echo "fase sin compuerta: $fase" >&2; return 1;;
  esac
  [ "$st" = "$need" ] && return 0
  echo "COMPUERTA: la fase $fase exige el estado $need y el estado actual es $st" >&2; return 1
}
# prod_window_ok <fase> <minuto UTC>: ventana segura frente al cron de archivado y a los flujos de GitHub (:13, :17, :41 UTC).
#  Archivado: minutos 6..9 (tras la ejecución heredada de :05 y antes del primer cruce */15 y del flujo de :13). Resto de fases: fuera de 10..20 y 38..46.
prod_window_ok() {
  local fase="$1" m="$2"
  case "$m" in ''|*[!0-9]*) return 1;; esac
  case "$fase" in
    apply-archivado|rollback-archivado) [ "$m" -ge 6 ] && [ "$m" -le 9 ];;
    preflight|postcheck) return 0;;
    *) { [ "$m" -lt 10 ] || [ "$m" -gt 20 ]; } && { [ "$m" -lt 38 ] || [ "$m" -gt 46 ]; };;
  esac
}
# prod_fp_equal <antes> <después>: 0 si las huellas protegidas (líneas fp_* y counts) coinciden entre ambas salidas.
prod_fp_equal() { local f='^(fp_|counts\|)' x='^(fp_migrations|fp_commercial_rows|fp_all_tables)\|'
  [ "$(printf '%s\n' "$1" | grep -E "$f" | grep -vE "$x" | sort)" = "$(printf '%s\n' "$2" | grep -E "$f" | grep -vE "$x" | sort)" ]; }
# prod_fp_equal_strict <antes> <después>: como prod_fp_equal pero incluye fp_commercial_rows (observaciones comerciales): un respaldo es válido para
# escribir solo si ningún flujo insertó observaciones desde que se tomó (de lo contrario una restauración perdería historial comercial).
prod_fp_equal_strict() { local f='^(fp_|counts\|)' x='^fp_migrations\|'; [ "${3:-}" = no-all-tables ] && x='^(fp_migrations|fp_all_tables)\|'
  [ "$(printf '%s\n' "$1" | grep -E "$f" | grep -vE "$x" | sort)" = "$(printf '%s\n' "$2" | grep -E "$f" | grep -vE "$x" | sort)" ]; }
# prod_guard_sql <preflight del respaldo> <prod-fp-guard.sql>: imprime el SQL de guarda que va DENTRO de la transacción de escritura. Bloquea las tablas que
# escriben los flujos y el cron (SHARE ROW EXCLUSIVE: bloquea a los escritores, permite lecturas; con lock_timeout falla cerrado si hay una escritura en
# curso), y SOLO DESPUÉS recalcula las huellas de contenido (no recuentos) y las compara con las del respaldo. Si algo difiere, la transacción aborta.
# No se apoya en ventanas horarias ni en la ausencia de flujos: la exclusión la da el bloqueo y la comparación, ambos dentro de la transacción.
# Tercer argumento opcional: archivo con la línea fp_all_tables al terminar la última fase correcta (cada fase cambia por diseño las tablas; lo que no puede cambiar
# es nada entre una fase y la siguiente). Sin archivo (primera fase) se usa la del respaldo.
prod_guard_sql() {
  local bkp="$1" gf="$2" last="${3:-}" exp n=0 line
  exp=""
  while IFS= read -r k; do
    line=$(grep -m1 "^$k|" "$bkp") || { echo "el respaldo no tiene la huella $k: rehágalo con esta versión" >&2; return 1; }
    [[ "$line" =~ ^fp_[a-z_]+\|[0-9]+(\|[0-9a-f]{32})?$ ]] || { echo "huella ilegible en el respaldo: $k" >&2; return 1; }
    if [ "$k" = fp_all_tables ] && [ -n "$last" ] && [ -s "$last" ]; then line="$(head -n1 "$last")"; [[ "$line" =~ ^fp_all_tables\|[0-9]+\|[0-9a-f]{32}$ ]] || { echo "huella fp_all_tables de la fase anterior ilegible" >&2; return 1; }; fi
    exp="$exp$line"$'\n'; n=$((n+1))
  done < <(grep -oE "^select 'fp_[a-z_]+" "$gf" | sed "s/^select '//")
  [ "$n" -ge 8 ] || { echo "la guarda no tiene todas las huellas" >&2; return 1; }
  # Bloquea TODAS las tablas base de public y private (también las que creen fases posteriores), no una lista fija
  printf '%s\n' "do \$lk\$ declare r regclass; begin for r in select c.oid::regclass from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public', 'private') and c.relkind = 'r' order by c.oid::regclass::text loop execute format('lock table %s in share row exclusive mode', r); end loop; end \$lk\$;"
  printf '%s\n' "create temp table _fp(line text) on commit drop;"
  grep -v '^--' "$gf" | sed "s/^select 'fp_/insert into pg_temp._fp(line) select 'fp_/"
  printf '%s\n' "do \$guard\$ declare d text; begin"
  printf '%s\n' "  select string_agg(x.l, ', ') into d from (select line as l from pg_temp._fp except select unnest(string_to_array(\$exp\$${exp%$'\n'}\$exp\$, chr(10)))) x;"
  printf '%s\n' "  if d is not null or (select count(*) from pg_temp._fp) <> $n then raise exception 'Los datos cambiaron desde el respaldo (%): rehaga el respaldo', coalesce(d, 'huellas incompletas'); end if;"
  printf '%s\n' "end \$guard\$;"
}
# prod_auth_ok <fase> <hash7> <valor de P0_PROD_AUTORIZADO>: la autorización es de UNA fase y de UN commit.
prod_auth_ok() { [ "$3" = "si-autorizado-por-el-propietario:$1:$2" ]; }
# prod_verdict_apply <rc de psql> <salida>: éxito solo con rc=0 y la línea final «apply|ok|<versión>».
prod_verdict_apply() { [ "$1" = 0 ] && printf '%s\n' "$2" | tail -n 1 | grep -qE '^apply\|ok\|[0-9]{12}$'; }
# prod_backup_ok <directorio> <preflight actual> <edad máxima en segundos>: el respaldo existe, es íntegro, es reciente y su
# línea base (fp_*/counts, tomada en la misma sesión del volcado) coincide con la producción actual.
prod_backup_ok() {
  local d="$1" cur="$2" max="${3:-86400}" age
  [ -d "$d" ] && [ -s "$d/production.dump" ] && [ -s "$d/roles.sql" ] && [ -s "$d/cron-jobs.txt" ] && [ -s "$d/preflight.txt" ] && [ -s "$d/production.sha256" ] || { echo "respaldo incompleto en $d" >&2; return 1; }
  (cd "$d" && shasum -a 256 -c production.sha256 >/dev/null 2>&1) || { echo "respaldo alterado (SHA-256)" >&2; return 1; }
  age=$(( $(date +%s) - $(stat -f %m "$d/production.dump" 2>/dev/null || stat -c %Y "$d/production.dump") ))
  [ "$age" -le "$max" ] || { echo "respaldo con más de $max s de antigüedad" >&2; return 1; }
  # fp_all_tables NO se compara aquí: cambia legítimamente con cada fase; lo verifica la guarda, bajo bloqueo, contra el estado final de la fase anterior
  prod_fp_equal_strict "$(cat "$d/preflight.txt")" "$cur" no-all-tables || { echo "la línea base del respaldo (incluidas las observaciones comerciales) no coincide con producción: el respaldo quedó obsoleto, rehágalo" >&2; return 1; }
}
# prod_body <archivo>: imprime el cuerpo de una migración sin su «begin;» inicial ni su «commit;» final (exige exactamente uno de cada uno,
# ninguna orden de psql con «\» y ningún otro cierre de transacción).
prod_body() {
  local f="$1"
  [ "$(grep -cx 'begin;' "$f")" = 1 ] && [ "$(grep -cx 'commit;' "$f")" = 1 ] && [ "$(tail -n 1 "$f")" = "commit;" ] || { echo "la migración no tiene un único begin;/commit; final: $f" >&2; return 1; }
  ! grep -qE '^\\' "$f" || { echo "la migración contiene órdenes de psql: $f" >&2; return 1; }
  ! grep -qiE '^[[:space:]]*(rollback|savepoint|release|prepare[[:space:]]+transaction|abort)([[:space:]][^;]*)?;' "$f" || { echo "la migración contiene control de transacción: $f" >&2; return 1; }
  grep -vx 'begin;' "$f" | sed '$d'
}
