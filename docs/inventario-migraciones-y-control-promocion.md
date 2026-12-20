# Inventario definitivo de migraciones y análisis del control de promoción (2026-12-19)

`supabase/migrations/` contiene **54** archivos; el control de promoción trabaja con **52** declarables: se excluyen `202612010005` y `202612010006` (recuperación de C.2, efecto neto nulo; no se promueven a producción).

| Grupo | Archivos | Producción | Staging |
|---|---|---|---|
| **Originales** (referencia + 5 incrementos ya en producción) | `202611240000` baseline, `202611250001`–`202611250005` (6) | Ya aplicadas (`schema_migrations` = 6 versiones) | Aplicadas |
| **Incluidas en la consolidada** `202612080001` | 45 archivos `202611260001`–`202612070004`: 39 íntegras + 6 «omitidas» cuyo efecto final está en las definiciones finales (`010002`, `010003`, `010004`, `010013` por parche de sustitución; `010005`, `010006` efecto neto nulo) | Se aplican con la consolidada (74 elementos ausentes hoy) | Aplicadas una a una (versionadas) |
| **Archivado** | `202612190001_archive_finished_cron` (+ reversión) | Tras la consolidada | No aplicada; requiere `pg_cron` (ausente) |
| **Cerrojo** | `202612200001_engine_lock_v1` (+ reversión + plantilla de desbloqueo en `drafts/`) | Tras el archivado | No aplicada |
| **D5-sync/E0.2** | `202612200002_identity_sync_d5_e02` (+ reversión) | Instalación nueva | Objetos ya instalados con el borrador; **solo registrar** (36 huellas) |
| **Revocación** | `202612200003_revoke_direct_config_setter` (+ reversión en `supabase/rollback/`; incorporada el 2026-12-20, sin declarar aplicada) | Tras D5-sync; retira EXECUTE de la RPC directa de configuración a `authenticated` (paridad con staging, `20261213013840`) | No (staging la recibió como `20261213013840`) |
| **Solo staging / divergentes** | `202612010005`, `202612010006` (recuperación C.2, en la cadena de staging, no en producción); `202612080101` (regla de año inferido, `drafts/`, bloqueada); `20261213013840` (revoca EXECUTE de la RPC de configuración de bajo nivel; sin archivo en el repositorio); el borrador D5-sync aplicado por `e1-apply.sh` (sin versión) | No | Aplicadas |
Total: 6 + 45 + 4 = 55 archivos (el 20-12 se incorporó `202612200003`; las cifras de 54 y 52 de arriba corresponden al 19-12).

## ¿Exige el control de promoción los objetos indispensables? **Sí, comprobado** [C]
Con una copia local del manifiesto (declarando 52 migraciones) el control da COMPATIBLE. Retirando una a una las migraciones nuevas de la lista declarada, el control **bloquea** en cada caso y nombra los objetos: sin cerrojo → `radarrisas_engine_lock_status_v1` (usada por el panel), la guardia, la tabla del cerrojo y los dos disparadores; sin identidad → 7 funciones, la tabla `event_candidate_identity_syncs` y los 4 disparadores; sin archivado → `private.radarrisas_archive_finished_v1` (referenciada por la RPC v2). Con el manifiesto real (6 migraciones) sigue BLOQUEADO, como corresponde.
**Lo que el control NO puede comprobar** (análisis estático de archivos, nunca consulta la base): existencia real del trabajo `pg_cron` y su programación; que los disparadores estén `ENABLE ALWAYS`; que el catálogo de producción coincida con lo declarado; que se haya ejecutado `check:engine-lock` tras el despliegue.

## Propuesta de modificación independiente (NO aplicada; para revisión)
1. `check-production-promotion.mjs`: añadir al manifiesto un campo `requiredMigrations` (las tres versiones nuevas y la consolidada) y bloquear si alguna falta en `applied`, de modo que el bloqueo no dependa de que el código haga referencia a sus objetos (hoy el archivado y D5-sync se detectan solo de forma indirecta).
2. Un modo `--catalogue <archivo>` de solo lectura que compare un resultado de `fingerprint.sql`/inventario del catálogo real (obtenido por el propietario) con lo declarado; sin conexiones desde el script.
3. Un campo `postDeployCheck` en el manifiesto con fecha y resultado de `check:engine-lock` que el control exija en la fase de cierre (documental, no automatizable sin credenciales).
4. Tras aplicar en producción, actualizar `production-migrations.json` en el mismo commit que `STATUS.md`.
Pruebas necesarias: las del control existente, más casos de manifiesto sin cada versión requerida. Estimación: 0,5 día + revisión.
