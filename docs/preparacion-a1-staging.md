# Preparación de la fase A1 (habilitar pg_cron en staging) — PREPARADA, NO EJECUTADA

Nada de lo siguiente se ha ejecutado. Orden: **(1) comprobar Cron en el panel → (2) respaldo → (3) integridad → (4) ensayo de restauración local → (5) entregarme los resultados → autorización de A1 → resultados de A1 → autorización de A2a → A2b → A3 (una por fase).**
Credenciales: el script lee la contraseña del Llavero (`radarrisas-staging-db-password`) en memoria; no se imprime ni se guarda en Git. Todas las rutas de respaldo están fuera del repositorio (`~/RadarRisas-backups/staging/`, 0700). Nunca copie el respaldo a iCloud ni a otro disco sin cifrar.

## 1. Comprobar en el panel que Cron está disponible (sin activarlo)
1. Abra el proyecto **staging** (`stckxqupsgcaifpwpshv`) en el panel de Supabase. Confirme en la cabecera el nombre y el ref del proyecto.
2. *Integrations* → **Cron** (módulo «Cron Postgres Module»). Debe mostrar la pantalla de instalación con el interruptor/botón para habilitar. **No lo active.**
3. *Database* → *Extensions* → busque `pg_cron`: debe aparecer con versión 1.6.4 y el interruptor apagado. No lo active.
4. *Organization* → *Billing*: anote el plan (debe ser Free) y que el tope de gasto (*Spend cap*) está activado. Si aparece cualquier cargo o aviso de plan para Cron/extensiones, **deténgase** y avíseme.
5. Entregue: captura o texto de los pasos 2–4. Si el módulo exige un plan de pago, A1 no se ejecuta.

## 2. Requisitos locales
```bash
docker info >/dev/null 2>&1 && echo "docker ok"
security find-generic-password -s radarrisas-staging-db-password >/dev/null 2>&1 && echo "llavero ok"   # no muestra la contraseña
df -h ~ | tail -1                                      # al menos 1 GB libre (el volcado esperado es de pocos MB)
cd ~/Desktop/risas-rm-integracion-conjunta && git status --short | wc -l && git rev-parse HEAD   # 0 cambios; anote el hash completo
gh run list --status in_progress --limit 5 && gh run list --status queued --limit 5               # ningún flujo [staging]
```
Evite los minutos :13, :17 y :41 UTC (ciclos de producción) y cualquier despacho de staging mientras dura el respaldo.

## 3. Generar el respaldo restaurable (solo lectura sobre staging)
```bash
cd ~/Desktop/risas-rm-integracion-conjunta
P0_RESPALDO_AUTORIZADO=si-autorizado-por-el-propietario bash supabase/drafts/staging-application/p0-backup.sh <HASH_COMPLETO>
```
Hace: guardias (commit limpio, sin flujos `[staging]`, CA fijada por huella, `verify-full`); sesiones con `default_transaction_read_only=on`; línea base `p0-preflight.sql` antes y después; `pg_dump -Fc` de `public`, `private` y `supabase_migrations`; ids de `auth.users` (sin hashes); roles sin contraseñas; `toc.txt`; `SHA256SUMS`. Si staging cambia durante el volcado, falla y hay que repetirlo. Alcance y límites: no cubre roles globales ni servicios gestionados de Supabase (Auth, Storage); no cambia nada en staging.

### Alcance del respaldo y limitaciones de restauración
**Qué cubre (todo lo que modifican las fases P0 en la base):** esquemas `public`, `private` y `supabase_migrations` con datos, funciones, disparadores, políticas y permisos (ACL):
- A2a/revert-a2: las tres funciones heredadas de archivado (`archive_expired_events`, `radarrisas_archive_expired_events_v1`, `radarrisas_archive_finished_performances_v2`) y su ACL; la fila de `schema_migrations`.
- A2b: `events.archived_at` y `updated_at` (y todo el contenido de `events`).
- Cerrojo (A4): tabla/funciones/disparadores sobre la configuración y su historial; configuración y decisiones.
- A5: `schema_migrations`.
- Objetos que **crean** las fases y no existen hoy (extensión `pg_cron`, esquema `cron`, job, función `private.radarrisas_archive_finished_v1`, tabla del cerrojo) no necesitan respaldo: se retiran con las reversiones (`p0-pgcron-disable.sql`, `revert-a2`, rollback 200001).
**Qué NO cubre (límites documentados):**
- `auth.users`: no se vuelca (contiene hashes de contraseña). Solo se guardan los **ids** para reponer las claves foráneas en un ensayo; en una recuperación real, `auth` sigue vivo en el servidor (las fases P0 no lo tocan). No sirve para recuperar usuarios, contraseñas ni sesiones.
- Roles globales: `pg_dump` por esquema no incluye roles ni membresías; `roles.txt` los documenta sin contraseñas (nombre, `login`, `super`, `inherit`, `bypassrls`, membresías) y el ensayo los recrea como `NOLOGIN` sin contraseña. Una recuperación real exige que existan `anon`, `authenticated`, `service_role`, `radarrisas_automation` y `radarrisas_verifier` (existen en staging).
- Servicios gestionados por Supabase (Auth, Storage, Realtime, Edge Functions, Vault, secretos del proyecto, ajustes del panel): fuera del alcance; no los modifican las fases P0.
- El ensayo de restauración **no requiere ninguna contraseña real de usuarios ni secretos**: usa un contenedor local sin red, ids sin hashes (comprobado: `p0-backup-verify.sh` rechaza un CSV con columnas extra y un volcado con datos de `auth`).

## 4. Comprobar la integridad
```bash
bash supabase/drafts/staging-application/p0-backup-verify.sh ~/RadarRisas-backups/staging/p0-respaldo-<FECHA>
```
Debe terminar en `INTEGRIDAD OK`: SHA-256 de todos los archivos; permisos 0700; línea base antes/después idénticas; motor `MANUAL|false|{}` rev54; el volcado legible por `pg_restore --list` y con datos de eventos, candidatas, configuración e historial, decisiones, vínculos y sincronizaciones de identidad y `schema_migrations`.

## 5. Ensayo de restauración local (sin red, sin credenciales)
```bash
bash supabase/drafts/staging-application/p0-backup-rehearse.sh ~/RadarRisas-backups/staging/p0-respaldo-<FECHA> --ensayar-cadena
```
Levanta un contenedor Supabase local sin red; recrea roles y ids de `auth.users`; restaura el volcado; exige que **todas las huellas coincidan** con las de staging (editorial, candidatas, vínculos, sincronizaciones, decisiones, configuración, historial, migraciones, D5-sync); y con `--ensayar-cadena` ensaya sobre esa copia las fases P0 (pg_cron → 190001 con job pausado → primer ciclo → activación → cerrojo → catálogo → registro de `202612200002`). Termina en `ENSAYO DE RESTAURACIÓN OK`. El contenedor se elimina solo.

Probado [C] con un respaldo sintético tipo staging (copia de producción + consolidada + D5-sync): `scripts/test-staging-backup-local.mjs` 6/6 (incluye un volcado alterado y un motor distinto, que deben fallar). `p0-backup.sh` remoto no se ha ejecutado de extremo a extremo; solo se probó que sin autorización no hace nada.

## 6. Qué debe entregarme antes de autorizar cada fase
Las fases se ejecutan con `p0-staging.sh a1|a2a|a2b|a3|a3-observe|lock|register` (una autorización por fase; ver `docs/procedimiento-aplicacion-staging-v1.md`). Antes de **A1**: (a) resultado del panel (§1); (b) hash del commit usado; (c) salida de `p0-backup.sh` (ruta, SHA-256 del volcado y tamaño), **sin** contraseñas; (d) salida completa de `p0-backup-verify.sh`; (e) salida de `p0-backup-rehearse.sh --ensayar-cadena`; (f) confirmación de que no había flujos `[staging]`; (g) `preflight-before.txt` (puedo compararlo con la línea base de hoy: 43 eventos, 27 archivados, `fp_events_editorial 69ce9243…`, motor rev54, `cron_jobs|n/a`).
Antes de **A2a**: lo anterior más la salida de A1 (estado S1, `cron_jobs|0`, huellas editoriales idénticas). Antes de **A2b**: la salida de A2a (estado S2, job inactivo, versión registrada) y la fase `eligible` revisada. Antes de **A3**: la evidencia de A2b (marca y ids archivados, estado S3) y un `eligible` nuevo.
Después de cada fase le pediré el siguiente `preflight` para verificar y autorizar la siguiente.
