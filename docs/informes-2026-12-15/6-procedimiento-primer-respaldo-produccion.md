# Procedimiento: primer respaldo restaurable de producción (PREPARADO, NO EJECUTADO)

Proyecto `jfvvawackvodlvhrcndl`. Reutiliza `scripts/backup/radarrisas-backup.sh` con una configuración de un solo uso (`docs/respaldo-puntual-etapa-e.md`). Nada de esto se ha ejecutado; requiere autorización expresa del propietario.

## 1. Alcance y exclusiones
Incluye (solo lectura, `REPEATABLE READ READ ONLY`, una única instantánea): esquemas `public`, `private`, `supabase_migrations`; `auth` (esquema y datos: contiene usuarios y hashes, por eso solo se guarda cifrado); roles sin contraseñas; trabajos `pg_cron`; manifiesto con recuento y md5 por tabla.
No incluye: objetos de Storage, configuración de Auth (proveedores, URL, plantillas), claves y secretos (Supabase, GitHub, Vercel, Cloudflare), Edge Functions, esquemas gestionados (`storage`, `realtime`, `vault`, etc.), contraseñas de roles. Un respaldo parcial nunca es respaldo completo (directiva económica): esto cubre los datos de la aplicación, no los servicios gestionados.
Nunca escribe en la base ni en GitHub. Sin `supabase db push`.

## 2. Requisitos previos (comprobar sin leer secretos)
```bash
ls -l ~/RadarRisas-backups/production/selfbackup/keys/        # cert.pem y key.pem, modo 600
security find-generic-password -s radarrisas-prod-db >/dev/null && echo ok-db
security find-generic-password -s radarrisas-backup-key >/dev/null && echo ok-key
docker info >/dev/null && docker image ls | grep postgres:17-alpine
df -h ~ | tail -1     # >2 GiB libres
date -u +%M           # NO empezar en los minutos :12-:14, :16-:18, :40-:42 UTC (ciclos de GitHub)
```
Llavero: puede pedir contraseña del Mac la primera vez; es la de usted. No pegar secretos en el chat.

## 3. Comandos previstos
Paso 1 — configuración de un solo uso (local, no toca la base):
```bash
D=~/RadarRisas-backups/production/pre-e && mkdir -p "$D" && chmod 700 "$D" && cp "$(ls ~/RadarRisas-backups/staging/c3-v1-*/supabase-ca.crt | tail -1)" "$D/supabase-ca.crt" && K=~/RadarRisas-backups/production/selfbackup/keys && printf '%s\n' "PROJECT_REF=jfvvawackvodlvhrcndl" "PGHOST_POOLER=aws-1-us-west-2.pooler.supabase.com" "DEST=$D" "CERT=$K/cert.pem" "KEY=$K/key.pem" "CA_FILE=$D/supabase-ca.crt" "KEYCHAIN_DB_SERVICE=radarrisas-prod-db" "KEYCHAIN_KEY_SERVICE=radarrisas-backup-key" "KEYCHAIN_HC_SERVICE=" "OFFSITE_DIR=" > "$D/backup.conf" && chmod 600 "$D/backup.conf"
```
Antes: confirmar el host del pooler en Supabase → Connect (hoy [I], por metadatos de la CLI de una sesión anterior).
Paso 2 — respaldo y restauración de prueba (lee producción):
```bash
cd ~/Desktop/risas-rm && scripts/backup/radarrisas-backup.sh --force ~/RadarRisas-backups/production/pre-e/backup.conf
```
Paso 3 — comprobación:
```bash
ls -l ~/RadarRisas-backups/production/pre-e/archive/ && cat ~/RadarRisas-backups/production/pre-e/state/last-verified && tail -30 ~/RadarRisas-backups/production/pre-e/logs/backup-*.log
shasum -a 256 ~/RadarRisas-backups/production/pre-e/archive/*.p7m
```
La clave privada no es necesaria para respaldar, sí para la restauración de prueba (el script la usa con la frase del Llavero).

## 4. Tiempo estimado [I, no medido]
Base pequeña (export JSON parcial de 580 KB; ~1 000 observaciones, 28 eventos): volcado y cifrado < 1 min; arranque de Docker y restauración aislada 2–4 min (imagen ya descargada). Total previsto 3–6 min. Si supera 15 min, detener y revisar el registro.

## 5. Cifrado y almacenamiento
`openssl smime` con el certificado público (AES-256-CBC, el de macOS no ofrece AEAD) + HMAC-SHA256 con clave derivada de la frase de paso (Llavero `radarrisas-backup-key`). Texto plano solo en directorio temporal 0700, borrado al terminar. Resultado: `radarrisas-jfvvawackvodlvhrcndl-<fecha>.tar.p7m` + `.mac` en `production/pre-e/archive/` (0700). Una sola copia en este Mac hasta cumplir §8.

## 6. Verificación de integridad
1. HMAC comprobado antes de descifrar; un archivo alterado, sin `.mac` o fabricado con el certificado se rechaza.
2. sha256 del archivo registrado en `archive/index.jsonl` y en `STATUS.md`.
3. Recuento y md5 de **todas** las tablas de la restauración == manifiesto; cualquier diferencia = fallo.
4. Registrar en `STATUS.md`: nombre, sha256, número de tablas, `events` (activos/archivados), `event_candidates`, `event_commercial_observations`.

## 7. Ensayo de restauración en entorno local aislado
Automático en la primera ejecución: Docker `--network none`, `postgres:17-alpine`, descifrado con `key.pem` + frase del Llavero, `pg_restore` y comparación con el manifiesto. Repetible sin volver a leer producción:
```bash
scripts/backup/radarrisas-backup.sh --restore-test-only ~/RadarRisas-backups/production/pre-e/backup.conf
```
Si falla: no se promueve E, no se reintenta a ciegas; se revisa el registro y se informa. Limpieza si hay que abortar: borrar solo `production/pre-e/` (nada se escribió en producción) y contenedores `rr-*` que haya creado el script.

## 8. Copia de la clave fuera del Mac (decidir antes de ejecutar)
La frase de paso **nunca** va junto a `key.pem`.
| Opción | Qué | Ventaja | Riesgo |
|---|---|---|---|
| A (recomendada) | `scripts/backup/install.sh recovery-kit /Volumes/DISCO/RadarRisas` en disco externo/USB; frase en app Contraseñas o en papel guardado aparte | Coste 0; kit documentado (`LEEME.txt`); se niega a escribir en el disco interno | Hay que tener el disco; probar la restauración desde él |
| B | A + copia cifrada del archivo `.p7m`/`.mac` en iCloud Drive (cuota gratuita) | Copia fuera de casa | Depende de la cuenta Apple; la clave sigue necesitando el kit |
| C | `key.pem` (ya cifrada con frase) en gestor de contraseñas como adjunto | Sin hardware | Concentra clave y frase en un proveedor si se guardan juntas: no hacerlo |
Sin kit, la pérdida del Mac hace el respaldo irrecuperable. Recomendación: A antes de la ventana de migraciones de E, B opcional.

## 9. Autorización que se solicita
(a) ejecutar pasos 1–3 (lectura de producción, ventana y hora que usted fije); (b) la opción de §8. No se ejecuta nada hasta su respuesta. Este respaldo no sustituye al previo a E si pasa tiempo o producción cambia de forma significativa.
