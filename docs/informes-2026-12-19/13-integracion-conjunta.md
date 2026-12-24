# Integración conjunta local (2026-12-19) — sin commit

**Rama/worktree:** `local/integracion-conjunta`, `~/Desktop/risas-rm-integracion-conjunta`, base `ec7762a37262c084e8d841675a15723ff9028c40`. Contenido sin confirmar: archivado `0c7dc48`, cerrojo `794989a`, D5 `e33dc50`, documentación de C `8afbb69` (aplicados con `cherry-pick -n` y `git apply --3way`; 0 conflictos) + **nuevo**: migración `202612200002` y su reversión, conciliación de staging, `scripts/test-integration-joint-local.mjs`, sección 8 del runbook y parametrización `D5_VERSIONED` de las pruebas D5.

## Ascendencia revisada
Archivado: un solo commit sobre `7c7c6ca` (ancestro de `ec7762a`). Cerrojo y D5: un commit cada uno sobre `ec7762a`. Documentación: 16 commits solo de documentación sobre `7c7c6ca` (diff `7c7c6ca..8afbb69` sin archivos de código). Nada ajeno ni duplicado. 96 duplicados `* 2.*` de iCloud (idénticos byte a byte) aparecieron sin seguimiento en el worktree y se eliminaron; no existen en el checkout principal.

## Migración 202612200002 (P0 v1.0)
Cuerpo de funciones, disparadores y tabla **idéntico byte a byte** al borrador validado (líneas 29–285 del borrador). Añadido solo envoltorio: guardias de dependencias (tablas, RPC v2, roles, columnas); **instalación nueva únicamente** (si existe cualquier objeto, aborta 55000 sin tocar nada); `lock table … share row exclusive` (concurrencia, `lock_timeout` 5 s); relleno único con aborto ante anomalías; auditoría final de permisos (sin escritura para roles de aplicación, EXECUTE, `search_path` vacío, RLS, disparadores habilitados). No cambia la consolidada ni reglas de identidad.
Reversión: retira disparadores, retira identidad solo donde es seguro, conserva el registro (no borra evidencias, decisiones ni vínculos).

## Pruebas (todas locales, PostgreSQL real sin red) [C]
Suite 540/540; lint 0 errores; `tsc` limpio; `next build --webpack` correcto; `actionlint` solo SC2337 conocidos; promoción en copia con 52 migraciones declaradas: **COMPATIBLE** (real: BLOQUEADA, sin modificar). Cerrojo 131 (cadena) y 133 (copia de producción); archivado: límites 120 min «ok» y cron 44; D5 con la migración versionada: identidad y concurrencia 62/62, E0.1 37/37, E0.2 46/46, revocación 13/13; integrada tipo staging 13/13 y **copia de producción 50/50** (consolidada → archivado → cerrojo → identidad con huella editorial intacta tras cada paso; huellas de la instalación nueva == huellas leídas de staging real; segunda aplicación rechazada; ingesta v2 con sincronización por disparador; 10 ingestas concurrentes sin duplicados; permisos; aprobación manual; parada de emergencia; activación rechazada; archivado invocable; cero decisiones automáticas; MANUAL|false|{}; reversiones; recuperación desde el volcado 29/5/26).

## Inventario definitivo de migraciones nuevas (orden)
| Versión | Contenido | Producción | Staging |
|---|---|---|---|
| consolidada `202612080001` (md5 `3af18c10…`) | cadena 52 → D5 base, motor (MANUAL|false|{}), evidencias | Aplicar (migración real autorizada) | Ya equivalente (50 versionadas + 2 fuera de cadena) |
| `202612190001` archivado cada 15 min, regla 120 min | pg_cron; requiere `202612070003` y pg_cron | Aplicar tras la consolidada | Aplicar (verificar antes pg_cron, propietarios y permisos reales) |
| `202612200001` cerrojo | guardia por disparadores + estado de solo lectura | Aplicar antes del código | Aplicar antes del código |
| `202612200002` D5-sync + E0.2 | identidad y revocación | Aplicar (instalación nueva) | **No ejecutar**: registrar con `reconcile/register-history.sql` |
Fuera de la cadena (staging): `202612080101`, `20261213013840`: documentadas, sin cambios.

## Orden exacto
**Staging** (autorización y ejecución del propietario, `--project-ref stckxqupsgcaifpwpshv`, nunca `db push`): 1 respaldo+huellas; 2 `fingerprint.sql` == esperado; 3 `register-history.sql`; 4 `202612190001`; 5 `202612200001`; 6 `npm run check:engine-lock` (0); 7 probar `/admin/control` (aviso), activación por RPC (PT423), parada de emergencia, aprobación manual; 8 fusión del código y un ciclo autorizado aparte; 9 huellas finales.
**Producción** (solo tras revisión, `check-production-promotion` sin bloqueos y autorización): 1 respaldo 0700 + conteos + huella editorial (`prod-rehearsal-v2.sh`, sin respaldos periódicos nuevos); 2 consolidada; 3 `202612190001`; 4 `202612200001`; 5 `202612200002`; 6 **`npm run check:engine-lock` obligatorio** (runbook §8); 7 fusión a `main` y despliegue; 8 comprobación posterior otra vez + `/admin/control`; 9 dry-run de discovery y verificación comercial; 10 habilitar `RADARRISAS_WRITE_ENABLED` según el procedimiento. Si algo falla antes del paso 7, detener y revertir en orden inverso.

## Reversión
Código: revert normal. `202612200002`: su reversión (conserva registro y evidencias). `202612200001`: reversión probada (no toca configuración ni historial). `202612190001`: reversión probada (archivado/cron). Consolidada: recuperación desde el respaldo (el volcado no es recuperación integral de plataforma). Parada de emergencia disponible siempre; `RADARRISAS_WRITE_ENABLED=false` ante regresión crítica.

## Riesgos residuales
Propietario/superusuario de PostgreSQL puede desactivar disparadores (detectado, no impedido); si staging difiriera de las 36 huellas, la conciliación se detiene y exige análisis; la migración `202612200002` no incluye la neutralización definitiva de identidades revocadas (requisito previo a habilitar el motor, ya pendiente); el volcado de producción no cubre cron, roles globales ni secretos; ciclos programados fallarán cerrados si el código llega antes que el cerrojo; las pruebas locales no sustituyen la validación integral en staging; archivado en staging requiere comprobar pg_cron y permisos antes.

## Calendario (actualizado)
Hecho hoy: integración local y migración D5-sync (≈0,5 día). Pendiente: revisión (20-12), commits de integración, validación en staging con el propietario (21–22-12), decisión F1/CATEG-01 (antes del 23-12), ensayo final y promoción a producción (24–27-12), comprobación posterior. El 28-12 se mantiene condicionado a los P0; cualquier fallo de conciliación en staging lo pondría en riesgo.
