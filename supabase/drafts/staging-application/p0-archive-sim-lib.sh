#!/bin/bash
# Funciones puras (sin red ni escritura) de la simulación revertida de archivado. Probadas en scripts/test-archive-sim-local.mjs.

# sim_plan_field <salida> <campo>: valor de un campo de la línea sim_plan|…
sim_plan_field() { printf '%s\n' "$1" | grep -E '^sim_plan\|' | head -1 | tr '|' '\n' | grep -E "^$2=" | head -1 | cut -d= -f2-; }
sim_state_field() { printf '%s\n' "$1" | grep -E '^sim_estado\|' | head -1 | tr '|' '\n' | grep -E "^$2=" | head -1 | cut -d= -f2-; }

# sim_plan_check <salida del plan>: imprime OK o el motivo del rechazo (código de salida 1).
sim_plan_check() {
  local o="$1" n ref md5 elig
  [ "$(printf '%s\n' "$o" | grep -cE '^sim_plan\|')" = 1 ] || { echo "plan: se esperaba exactamente una línea sim_plan"; return 1; }
  [ "$(printf '%s\n' "$o" | grep -cE '^sim_estado\|')" = 1 ] || { echo "plan: se esperaba exactamente una línea sim_estado"; return 1; }
  [ "$(sim_state_field "$o" job)" = 1 ] || { echo "plan: el job de archivado no es el esperado"; return 1; }
  [ "$(sim_state_field "$o" motor)" = 'MANUAL/false/{}/rev54' ] || { echo "plan: el motor no es MANUAL|false|{} rev54"; return 1; }
  [ "$(sim_state_field "$o" cerrojo_liberado)" = false ] || { echo "plan: el cerrojo no está íntegro"; return 1; }
  [ "$(sim_state_field "$o" migraciones)" = 56 ] || { echo "plan: las migraciones no son 56"; return 1; }
  ref="$(sim_plan_field "$o" ref_utc)"; elig="$(sim_plan_field "$o" elegibles_a_ref)"; md5="$(sim_plan_field "$o" ids_md5)"
  printf '%s' "$ref" | grep -qE '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$' || { echo "plan: referencia inválida"; return 1; }
  printf '%s' "$elig" | grep -qE '^[1-9][0-9]*$' || { echo "plan: no hay eventos elegibles a la referencia (nada que simular)"; return 1; }
  printf '%s' "$md5" | grep -qE '^[0-9a-f]{32}$' || { echo "plan: huella de ids inválida"; return 1; }
  echo OK
}

# sim_window_ok <minuto> : el ciclo del cron corre en los minutos 0,15,30,45; solo se ejecuta entre +2 y +12 min de cada ciclo.
sim_window_ok() { local m=$(( $1 % 15 )); [ "$m" -ge 2 ] && [ "$m" -le 12 ]; }

# sim_verdict <código de salida de psql> <salida combinada> <n esperado>: imprime OK|<línea SIM> o FALLO|motivo (salida 1).
# Éxito = psql terminó con error (la transacción SIEMPRE se aborta) Y el mensaje trae SIM|OK con todos los valores esperados.
sim_verdict() {
  local rc="$1" out="$2" n="$3" line
  [ "$rc" != 0 ] || { echo "FALLO|psql terminó SIN error: la simulación debía abortar siempre (posible ruta de confirmación)"; return 1; }
  # Solo cuenta la excepción PROPIA (SQLSTATE P0001 con el prefijo SIM|): con VERBOSITY verbose psql imprime «ERROR:  P0001: SIM|…».
  # Cualquier otro error (40001, 55P03, 57014, 42601, conexión, etc.) o un texto SIM|OK dentro de otro mensaje NO es un éxito.
  line=$(printf '%s\n' "$out" | grep -E '^(psql:[^ ]+:[0-9]+: )?ERROR:  P0001: SIM\|' | head -1 | sed -E 's/^(psql:[^ ]+:[0-9]+: )?ERROR:  P0001: //')
  if [ -z "$line" ]; then
    local other; other=$(printf '%s\n' "$out" | grep -E '^(psql:[^ ]+:[0-9]+: )?(ERROR|FATAL)|^psql: error' | head -1 | cut -c1-200)
    echo "FALLO|error distinto de la excepción SIM esperada: ${other:-sin error ni línea SIM (rc=$rc)}"; return 1
  fi
  case "$line" in SIM\|OK\|*) ;; *) echo "FALLO|$line"; return 1;; esac
  printf '%s' "$line" | grep -qF "esperados=$n|antes_umbral=0|" || { echo "FALLO|esperados/antes_umbral inesperados: $line"; return 1; }
  for kv in repeticion=0 editorial_intacto=t otras_tablas_intactas=t desarchivados=0 futuros_tocados=0 estado_dentro_distinto=t; do
    printf '%s' "$line" | grep -qF "|$kv" || { echo "FALLO|falta $kv: $line"; return 1; }
  done
  printf '%s' "$line" | grep -qE "marcados=$n(\||$)" || { echo "FALLO|marcados != $n: $line"; return 1; }
  echo "OK|$line"
}
