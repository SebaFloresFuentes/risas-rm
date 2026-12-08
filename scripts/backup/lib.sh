# Funciones compartidas del respaldo propio (se carga con «.»; no se ejecuta).
#
# Autenticación (cifrar y después autenticar): openssl de macOS (LibreSSL)
# solo ofrece AES-256-CBC en S/MIME, que no está autenticado, y cualquiera con
# el certificado PÚBLICO podría fabricar un archivo cifrado. Por eso cada
# archivo lleva un HMAC-SHA256 del texto cifrado, con una clave derivada de la
# frase de paso de la clave privada (Llavero). Se comprueba ANTES de descifrar.
# Así basta con custodiar un solo secreto (la frase) junto a key.pem.

# backup_pass: frase de paso (Llavero o, solo en pruebas locales, entorno).
backup_pass() {
  if [ "${RADARRISAS_BACKUP_TEST:-0}" = 1 ]; then printf '%s' "${RADARRISAS_BACKUP_TEST_KEY_PASS:-}"
  else security find-generic-password -s "${KEYCHAIN_KEY_SERVICE:-radarrisas-backup-key}" -w 2>/dev/null || true; fi
}

# mac_file ARCHIVO: HMAC-SHA256 en hexadecimal. La frase llega por el entorno
# (RR_MAC_PASS), nunca por argumentos visibles en `ps`.
mac_file() {
  RR_MAC_FILE="$1" perl -MDigest::SHA=hmac_sha256_hex -e '
    defined $ENV{RR_MAC_PASS} && length $ENV{RR_MAC_PASS} or die "sin frase\n";
    my $k = pack("H*", hmac_sha256_hex("radarrisas-backup-mac-v1", $ENV{RR_MAC_PASS}));
    open(my $f, "<:raw", $ENV{RR_MAC_FILE}) or die "no se puede leer\n";
    local $/; my $d = <$f>; print hmac_sha256_hex($d, $k), "\n";'
}

# mac_verify ARCHIVO: exige ARCHIVO.mac con «hmac-sha256 <hex>» coincidente.
mac_verify() {
  local want got
  [ -f "$1.mac" ] || { echo "Sin autenticación (.mac): archivo rechazado"; return 1; }
  want="$(sed -n 's/^hmac-sha256 \([0-9a-f]\{64\}\)$/\1/p' "$1.mac")"
  got="$(mac_file "$1")" || { echo "No se pudo calcular el HMAC"; return 1; }
  [ -n "$want" ] && [ "$want" = "$got" ] || { echo "HMAC no coincide: archivo alterado o ajeno, rechazado"; return 1; }
}
