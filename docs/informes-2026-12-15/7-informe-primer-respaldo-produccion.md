# Informe de ejecución: primer respaldo de producción (2026-12-15)

## Previos [C]
- Host/puerto/base/proyecto confirmados por el propietario en Connect: `aws-1-us-west-2.pooler.supabase.com`, 5432, `postgres`, `jfvvawackvodlvhrcndl`. La CA se verifica por huella y la conexión es `verify-full`.
- Mantenimiento de Supabase del 15-12 (11:15–12:15): afecta Dashboard, Management API y creación/redimensionado de proyectos; Connection Pooler y base de datos figuran sin incidentes. La ejecución terminó bien.
- Sin ejecuciones de GitHub en curso/cola ni PR abiertos. Migraciones de producción: no verificadas por el conector (falló); el manifiesto del respaldo las incluye.
- Pendrive KINGSTON: FAT32, 62 GB, vacío salvo carpetas del sistema, escribible. FAT32 no admite permisos: por eso solo se guardó material cifrado.

## Ejecución [C]
- Paso 1: configuración local `production/pre-e/backup.conf` (0600). Paso 2: `radarrisas-backup.sh --force`. Paso 3: comprobación.
- Inicio 14:29:37Z, fin 14:31:07Z: **90 s** (respaldo + restauración aislada; estimado 3–6 min).
- Solo lectura en producción; escrituras solo en `~/RadarRisas-backups/` y el pendrive.

## Resultado [C]
- Archivo: `radarrisas-jfvvawackvodlvhrcndl-20261215T1431Z.tar.p7m` (+ `.mac`), 292 522 bytes, 34 tablas.
- sha256 `1b5b7a46bc9e7162a609eb7404a3fef1fa47797dad5cf40ba9c9fc12c122883c`.
- Ubicaciones: `~/RadarRisas-backups/production/pre-e/archive/` y `/Volumes/KINGSTON/RadarRisas/01-Backups-Produccion/` (copia idéntica, `cmp` correcto).
- `last-verified` nombra ese archivo.
- Integridad: HMAC correcto; 34 tablas con recuento y huella md5 idénticos al manifiesto; `public.events` = 29 (el export parcial del 14-12 daba 28: cambio posterior a ese export, no investigado; sin escrituras mías).
- Restauración de prueba aislada (Docker, `--network none`): correcta en el Mac (primera ejecución) y de nuevo **desde el pendrive con la `key.pem` del kit**, en recuperación manual, 5 s.

## Pendrive (opción A)
`RadarRisas/{01-Backups-Produccion, 02-Kit-Recuperacion, 03-Documentacion, 04-Codigo-Fuente, 05-Verificacion}`: archivo cifrado, kit (clave privada cifrada con frase, certificado, CA, scripts, LEEME), documentación, `git archive` de `929c61f` (sin `.env`) y `SHA256SUMS.txt` (17 archivos). La frase de paso NO está en el dispositivo (Llavero `radarrisas-backup-key`). Sin formatear ni borrar nada preexistente; retiré los `._*` de metadatos que macOS creó en FAT32 dentro de `RadarRisas/`.

## Alcance y exclusiones
Incluye `public`, `private`, `supabase_migrations`, `auth` (esquema y datos), roles sin contraseñas y trabajos `pg_cron`. Excluye Storage, configuración de Auth, secretos (Supabase, GitHub, Vercel, Cloudflare), Edge Functions y esquemas gestionados.

## Advertencias
- La clave privada y la frase aún tienen una sola vía cada una: la frase debe guardarla usted en la app Contraseñas o en papel (no verificado por mí).
- Copia única del archivo en este Mac + pendrive; sin respaldos periódicos (no instalados).
- Antes de promover E conviene un respaldo nuevo si producción cambia.

## Para dar el respaldo por restaurable
Hecho: restauración aislada exitosa (Mac y pendrive). Pendiente: (1) confirmar que la frase está guardada fuera del Mac; (2) probar el kit en otra máquina o tras reiniciar sin la clave local (opcional); (3) restaurar en un proyecto Supabase solo si se decide (no cubierto); (4) repetir antes de las migraciones de E.
