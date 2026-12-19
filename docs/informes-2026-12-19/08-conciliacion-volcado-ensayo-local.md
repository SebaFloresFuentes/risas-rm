# Conciliación de producción, volcado restaurable y ensayo local (2026-12-19)

Sin escrituras en producción ni en staging; sin migraciones remotas; sin commits ni push.
Etiquetas: **[C]** comprobado hoy.

## FASE 1 — Conciliación de solo lectura **[C]**
Consulta SELECT-only (catálogo) sobre `jfvvawackvodlvhrcndl`.
- Los **74 elementos** (26 funciones, 8 tablas, 40 columnas; 22 migraciones): **74 AUSENTE, 0 presentes, 0 existentes distintos, 0 indeterminados**. Producción no tiene ninguno de ellos aunque falte en el historial.
- `supabase_migrations.schema_migrations`: 6 versiones (240000, 250001–250005), idéntico al `production-migrations.json` real.
- Catálogo real (8 funciones, 15 índices, 7 políticas, 6 tablas con RLS/propietario/ACL, 1 trigger) comparado contra la reconstrucción local baseline + 6 migraciones: **idéntico** (hash MD5 de definiciones, propietarios, ACL, config).
- Archivado: un único job pg_cron id 1 (`5 * * * *`, `SELECT public.archive_expired_events();`, activo, usuario postgres); v1 definer/ACL postgres+radarrisas_automation; v2 ausente. Extensiones: pg_cron 1.6.4, supabase_vault 0.3.1, pgcrypto, uuid-ossp, pg_stat_statements.
- Ninguna discrepancia corregida. Clasificación del conjunto: 74 Ausente; 6 migraciones Existente y compatible; resto del catálogo Existente y compatible.

## FASE 2 — Volcado restaurable **[C]**
- `prod-rehearsal-v2.sh dump` (copia revisada del original; cambios: servicio de Llavero `radarrisas-prod-db`, documentado en STATUS.md, porque el original apuntaba a un servicio inexistente; y la garantía de solo lectura pasa a ser la transacción `READ ONLY` explícita, porque el pooler ignora las opciones de arranque). Operaciones remotas: `begin transaction read only`, SELECT de huella y `pg_dump` (lectura). Huella antes == después (producción no cambió).
- Destino `~/RadarRisas-backups/production/prod-copy-20261219T145453Z/` (fuera del repo, 0700, archivos 0600), 286.779 bytes, SHA-256 verificado, 43 GiB libres.
- Restaurado y comparado: events 29, events_archive 5, event_candidates 26, observaciones comerciales 1.214, admin_users 1, principals 1, schema_migrations 6: huellas idénticas.
- Cobertura: esquemas public, private, auth, supabase_migrations (datos, funciones, ACL, políticas, índices, triggers, historial). **No cubre**: esquema `cron` (el job se recrea a mano), roles y membresías globales, configuración de extensiones, supabase_vault/secretos, storage, realtime, ni objetos gestionados por Supabase. El volcado incluye `auth` (hashes de usuarios): sensible, mantener 0700 y no copiar.
- Un intento previo abortó (guardia de sesión) y dejó la carpeta vacía `prod-copy-20261219T145436Z` solo con la CA.

## FASE 3 — Ensayo local (contenedores sin red) **[C]**
1. Copia real restaurada (postgres:17): consolidada aplicada sin modificar, motor MANUAL|false|{}, `mvp_date_not_confirmed` presente, anon sin publicar, campos editoriales idénticos, segunda aplicación rechazada, recuperación desde el volcado reproduce la huella.
2. Imagen Supabase (con pg_cron real), datos reales restaurados: consolidada OK; 74/74 PRESENTE; motor MANUAL|false|{} rev1, 0 decisiones; 26 candidatas sin identidad de origen (backfill sin filas que tocar); índice heredado retirado y nuevo presente; events 29/24 archivados intactos; 202612190001 (0c7dc48) aplicada, un solo job `*/15`, no archiva al aplicar; reversión restaura el job `5 * * * *` y las funciones.
3. Entorno reconstruido con datos sintéticos (29 eventos, 340 candidatas): 0 fallos; concurrencia (2 sesiones, misma identidad → 1 fila), duplicado heredado rechazado, regla de 120 min, cron real con éxito, usuario autenticado no admin rechazado, huella editorial idéntica, restauración del volcado previo = estado previo.
4. `check-production-promotion.mjs` sobre una **copia local** del JSON (49 migraciones declaradas = las 44 de la consolidada más posteriores, sin las de recuperación 010005/010006): **COMPATIBLE**, 0 faltantes. El archivo real y el control no se tocaron (siguen BLOQUEADA).
Limitaciones: la restauración de `auth` no se reproduce en la imagen Supabase (es su propio esquema); el rendimiento de pg_cron en producción real solo se mide en staging.

## FASE 4 — Diseño (sin implementar)
1. **Verificación automática MANUAL|false|{}**: paso solo lectura (script nuevo) al final de cada despliegue y como primer paso de `coordinate` en cada ciclo; consulta `radarrisas_admin_diagnose_v1`/config con el principal técnico; si modo≠MANUAL, enabled≠false o fuentes≠{} o revisión distinta de la esperada: falla cerrada, detiene el ciclo y avisa por Healthchecks. Prueba en workflow-separation y prueba de contrato.
2. **Cerrojo contra activación accidental desde /admin/control (v1.0)**: migración incremental con un trigger BEFORE UPDATE/INSERT en `automatic_publishing_config` que rechaza (código `engine_locked_v1`) modo≠MANUAL, enabled=true o fuentes≠{} mientras un pestillo en `private` (`released=false`) siga cerrado; el pestillo solo lo libera una migración autorizada por el propietario, no el RPC de administración. Parada de emergencia, diagnóstico y aprobación manual (`publish_event_candidate_reviewed_v1`) no se tocan. Reversión: retirar trigger y pestillo. Pruebas: admin intenta activar → rechazo; no admin → 42501; aprobación manual y parada intactas; paridad de historial.

## Registro aceptado por el propietario (2026-12-19) **[C]**
- Los 74 elementos están realmente ausentes en producción (catálogo real, no solo el historial).
- La consolidada funciona sobre la copia restaurada.
- El archivado nuevo (`202612190001`, 0c7dc48) y su reversión funcionan.
- El control de promoción local (copia del JSON) da COMPATIBLE; el control real sigue BLOQUEADO.
- Alcance del volcado: **no es una recuperación integral de la plataforma Supabase**. Es un `pg_dump` de cuatro esquemas (public, private, auth, supabase_migrations). No cubre `cron`, roles globales, configuración de extensiones, secretos de vault, storage, realtime ni objetos gestionados por Supabase.
- Protección: fuera de Git, sin copiar ni compartir; 20 archivos 0600 y 3 directorios 0700 comprobados uno a uno en `prod-copy-20261219T145453Z` (más la carpeta vacía `…145436Z`). No se generó otro respaldo.

## Script `prod-rehearsal-v2.sh` (separado del original hasta su revisión)
Diferencias frente al original: (1) servicio de Llavero `radarrisas-prod-db` (aceptado); (2) la guardia de sesión por `PGOPTIONS` se sustituye por una comprobación dentro de una transacción de solo lectura.
Garantía de solo lectura por operación remota, sin depender de opciones de arranque:
| Operación | Garantía |
|---|---|
| Comprobación previa | `begin transaction read only; show transaction_read_only; rollback;` debe devolver `on` o el script aborta |
| Huellas (antes/después) | `fingerprint.sql` abre `begin transaction read only` y solo contiene SELECT (revisado: sin INSERT/UPDATE/DELETE/DDL) |
| `pg_dump` | abre siempre su transacción `REPEATABLE READ, READ ONLY`; solo emite lecturas de catálogo y `COPY ... TO` |
| Coherencia | huella antes == después, si no se descarta el volcado |
`PGOPTIONS` se mantiene solo como defensa adicional, no como garantía. Esta revisión no hizo nuevas conexiones a producción.
