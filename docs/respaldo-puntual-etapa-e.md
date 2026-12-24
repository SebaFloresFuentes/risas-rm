# Respaldo puntual antes de promover la etapa E (preparado, NO ejecutado)

Un solo respaldo cifrado de producción y su restauración aislada, antes de
aplicar las migraciones de E (`docs/etapa-e-promocion.md`, paso 1). No
instala el sistema de respaldos: sin `install.sh config`, `launchd`, iCloud,
kit de recuperación ni Healthchecks. Reutiliza
`scripts/backup/radarrisas-backup.sh` con una configuración propia de un
solo uso.

## Qué usa (todo ya existe) [C, 2026-12-08]

| Pieza | Ubicación |
|---|---|
| Contraseña de `postgres` | Llavero, servicio `radarrisas-prod-db`. Conexión `verify-full` de solo lectura comprobada a las 13:07Z |
| Certificado de cifrado (válido hasta 2036) y clave privada cifrada | `~/RadarRisas-backups/production/selfbackup/keys/` |
| Frase de paso (descifrado y HMAC) | Llavero, servicio `radarrisas-backup-key` |
| CA de Supabase (huella `807025ad…cafa`, comprobada por el script) | `~/RadarRisas-backups/staging/c3-v1-*/supabase-ca.crt` |
| Docker con `postgres:17-alpine` | Local |

## Qué hace

1. **Volcado de solo lectura** (`REPEATABLE READ READ ONLY`, una sola
   instantánea) de `public`, `private`, `supabase_migrations` y `auth`, de
   los roles sin contraseñas y de los trabajos `pg_cron`. El manifiesto
   incluye el recuento y la huella md5 de cada tabla, que también sirven
   como referencia de los campos editoriales del paso 1 de E.
2. **Cifrado** con el certificado público (AES-256) y **HMAC-SHA256**.
3. **Restauración aislada automática** (primera ejecución): verifica el
   HMAC, descifra y restaura en Docker `--network none`. Exige que el
   recuento y la huella de **todas** las tablas coincidan con el
   manifiesto.

## Procedimiento (el propietario; cada paso con autorización)

Hacerlo fuera de los minutos :13, :17 y :41 UTC, con Docker Desktop
abierto y justo antes de la ventana de migraciones.

1. Crear la configuración de un solo uso. No toca la base:

   ```bash
   D=~/RadarRisas-backups/production/pre-e && mkdir -p "$D" && chmod 700 "$D" && cp "$(ls ~/RadarRisas-backups/staging/c3-v1-*/supabase-ca.crt | tail -1)" "$D/supabase-ca.crt" && K=~/RadarRisas-backups/production/selfbackup/keys && printf '%s\n' "PROJECT_REF=jfvvawackvodlvhrcndl" "PGHOST_POOLER=aws-1-us-west-2.pooler.supabase.com" "DEST=$D" "CERT=$K/cert.pem" "KEY=$K/key.pem" "CA_FILE=$D/supabase-ca.crt" "KEYCHAIN_DB_SERVICE=radarrisas-prod-db" "KEYCHAIN_KEY_SERVICE=radarrisas-backup-key" "KEYCHAIN_HC_SERVICE=" "OFFSITE_DIR=" > "$D/backup.conf" && chmod 600 "$D/backup.conf"
   ```

2. Respaldo y restauración de prueba. Solo lee producción:

   ```bash
   scripts/backup/radarrisas-backup.sh --force ~/RadarRisas-backups/production/pre-e/backup.conf
   ```

3. Comprobar el resultado:

   ```bash
   ls -l ~/RadarRisas-backups/production/pre-e/archive/ && cat ~/RadarRisas-backups/production/pre-e/state/last-verified
   ```

   Debe aparecer un par `radarrisas-jfvvawackvodlvhrcndl-<fecha>.tar.p7m` +
   `.mac`, y `last-verified` debe nombrar ese archivo. Si la restauración
   falla, **no se promueve E**.
4. Anotar en `STATUS.md`:
   - nombre y sha256 del archivo (`archive/index.jsonl`);
   - número de tablas;
   - recuentos de `events` (activos y archivados) y de `event_candidates`.

## Limitaciones aceptadas

- **Una sola copia, en este Mac.** Protege frente a un error de las
  migraciones, no frente a la pérdida del Mac. Para eso habría que copiar
  aparte `key.pem` y la frase de paso, y eso se aplaza.
- **Sin rotación ni repetición automática.** Es un respaldo de un solo uso.
- **No cubre la configuración fuera de la base:** Auth, claves, secretos de
  GitHub y Vercel. Las migraciones de E no la tocan.
- **La restauración se valida en local**, no en un proyecto Supabase.
  Comprueba los datos, no los servicios gestionados.

## Uso en caso de fallo de E

Ver `docs/respaldo-produccion.md`, § 7 A: restaurar solo las tablas
afectadas, en una transacción y con autorización. Nunca un `DROP` masivo.
Las migraciones de E son aditivas y no borran datos, así que lo previsible
es no necesitarlo.
