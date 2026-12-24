#!/bin/bash
# Instalación del respaldo propio en el Mac del propietario (no toca la base):
#   install.sh keys      -> crea el par de claves de cifrado (una vez)
#   install.sh config    -> escribe la configuración de producción
#   install.sh launchd   -> instala el agente horario (RunAtLoad + cada hora)
#   install.sh recovery-kit DIR -> kit de recuperación en un disco EXTERNO
#   install.sh status    -> estado: último respaldo, última restauración, agente
#   install.sh uninstall -> retira el agente (conserva respaldos y claves)
# La contraseña de PostgreSQL NO la gestiona este script: se guarda en el
# Llavero durante el procedimiento acompañado (docs/respaldo-produccion.md).
set -euo pipefail
umask 077
HERE="$(cd "$(dirname "$0")" && pwd)"
BASE="$HOME/RadarRisas-backups/production/selfbackup"
CONF="$BASE/backup.conf"
LABEL="cl.radarrisas.backup"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
mkdir -p "$BASE/keys"; chmod 700 "$BASE" "$BASE/keys"

case "${1:-}" in
keys)
  [ ! -f "$BASE/keys/cert.pem" ] || { echo "Ya existen claves en $BASE/keys (no se sobrescriben)"; exit 1; }
  if ! security find-generic-password -s radarrisas-backup-key -w >/dev/null 2>&1; then
    # La frase entra a `security` por stdin (modo -i), nunca como argumento.
    printf 'add-generic-password -a radarrisas -s radarrisas-backup-key -w %s\n' "$(openssl rand -hex 32)" | security -i >/dev/null
  fi
  PASS="$(security find-generic-password -s radarrisas-backup-key -w)" \
    openssl req -x509 -newkey rsa:4096 -sha256 -days 3650 -subj "/CN=RadarRisas backup" \
      -keyout "$BASE/keys/key.pem" -passout env:PASS -out "$BASE/keys/cert.pem" 2>/dev/null
  chmod 600 "$BASE/keys/"*.pem
  echo "Claves creadas. La clave privada está cifrada con una frase de paso del Llavero."
  echo "Siguiente paso obligatorio: install.sh recovery-kit /Volumes/<disco externo>/..."
  echo "y guardar la frase de paso (Llavero: radarrisas-backup-key) en un lugar distinto"
  echo "(app Contraseñas/gestor o papel). Sin key.pem y la frase no se puede descifrar."
  ;;
config)
  [ ! -f "$CONF" ] || { echo "Ya existe $CONF"; exit 1; }
  [ -t 0 ] || { echo "config es interactivo: ejecútalo en una terminal (no con «!»)"; exit 1; }
  read -r -p "Host del Session pooler de PRODUCCIÓN (p. ej. aws-1-us-west-2.pooler.supabase.com; confirmar en Connect): " host
  read -r -p "Segunda ubicación para la copia cifrada (carpeta YA existente en un disco externo o carpeta sincronizada; vacío = ninguna): " offsite
  [ -z "$offsite" ] || [ -d "$offsite" ] || { echo "No existe $offsite"; exit 1; }
  case "$host" in aws-[0-9]-[a-z0-9-]*.pooler.supabase.com) ;; *) echo "Host del pooler no válido: $host"; exit 1 ;; esac
  ca="$(ls "$HOME"/RadarRisas-backups/staging/c3-v1-*/supabase-ca.crt 2>/dev/null | tail -1)"
  cp "$ca" "$BASE/keys/supabase-ca.crt"
  cat > "$CONF" <<EOF
PROJECT_REF=jfvvawackvodlvhrcndl
PGHOST_POOLER=$host
DEST=$BASE
CERT=$BASE/keys/cert.pem
KEY=$BASE/keys/key.pem
CA_FILE=$BASE/keys/supabase-ca.crt
KEYCHAIN_DB_SERVICE=radarrisas-prod-db
KEYCHAIN_KEY_SERVICE=radarrisas-backup-key
KEYCHAIN_HC_SERVICE=radarrisas-backup-healthcheck
OFFSITE_DIR=$offsite
MAX_AGE_HOURS=20
ALERT_HOURS=26
RESTORE_EVERY_DAYS=7
KEEP_DAILY=7
KEEP_WEEKLY=4
KEEP_MONTHLY=6
EOF
  chmod 600 "$CONF"; echo "Configuración escrita en $CONF"
  ;;
launchd)
  [ -f "$CONF" ] || { echo "Primero: install.sh config"; exit 1; }
  mkdir -p "$HOME/Library/LaunchAgents"
  cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array>
    <string>/bin/bash</string><string>$HERE/radarrisas-backup.sh</string><string>$CONF</string>
  </array>
  <key>EnvironmentVariables</key><dict>
    <key>PATH</key><string>/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>StartInterval</key><integer>3600</integer>
  <key>ProcessType</key><string>Background</string>
  <key>LowPriorityIO</key><true/>
  <key>StandardOutPath</key><string>$BASE/logs/launchd.out</string>
  <key>StandardErrorPath</key><string>$BASE/logs/launchd.err</string>
</dict></plist>
EOF
  mkdir -p "$BASE/logs"
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
  launchctl bootstrap "gui/$(id -u)" "$PLIST"
  echo "Agente instalado: comprueba cada hora y al iniciar sesión; un respaldo completo al día (si el último tiene más de 20 h)."
  ;;
recovery-kit)
  # Para recuperar si este Mac falla: clave privada (ya cifrada con la
  # frase), certificado, CA y scripts, en un volumen DISTINTO del interno.
  # La frase de paso NO se copia: va a otro lugar (gestor o papel).
  dir="${2:?Uso: install.sh recovery-kit DIRECTORIO_EN_DISCO_EXTERNO}"
  [ -d "$dir" ] || { echo "No existe $dir"; exit 1; }
  [ -f "$BASE/keys/key.pem" ] || { echo "Primero: install.sh keys"; exit 1; }
  [ "$(stat -f %d "$dir")" != "$(stat -f %d "$BASE")" ] || { echo "$dir está en el mismo disco que $BASE: usa un disco externo"; exit 1; }
  kit="$dir/radarrisas-recovery-kit"; mkdir -p "$kit/scripts"; chmod 700 "$kit"
  cp "$BASE/keys/key.pem" "$BASE/keys/cert.pem" "$kit/"
  # La CA pública la crea `config`; si aún no existe, se toma la de staging (misma CA de Supabase).
  ca="$BASE/keys/supabase-ca.crt"; [ -f "$ca" ] || ca="$(ls "$HOME"/RadarRisas-backups/staging/c3-v1-*/supabase-ca.crt 2>/dev/null | tail -1)"
  [ -n "$ca" ] && cp "$ca" "$kit/supabase-ca.crt" || echo "AVISO: sin CA de Supabase en el kit (descargable desde el panel)"
  cp "$HERE"/*.sh "$kit/scripts/"
  {
    echo "Kit de recuperación de respaldos RadarRisas"
    echo "- key.pem: clave privada, cifrada con la frase de paso (la frase NO está en este disco)."
    echo "- En un Mac nuevo: guarda la frase en el Llavero con"
    echo "    security add-generic-password -a radarrisas -s radarrisas-backup-key -w"
    echo "  (sin valor: la pide de forma interactiva), crea backup.conf con KEY=<ruta>/key.pem"
    echo "  y ejecuta scripts/restore-test.sh backup.conf ARCHIVO.tar.p7m: verifica el HMAC,"
    echo "  descifra y restaura en Docker sin red. Detalle: docs/respaldo-produccion.md, «Recuperación»."
  } > "$kit/LEEME.txt"
  chmod 600 "$kit"/*.pem "$kit/LEEME.txt"; [ ! -f "$kit/supabase-ca.crt" ] || chmod 600 "$kit/supabase-ca.crt"
  ( cd "$kit" && shasum -a 256 key.pem cert.pem $( [ -f supabase-ca.crt ] && echo supabase-ca.crt ) > SHA256SUMS )
  echo "Kit escrito en $kit (sin la frase de paso)."
  ;;
status)
  for s in last-success last-restore-test; do
    if [ -f "$BASE/state/$s" ]; then echo "$s: $(date -r "$(cat "$BASE/state/$s")" '+%Y-%m-%d %H:%M %Z')"; else echo "$s: nunca"; fi
  done
  ls -1 "$BASE/archive"/*.tar.p7m 2>/dev/null | wc -l | xargs echo "respaldos:"
  echo "último verificado: $(cat "$BASE/state/last-verified" 2>/dev/null || echo ninguno)"
  off="$(sed -n 's/^OFFSITE_DIR=//p' "$CONF" 2>/dev/null)"
  if [ -n "$off" ]; then
    if [ -d "$off" ]; then echo "segunda ubicación: $(ls -1 "$off"/*.tar.p7m 2>/dev/null | wc -l | tr -d ' ') archivo(s) en $off"
    else echo "segunda ubicación: NO DISPONIBLE ($off)"; fi
  else echo "segunda ubicación: sin configurar"; fi
  launchctl print "gui/$(id -u)/$LABEL" >/dev/null 2>&1 && echo "agente: instalado" || echo "agente: no instalado"
  ;;
uninstall)
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true; rm -f "$PLIST"; echo "Agente retirado"
  ;;
*) echo "Uso: install.sh keys|config|launchd|status|uninstall"; exit 2 ;;
esac
