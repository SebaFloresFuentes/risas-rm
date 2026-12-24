# Matriz de promoción (22 migraciones / 74 elementos), plan del motor desactivado y orden (19-12-2026)
Solo local, sin commit, sin consultas externas nuevas. **[C]** comprobado hoy; **[I]** informado/inferido. No se modificó `check-production-promotion.mjs` ni `production-migrations.json`.

## 0. Hallazgos clave
1. **Ya existe una migración consolidada** `supabase/consolidated/202612080001_production_consolidation.sql` (2.540 líneas, una sola transacción, `lock_timeout 5s`, `statement_timeout 300s`) que reúne las 22 migraciones señaladas **y** el resto de la cadena hasta `202612070004` (44 de 46; omite el par de recuperación `0005/0006` y sustituye los parches de texto por las definiciones finales). **[C]** `build-production-consolidation.mjs --check` (hoy, sobre `ec7762a`): **paridad idéntica** con la cadena de staging (462 líneas de comparación; funciones con ACL, tablas, disparadores, políticas, restricciones, índices). No incluye `202612190001` (cron), que va aparte y después.
2. **Ausente vs existente sin registrar:** el control compara contra `production-migrations.json` (declaración **[I]**), no contra la base. Evidencia real parcial (consulta de solo lectura del 19-12): v2 de archivado **ausente**, v1 y heredada presentes; 29 eventos. Para los demás elementos **no se asume nada**: se preparó `06-conciliacion-produccion-solo-lectura.sql` (74 comprobaciones de catálogo: 40 columnas, 26 funciones, 8 tablas → PRESENTE/AUSENTE; sin leer datos), **no ejecutado**: requiere tu autorización. La consolidada es estricta (`create table/function` sin `if not exists` en objetos nuevos): si un objeto ya existiera, **fallaría entera y revertiría todo**, es decir, falla cerrada, sin daño.
3. **Cambios de datos reales en la cadena:** `202611270012` hace `UPDATE` de `event_candidates` (copia `event_date/time` → `source_event_date/time`) y cambia índices; `202611270011` elimina el índice único heredado `event_candidates_unique_ticket_datetime_idx` (sustituido por un disparador serializado + índice nuevo). Son los únicos pasos no puramente aditivos; ninguno toca campos editoriales de `events`.

## 1. Matriz
Estado en staging: **aplicadas** (STATUS/AGENTS **[I]**; la cadena completa se reproduce en local **[C]**). Producción: **no declaradas**; existencia real **[I]** hasta la conciliación. Pruebas: cadena completa + `supabase/tests/database/*.sql` + paridad **[C]**. Reversión: la consolidada es **una transacción** (si algo falla, nada queda); tras el `commit`, vías: (R1) retirar objetos nuevos —aditivo—, (R2) restaurar definición previa, (R3) restaurar desde el volcado 0700 (huella idéntica ensayada en `prod-rehearsal.sh`).
| Migración | Propósito | Depende de | Faltantes que resuelve | Objetos / permisos / RLS | Datos | Riesgo | Rev. | Clasif. |
|---|---|---|---|---|---|---|---|---|
| 202611260001 classify_candidate_history | clasificación conservadora del historial de una candidata | tablas base | 1 fn | RPC SECURITY DEFINER, claim `radarrisas_automation` | no | bajo | R1 | **v1.0** |
| 202611260004 harden_incomplete_history | control histórico también en SQL | 260001–3 | 2 fn | RPC definer | no | bajo | R2 | **v1.0** |
| 202611270001 cross_source_candidate_history | coincidencias entre fuentes = señal editorial | 260001 | 1 fn | RPC definer | no | bajo | R1 | **v1.0** |
| 202611270002 guard_candidate_publication | serializa aprobaciones; exige revisión explícita ante dudas | 270001 | 2 fn | RPC definer; el panel antiguo no puede eludir | no | medio (toca la publicación manual) | R2 | **v1.0** |
| 202611270003 shared_ticket_url_is_not_identity | URL compartida ≠ identidad | 270002 | 1 fn | RPC definer | no | medio | R2 | **v1.0** |
| 202611270005 guard_legacy_candidate_urls | disparador que protege la URL heredada | 270004 | 1 fn (+ trigger) | trigger `event_candidates_guard_legacy_url` | no | medio (trigger en ingesta) | R1 | **v1.0** |
| 202611270010 queue_weak_identity_review | bandeja de revisión de observaciones sin ID | 270004 | 1 tabla, 10 col, 1 fn | tabla + RLS (solo admin), RPC | no (tabla nueva vacía) | bajo | R1 | **v1.0** (usada por `/admin`) |
| 202611270014 ingest_original_performance | ingesta con función original; conserva correcciones | 270013 | 1 fn | RPC definer | no | medio (ruta de ingesta de producción) | R2 | **v1.0** |
| 202611270015 manual_weak_identity_candidate | solo admin convierte una observación débil en candidata | 270010 | 1 fn | RPC authenticated + admin | añade col `candidate_id` | bajo | R1 | **v1.0** |
| 202611270017 review_incomplete_source_identity | ficha incompleta no se duplica | 270014 | 1 fn | RPC definer | no | bajo | R2 | **v1.0** |
| 202611270018 queue_incomplete_source_identity | bandeja admite IDs con función incompleta | 270010 | 1 fn, 1 col | alter + RPC | no | bajo | R1 | **v1.0** |
| 202611300001 structured_event_evidence | observaciones inmutables y relaciones | tablas base | 2 tablas | 2 tablas + RLS admin-read; `restrict` a API | no (vacías) | bajo | R1 | **v1.0** |
| 202611300004 automatic_publishing_controls | config. del motor (solo controles) | 300001 | 2 tablas, 15 col, 1 fn | 3 tablas + RLS admin-read; RPC de config. (**solo admin**) | **inserta 1 fila MANUAL/false/{}** + historia | **medio** (superficie del motor) | R1 (drop) | **v1.0 por el control; motor inactivo** |
| 202611300005 independent_source_verification | cuentas verificadoras separadas | 300004 | 1 tabla | rol `radarrisas_verifier`, tabla de principales + RLS | **ninguna fila** (sin verificadores) | medio | R1 | **v1.0 por el control; inactivo** |
| 202612010001 automatic_publication_engine | RPC de publicación y decisiones | 300005 | 1 fn | tablas de vínculos/año verificado; RPC publica solo con `radarrisas_verifier` + config. habilitada; trigger de inmutabilidad | no | **medio-alto** (contiene `INSERT INTO events`) pero **inalcanzable** (ver §2) | R1/R3 | **v1.0 por el control; inactivo** |
| 202612010002 shared_informational_evaluator | evaluador informativo (definición final) | 010001 | 2 fn | funciones `private`/diagnóstico | no | bajo (informativo) | R2 | **v1.0 por el control** |
| 202612010007 admin_control_center | adaptadores del panel `/admin/control` | 010002 | 2 fn | RPC `authenticated` + admin | no | bajo | R1 | **v1.0** (decisión: panel se mantiene) |
| 202612010008 admin_revision_conflict | conflicto de revisión = PT409 | 010007 | 1 fn | RPC admin | no | bajo | R2 | **v1.0** |
| 202612070001 candidate_enrichment_suggestions | sugerencias de enriquecimiento (B1) | base | 1 tabla, 14 col, 1 fn | tabla + RLS admin; RPC admin | no (vacía) | bajo | R1 | **v1.0** (panel de sugerencias) |
| 202612070002 source_identity_transition | D5: vínculos de identidad estables | 070001, 270004 | 1 tabla, 3 fn | tabla + trigger inmutable + RLS; RPC revocación admin | no (vacía) | medio | R1 | **v1.0** |
| 202612070003 archive_finished_performances | archivado por hora (v2) | `archived_at` | 1 fn | RPC solo `radarrisas_automation` | no | bajo | R1 | **recomendable** |
| 202612070004 public_archived_event_page | ficha pública de archivadas | `archived_at` | 1 fn | RPC solo anon/authenticated, columnas limitadas | no | bajo | R1 | **recomendable** |
Conteo: 26 fn + 8 tablas + 40 col = **74** **[C]**. No hay filas «diferibles» entre las 22 (todas las exige el control); lo diferible está **fuera** de las 22: `010009–010012` y `010014` (recuperación/vinculación del verificador, solo staging, sin referencias del sitio) viajan en la consolidada por paridad; **no recomiendo fragmentarla** (rompería la paridad probada).

## 2. Plan para promover el motor SIN habilitarlo
Evidencia local **[C]** (consolidada sobre la base productiva simulada con 2 eventos sembrados):
- **Configuración inicial y persistente:** una sola fila `MANUAL | false | {} | rev 1`; la migración **falla y revierte** si no queda exactamente así (`guard` final). Tras la aplicación y tras los intentos de activación no autorizados sigue `MANUAL|false|{}`.
- **Sin publicaciones durante la aplicación:** 0 decisiones, 0 principales verificadores; huella de `events` idéntica antes/después.
- **Sin activación por no autorizados:** `authenticated` sin admin → `42501`; `anon` → `42501`; solo `authenticated` + fila en `admin_users` puede cambiar la configuración (RPC bloqueada además por revisión esperada). La RPC de publicación solo es ejecutable por `radarrisas_verifier` **y** exige un principal habilitado en `private.radarrisas_verifier_principals` (tabla creada **vacía**: nadie puede publicar aunque se habilitara el modo) **y** fuentes autorizadas **y** `enabled`.
- **Permisos y RLS mínimos:** anon/authenticated sin INSERT/UPDATE/DELETE sobre config., historial ni decisiones; RLS activa en las 5 tablas del motor; lectura solo admin.
- **Sin disparadores/trabajos que publiquen:** únicos triggers: inmutabilidad de observaciones y vínculos, guarda de URL heredada, compatibilidad `sold_out`; **ni pg_cron ni pg_net** en la migración (0 trabajos nuevos).
- **Panel:** `/admin/control` y sus RPC existen (resuelve 6 de los 74); sigue siendo lectura/edición solo admin. [I] Riesgo residual: un administrador *podría* activar el motor desde el panel → el control de **proceso** sigue siendo: nunca se activa sin tu autorización; se recomienda que el ensayo incluya un check «config = MANUAL|false|{}» automático post-despliegue y en cada ciclo.
- **Decisiones editoriales conservadas:** la consolidada no actualiza `events` ni candidatas decididas salvo el backfill `source_event_*` (campos de identidad, no editoriales); el ensayo compara la huella `editorial|` antes/después.
- **Emergencia y reversión:** (1) `supabase/rollback/disable_automation.sql`; (2) `radarrisas_admin_emergency_stop_v1` desde el panel; (3) `RADARRISAS_WRITE_ENABLED=false`; (4) restauración del volcado (R3). La existencia del esquema no autoriza activar el motor; la v1.1 exige nuevo permiso.

## 3. Ensayo local sobre copia restaurada de producción (plan; requiere TU autorización para el volcado)
Infraestructura existente **[C]**: `~/RadarRisas-backups/production/consolidation-rehearsal-scripts/prod-rehearsal.sh` (+ `fingerprint.sql`, hashes). Último volcado utilizable: `p0-f4-20261214T120721Z` es respaldo de datos, **no** el `prod-copy` restaurable que usa el ensayo → hace falta uno nuevo.
1. (Propietario, lectura de producción, `RADARRISAS_PROD_REHEARSAL_AUTHORIZED=consolidated-rehearsal`) `prod-rehearsal.sh dump`: transacción de solo lectura, huella antes/después (se descarta si cambió), 0700 + sha256.
2. Conciliación `06-…sql` (solo catálogo) en la misma ventana: decide si algún objeto ya existe.
3. `prod-rehearsal.sh rehearse`: restaura en PostgreSQL 17 **sin red**, aplica la consolidada, comprueba `engine|MANUAL|false|{}`, retención `013`, `anon_publish|false`, **huella editorial idéntica**, segunda aplicación rechazada, y recuperación (restaurar volcado = huella idéntica).
4. Sobre la copia, añadir en orden: `202612190001` (cron) con las pruebas del commit `0c7dc48`, y comprobaciones: esquema de `schema_migrations`, propietarios y permisos reales (pendiente declarado).
5. Re-ejecutar `check-production-promotion.mjs` **sobre una copia de `production-migrations.json` que declare lo aplicado en el ensayo** solo como prueba local de que el control pasa; **el archivo real no se toca** hasta tu decisión posterior a la promoción real.
6. Criterio de éxito: 0 desviaciones de huella editorial; motor intacto; reaplicación rechazada; reversión R3 idéntica; tiempo de ejecución y bloqueos dentro de los 5 s/300 s.

## 4. Orden propuesto
1. **Validación real de C** (hoy 14:00 Chile; ya autorizada).
2. **Consolidación de D5 y dependencias indispensables:** `202612070002` (D5 transición de identidad) ya está en la consolidada con paridad; la rama `local/d5-identity-sync` (borrador de sincronización, 24 archivos) se integra **después de C** y se consolida con los ensayos E1; no bloquea la promoción de esquemas (la tabla de vínculos viaja ya).
3. **Esquemas para producción:** conciliación + volcado + ensayo de la consolidada (§3), luego solicitud de ventana.
4. **Archivado automático** (`0004 → 0003 → 190001`; 0003/0004 ya viajan en la consolidada → en la práctica la consolidada aplica 0003/0004 y **solo 190001 es aparte**, tras comprobar `schema_migrations`/propietarios).
5. **F1** (3 archivos aditivos; sin conflictos; ~2 h).
6. **CATEG-01 4a** (conflicto en `independent-source-verifier.mjs`; cambia el hash del hijo → exige nueva validación en staging; ~4–6 h + 1 ciclo).
**Riesgo para el 28-12 [I]:** F1 bajo; **CATEG-01 4a medio** (consume un ciclo de staging y un día); si la promoción de esquemas (3) se retrasa, CATEG-01 es lo primero que se recorta sin afectar la seguridad. El camino crítico real es: validación C → conciliación/volcado/ensayo → ventana de producción (con respaldo restaurable) → promoción de código a `main`. Mantengo el 28-12 **condicionado** a pasar el ensayo y a tus autorizaciones.

## 5. Pendiente de ti
(a) autorizar la **conciliación de solo lectura** de 74 elementos y el **volcado de solo lectura** del ensayo; (b) confirmar que el panel `/admin/control` se mantiene; (c) tras C: decidir si integro D5 antes del ensayo.
