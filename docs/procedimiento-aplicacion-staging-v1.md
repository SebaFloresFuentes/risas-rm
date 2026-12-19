# Procedimiento definitivo de aplicación en staging (v1.0) — PREPARADO, NO EJECUTADO

Fecha de preparación: 2026-12-19. Proyecto objetivo: **staging `stckxqupsgcaifpwpshv`** (nunca producción). Lo ejecuta **el propietario**, fase a fase, con autorización expresa por fase. Etiquetas: **[C]** comprobado en esta sesión; **[I]** informado, pendiente de verificar.

Nada de esto se ha ejecutado en remoto. Las comprobaciones remotas hechas hoy fueron `SELECT` de solo lectura.

## 0. Orden aceptado y coherencia del historial

| # | Fase | Herramienta | Autoriza |
|---|------|-------------|----------|
| 1 | Respaldo restaurable de staging + captura de huellas | script del propietario (`pg_dump` + `p0-staging.sh preflight`) | propietario |
| 2 | Habilitar `pg_cron` 1.6.4 | `p0-staging.sh pgcron` | **A1** |
| 3 | `202612190001` con primer ciclo controlado y job en pausa | `p0-staging.sh archive` | **A2** |
| 3b | Activar el job (tras revisar el primer ciclo) | `p0-staging.sh archive-activate` | **A3** |
| 4 | `202612200001` (cerrojo) + `npm run check:engine-lock` | `p0-staging.sh lock` | **A4** |
| 5 | Verificar 36 huellas y registrar `202612200002` sin repetir backfill | `p0-staging.sh register` | **A5** |
| 6 | Comprobación de catálogo real (permisos, disparadores, pg_cron, cerrojo) | `p0-catalogue-check.sql` (solo lectura) | — |
| 7 | Integración de código y despliegue (autorización previa del propietario) | fuera de este procedimiento | **A6** |
| 8 | Comprobación posterior al despliegue (runbook §8, `docs/comprobacion-posterior-despliegue.md`) | manual | — |
| 9 | Pruebas de panel, aprobación manual y parada de emergencia | manual | — |
| 10 | Ciclo integrado | autorización separada | **A7** |

**Ninguna dependencia técnica obliga a aplicar el cerrojo primero [C]:** el cerrojo solo exige configuración `MANUAL|false|{}`; el archivado solo exige `202612070003`, las funciones heredadas y el esquema `cron`; D5-sync/E0.2 ya está en staging. Historial: `202612080101` y `20261213013840` quedan por debajo de `202612190001`; el orden de registro 190001 → 200001 → 200002 es **ascendente**, así que `supabase migration list` no verá versiones fuera de orden. `202612200002` no se aplica: se registra tras comprobar que las 36 huellas reales coinciden con las de una instalación limpia (`supabase/drafts/d5-identity-sync/reconcile/PROCEDIMIENTO.md`).

Reglas permanentes: nunca `supabase db push`; nunca `apply_migration` del MCP o del panel (asignan su propia versión); sin credenciales en pantalla, `.env` ni historial (la contraseña sale del Llavero `radarrisas-staging-db-password`, igual que `e1-apply.sh`); conexión `verify-full` con la CA fijada por huella; una transacción por fase; **ninguna fase se reintenta automáticamente**.

## 1. pg_cron: confirmaciones previas a pedir autorización

| Punto | Resultado |
|-------|-----------|
| Disponibilidad | **[C]** `pg_available_extensions`: pg_cron **1.6.4**, no instalada; ya está en `shared_preload_libraries`; `cron.database_name = postgres` |
| Plan gratuito | **[C/I]** La documentación de Supabase presenta Cron como módulo estándar activable desde el panel o con SQL, sin condición de plan; **[I]** no he podido verificar la política vigente de precios más allá de la documentación consultada: confirmar en el panel de staging que el interruptor está disponible antes de A1 |
| Costo adicional | Ninguno esperado: un job SQL cada 15 min no añade servicios ni cómputo dedicado. No se habilita ningún add-on |
| Permisos | **[C]** Rol `postgres` (no superusuario, con `CREATE` en la base y miembro de `postgres`): suficiente según la documentación (`create extension pg_cron with schema pg_catalog; grant usage on schema cron to postgres; grant all on all tables in schema cron to postgres`). Ensayado en un contenedor Supabase local sin red (sin pg_cron instalado, igual que staging): habilitación, rechazo de repetición y reversión OK |
| Consumo | Un `UPDATE` indexable cada 15 min sobre 43 eventos (base 20 MB; 14 de 60 conexiones). Las recomendaciones de Supabase (≤ 8 jobs simultáneos, ≤ 10 min cada uno) quedan muy holgadas: 1 job de milisegundos |
| Otros jobs | **[C]** No existe el esquema `cron` ⇒ **0 jobs**. La fase `pgcron` aborta si ya existe el esquema o la extensión |
| Desactivar | Pausa: `cron.alter_job(<id>, active := false)` (fase del procedimiento). Desprogramar: `cron.unschedule('radarrisas-archive-expired-events')` o rollback de la migración. Desinstalar: `p0-pgcron-disable.sql` — **elimina todos los jobs**, por eso se niega si hay otro job o si existe el del archivado |

## 2. Primer ciclo de archivado: qué ocurriría [C]

Consulta de solo lectura ejecutada en staging el 2026-12-19 19:00 UTC con la regla exacta de la migración (sin hora: fin del día civil en `America/Santiago`; con hora: inicio + 120 min):

- Eventos totales **43**; ya archivados **27**; **elegibles ahora: 0**; en las próximas 24 h: 0; sin hora y sin archivar: 0.
- Próxima fecha archivable: **2027-05-26 02:30 UTC** = **2027-05-25 22:30 en Santiago** (el primer evento sin archivar es del 2027-05-25 20:30 hora local; +120 min; en mayo Santiago es UTC−4). Revisado [C]: 16 sin archivar con fechas 2027-05-25 a 2029-12-11; **0 sin archivar con fecha pasada o de hoy**; ninguna fecha u hora nula; las 27 archivadas incluyen 22 con fecha futura (2020-01-01 a 2029-12-11), archivadas antes de este cambio (la migración nunca desarchiva ni las toca). No se omite ningún evento por filtros, zona horaria o estado: la regla no filtra por otros campos.
- Por tanto el primer ciclo **no archivaría ningún evento** (estimación hoy: 0). Puede cambiar solo si en el intervalo hasta la ejecución algún evento supera su hora de archivado; el script recalcula N justo antes y exige que el primer ciclo archive **exactamente N**.
- Campos que cambiarían en cada evento archivado: **solo `archived_at` y `updated_at`**. No se tocan decisiones, candidatas, vínculos ni sincronizaciones de identidad.
- Consulta: `supabase/drafts/staging-application/p0-eligible-events.sql` (ids, fecha, hora, inicio UTC y `archivable_desde` UTC). Huellas se separan en `p0-preflight.sql`:
  - **Contenido editorial** `fp_events_editorial` = eventos sin `archived_at` ni `updated_at`: **no debe cambiar jamás** (hoy `69ce92430485bfb950e589895576c891`, 43 filas).
  - **Estado de archivado** `fp_events_archive_state` = id + `archived_at` + `updated_at`: cambia solo por archivado (hoy 27 archivados, `821c1bcd918764a2f85f8bf34d4fd448`). Con N = 0 debe quedar idéntica.
  - Referencias de control, sin cambio permitido: candidatas 382 (`efb101cf…`), vínculos 90 (`807acb20…`), sincronizaciones 90 (`d30ad0e8…`), decisiones 29 (`91b1348e…`), configuración (`918bb400…`), historial de configuración 54 (`d38a4db2…`), `events_archive` 0 filas. Tras la fase 3 la única tabla con cambio permitido es `supabase_migrations.schema_migrations` (+1 por fase registrada).
- No se relajan controles de integridad: no hay excepciones para estos cambios; el archivado usa la función de la migración, que escribe solo esas dos columnas.
- **Observación sin duplicar jobs:** el job se crea **una sola vez** por nombre (`cron.schedule` por nombre) y la migración verifica que existe exactamente uno. El script lo **pausa** inmediatamente tras crearlo (`cron.alter_job`), ejecuta el primer ciclo manualmente en una transacción con comprobación del número esperado, compara huellas y solo después —fase `archive-activate`— reactiva **el mismo job**. Observación posterior: `select status, start_time from cron.job_run_details order by start_time desc limit 3;`.

## 3. Archivos del procedimiento (rama `local/integracion-conjunta`, `supabase/drafts/staging-application/`)

`p0-staging.sh` (orquestador con guardias), `p0-preflight.sql`, `p0-eligible-events.sql`, `p0-pgcron-enable.sql`, `p0-pgcron-disable.sql`, `p0-archive-pause.sql`, `p0-archive-first-run.sql`, `p0-archive-activate.sql`, `p0-register-version.sql`, `p0-catalogue-check.sql`. Ensayo local: `scripts/test-staging-procedure-local.mjs` — **19/19 [C]** sobre una copia restaurada de producción (más instancia sin pg_cron para habilitación/reversión; incluye detección de un disparador del cerrojo desactivado y de un job extra).

Guardias del orquestador: sin `P0_AUTORIZADO=si-autorizado-por-el-propietario` no hace nada; el HEAD del worktree debe ser el commit indicado y estar limpio; rama `local/integracion-conjunta`; sin flujos `[staging]` en curso (escritura); línea base fail-closed antes de cada fase (`MANUAL|false|{}` rev54, 36 huellas `3d60a666…`, rol `postgres` no superusuario, versiones esperadas); huellas editoriales idénticas tras cada fase; evidencia en un directorio `0700` con SHA-256 de los SQL.

## 4. Fases (precondición → comando → resultado esperado → parada → reversión)

Sustituya `<HASH>` por el commit revisado (hash completo de `local/integracion-conjunta` al momento de ejecutar).

### Fase 1 — Respaldo restaurable y huellas (sin autorización especial; solo lectura)
- Respaldo lógico de staging en un directorio externo `0700` (`pg_dump -Fc` con la misma conexión `verify-full` y contraseña del Llavero; registrar SHA-256) **y restaurarlo en un contenedor local para comprobar que es restaurable** (como `fase2-ciclo3`). `pg_dump` no cubre roles globales ni servicios gestionados: anotarlo.
- `bash p0-staging.sh preflight <HASH>` → `preflight-before.txt` con huellas y estado.
- Esperado: `engine|MANUAL|false|{}|rev54`, 43 eventos, `pg_cron_installed|no`, `cron_jobs|n/a`, `d5sync_fingerprint|36|3d60a666…`, `migration_present|202612190001|false` (y 200001, 200002).
- Parada: cualquier desviación, respaldo no restaurable o flujo `[staging]` en curso.
- Reversión: ninguna (solo lectura).

### Fase 2 — Habilitar pg_cron (**A1**)
```bash
P0_AUTORIZADO=si-autorizado-por-el-propietario bash supabase/drafts/staging-application/p0-staging.sh pgcron <HASH>
```
- Esperado: `cron_schema|true`, `cron_jobs|0`, huellas editoriales idénticas.
- Parada: error de permisos, extensión o esquema ya existentes (aborta antes de escribir).
- Reversión: `p0-pgcron-disable.sql` (solo mientras `cron.job` esté vacío).

### Fase 3 — `202612190001` con primer ciclo controlado (**A2**)
```bash
P0_AUTORIZADO=si-autorizado-por-el-propietario bash supabase/drafts/staging-application/p0-staging.sh archive <HASH>
```
- Hace: lista elegibles; aplica la migración **y pausa el job dentro de la misma transacción** (el script reemplaza el `commit;` final único de la migración por la pausa + `commit;`: el job se confirma ya inactivo y no puede ejecutarse antes de la pausa; si algo falla, no queda job); valida con `job_state` (solo `paused` es aceptable; ausente, duplicado o inválido ⇒ detiene); comprueba que la migración no archivó nada; ejecuta el primer ciclo manual exigiendo exactamente N (hoy 0); compara huellas; **solo entonces** registra la versión `202612190001`. La autorización A2 cubre aplicación + pausa + primer ciclo manual; la **activación del job (A3) es una operación independiente** que requiere su propia autorización.
- Esperado: `cron_jobs|1`, `archive_eligible_now|0` tras el ciclo, huellas editoriales y de control sin cambio; estado de archivado sin cambio si N = 0.
- Parada: N distinto del esperado, huella editorial cambiada, job no pausado, error de la migración (transacción abortada; **no reintentar**).
- Reversión: `supabase/rollback/202612190001_archive_finished_cron_rollback.sql` (desprograma el job y elimina la función; no desarchiva eventos). Después, si no quedan otros jobs, `p0-pgcron-disable.sql`.

### Fase 3b — Activar el job (**A3**, tras revisar la evidencia de la fase 3)
```bash
P0_AUTORIZADO=si-autorizado-por-el-propietario bash supabase/drafts/staging-application/p0-staging.sh archive-activate <HASH>
```
- Esperado: `active=true`, 1 job; a los ≤ 15 min una ejecución `succeeded` en `cron.job_run_details` sin cambio editorial.
- Reversión: `p0-archive-pause.sql`.

### Fase 4 — `202612200001` cerrojo (**A4**)
```bash
P0_AUTORIZADO=si-autorizado-por-el-propietario bash supabase/drafts/staging-application/p0-staging.sh lock <HASH>
npm run check:engine-lock     # con las credenciales técnicas de staging; exit 0 = bloqueado
```
- Esperado: `lock_table_present|true`, huellas editoriales idénticas y **`catalogue_ok|true` antes de registrar** la versión `202612200001` (si el catálogo no es válido, no se registra); `check:engine-lock` exit 0.
- Parada: exit 2/3 del check, cualquier cambio de huellas.
- Reversión: `supabase/rollback/202612200001_engine_lock_v1_rollback.sql` solo con autorización de reversión del propietario.

### Fase 5 — Registrar `202612200002` (**A5**)
```bash
P0_AUTORIZADO=si-autorizado-por-el-propietario bash supabase/drafts/staging-application/p0-staging.sh register <HASH>
```
- Verifica las 36 huellas, 0 vínculos elegibles, y registra la versión sin repetir el backfill. Esperado: 56 filas en `schema_migrations`, `migration_present|202612200002|true`.
- Reversión: `delete` de esa fila solo por decisión del propietario (la migración no se aplicó; el rollback de datos no es necesario).

### Fase 6 — Comprobación obligatoria del catálogo real (solo lectura)
```bash
# en staging, con la conexión de la fase 1 (o execute_sql de solo lectura)
psql … -f supabase/drafts/staging-application/p0-catalogue-check.sql   # esperado: última línea «catalogue_ok|true»
```
Verifica: config `MANUAL|false|{}`; registro del cerrojo cerrado; 6 disparadores `ENABLE ALWAYS`; función de estado `SECURITY DEFINER` con `search_path` vacío y sin EXECUTE para `anon`/`public`; roles de aplicación sin escritura sobre config/historial/cerrojo; 4 disparadores y 7 funciones de D5-sync con permisos mínimos; RLS de la tabla de sincronizaciones; función de archivado sin EXECUTE de aplicación; pg_cron instalada y **exactamente 1 job** con el cronograma y comando esperados y sin otros; funciones heredadas sin EXECUTE de `anon`/`authenticated`. Parada ante cualquier `false`.

### Fases 7–10
7. Integración de código y despliegue: con la autorización previa **A6** (fuera de este documento). 8. Comprobación posterior al despliegue (runbook §8). 9. Panel `/admin/control` ("bloqueada en v1.0"), aprobación manual de una candidata y parada de emergencia. 10. Ciclo integrado: **A7**, separada.

## 5. Criterios de parada generales
Cualquier huella editorial, de candidatas, vínculos, sincronizaciones, decisiones, configuración o historial distinta de la base; motor distinto de `MANUAL|false|{}`; error en una transacción (no se reintenta: se informa); elegibles ≠ esperado; más de 1 job de archivado; flujo `[staging]` en curso; CA no reconocida.

## 6. Reversión por fase (resumen)
F2: `p0-pgcron-disable.sql`. F3: rollback 190001 (no desarchiva; por eso el primer ciclo es manual y comprobado) + F2. F3b: pausar el job. F4: rollback 200001. F5: borrar el registro. Recuperación total: el respaldo de la fase 1 restaurado según `docs/respaldo-mvp.md`, con autorización.

## 7. Costo
USD 0 adicionales: pg_cron es una extensión incluida; un job de milisegundos cada 15 min; sin servicios, add-ons ni planes nuevos. **[I]** Confirmar en el panel de staging la disponibilidad del módulo Cron antes de A1.

## 8. Producción (no se ejecuta)
Los controles obligatorios de v1.0 son procedimiento, no código del control declarativo: antes de cualquier promoción, ejecutar `p0-catalogue-check.sql` y las comprobaciones del runbook en el entorno real (catálogo, permisos, disparadores, pg_cron, cerrojo). `supabase/production-migrations.json` **no debe declarar** estas migraciones como aplicadas hasta que exista evidencia de aplicación real; `check-production-promotion.mjs` real permanece BLOQUEADA (esperado). La ampliación propuesta del control queda para v1.1.
