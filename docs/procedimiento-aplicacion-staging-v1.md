# Procedimiento definitivo de aplicación en staging (v1.0) — PREPARADO, NO EJECUTADO

Fecha de preparación: 2026-12-19. Proyecto objetivo: **staging `stckxqupsgcaifpwpshv`** (nunca producción). Lo ejecuta **el propietario**, fase a fase, con autorización expresa por fase. Etiquetas: **[C]** comprobado en esta sesión; **[I]** informado, pendiente de verificar.

Nada de esto se ha ejecutado en remoto. Las comprobaciones remotas hechas hoy fueron `SELECT` de solo lectura.

## 0. Orden, autorizaciones y máquina de estados

| # | Fase | Orquestador | Autoriza |
|---|------|-------------|----------|
| 1 | Respaldo restaurable + huellas (solo lectura) | `p0-backup.sh` → `p0-backup-verify.sh` → `p0-backup-rehearse.sh` | propietario |
| 2 | **A1** habilitar `pg_cron` 1.6.4 | `p0-staging.sh a1` | **A1** |
| 3a | **A2a** aplicar `202612190001`, job INACTIVO y registro, en una transacción | `p0-staging.sh a2a` | **A2a** |
| 3b | **A2b** primer ciclo manual único (con elegibilidad revisada) | `p0-staging.sh a2b` | **A2b** |
| 3c | **A3** activar el mismo job y observar su primera ejecución programada | `p0-staging.sh a3` + `a3-observe` | **A3** |
| 4 | `202612200001` (cerrojo) + `npm run check:engine-lock` | `p0-staging.sh lock` | **A4** |
| 5 | Verificar 36 huellas y registrar `202612200002` sin repetir backfill | `p0-staging.sh register` | **A5** |
| 6 | Comprobación de catálogo real (solo lectura) | `p0-catalogue-check.sql` | — |
| 7–10 | Despliegue (A6), comprobación posterior, pruebas de panel/aprobación manual/parada, ciclo integrado (A7) | fuera de este procedimiento | A6, A7 |
| — | Reversión de A2a/A2b/A3 | `p0-staging.sh revert-a2` | autorización propia |

Cada fase exige su propia autorización (`P0_AUTORIZADO=si-autorizado-por-el-propietario`) y se rechaza si el estado no es el esperado. **Ninguna dependencia técnica obliga a aplicar el cerrojo primero [C]**; el historial registrado queda ascendente (190001 < 200001 < 200002).

### Estados del archivado (derivados del catálogo real, no de memoria del script)
| Estado | Significado | Fases admitidas |
|---|---|---|
| S0 | sin pg_cron (staging hoy) | `a1` |
| S1 | pg_cron sin jobs ni migración (tras A1) | `a2a` |
| S2 | A2a hecha: migración **registrada**, job único **inactivo**, sin marca | `a2b`, `revert-a2` |
| S3 | A2b validada (marca `P0-A2B|…` en la función), job inactivo | `a3`, `revert-a2` |
| S4 | A3 hecha: job activo con marca | `a3-observe`, `lock`, `register`, `revert-a2` |
| PREMATURE | job activo SIN marca de A2b | solo `revert-a2` (o pausar el job y diagnosticar) |
| INCONSISTENT | cualquier otra combinación (p. ej. migración aplicada pero no registrada, 2 jobs) | ninguna; diagnóstico |

**Registro y recuperación.** El registro de `202612190001` ocurre **dentro de la misma transacción** que la migración, la pausa del job y las validaciones (huellas sin cambio, job único/inactivo/comando esperado): aplicada ⇔ registrada. Si algo falla, nada se confirma (sin job, sin objetos, sin registro). No existe un estado «aplicada pero no registrada» creado por el procedimiento; si apareciera (aplicación manual), el estado es INCONSISTENT y ninguna fase avanza. Una repetición accidental de A2a se rechaza dos veces: por la compuerta (estado ≠ S1) y por el propio SQL (`55000` si la versión está registrada o la función existe), porque re-ejecutar la migración reprogramaría el job y lo **dejaría activo**.
**Interrupción entre A2a y A2b:** el estado persiste en la base (S2); basta volver a ejecutar `preflight`/`eligible` y continuar con `a2b` (o `revert-a2`). **Interrupción dentro de A2b:** la transacción es atómica (o archiva + marca, o nada; sigue S2).
**A2b validada** = marca en el comentario de `private.radarrisas_archive_finished_v1` (`P0-A2B|n=…|ids_md5=…|utc=…`), escrita en la misma transacción que el archivado, tras comprobar: n y md5 de elegibles iguales a los revisados por el propietario; archivados == n; huellas de contenido (eventos sin `archived_at`/`updated_at`, candidatas, vínculos, sincronizaciones, decisiones, configuración, historial, `events_archive`) idénticas; estado de archivado de los no elegibles intacto. **A3 no puede activar el job sin esa marca** (lo exigen la compuerta y el SQL).

Reglas permanentes: nunca `supabase db push`; nunca `apply_migration` del MCP o del panel; sin credenciales en pantalla, `.env` ni historial (Llavero `radarrisas-staging-db-password`); conexión `verify-full` con CA fijada; una transacción por fase; **ninguna fase se reintenta automáticamente**.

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
- **Observación sin duplicar jobs:** el job se crea **una sola vez** por nombre y nace inactivo (misma transacción que la migración); A2b lo ejecuta manualmente una vez; A3 activa **el mismo job**. Observación posterior: `a3-observe` o `select status, start_time from cron.job_run_details order by start_time desc limit 3;`.

## 3. Archivos (rama `local/integracion-conjunta`, `supabase/drafts/staging-application/`)
`p0-staging.sh` (orquestador), `p0-lib.sh` (estados, compuertas, construcción de A2a), `p0-preflight.sql` (huellas, sonda de estado), `p0-snap-query.sql`, `p0-eligible-events.sql`, `p0-pgcron-enable.sql`/`-disable.sql`, `p0-a2a-pre.sql`/`-post.sql`, `p0-a2b-run.sql`, `p0-a3-activate.sql`, `p0-a2-revert.sql`, `p0-catalogue-check.sql`, `p0-register-version.sql`, `p0-backup*.sh`.
Ensayos locales (contenedores sin red): `scripts/test-staging-procedure-local.mjs` (SQL y estados), `scripts/test-staging-orchestrator-local.mjs` (orquestador con `docker`/`security`/`gh` simulados), `scripts/test-staging-backup-local.mjs` (respaldo y restauración).

## 4. Fases (precondición → comando → resultado esperado → parada → reversión)
Sustituya `<HASH>` por el hash completo de `local/integracion-conjunta`. Todos los comandos se ejecutan desde `~/Desktop/risas-rm-integracion-conjunta`.

**Fase 1 — Respaldo y huellas** (ver `docs/preparacion-a1-staging.md`). Esperado: `engine|MANUAL|false|{}|rev54`, 43 eventos, estado S0, `d5sync_fingerprint|36|3d60a666…`. Parada: respaldo no restaurable o staging cambió durante el volcado. Reversión: ninguna (solo lectura).

**A1 — pg_cron**
```bash
P0_AUTORIZADO=si-autorizado-por-el-propietario bash supabase/drafts/staging-application/p0-staging.sh a1 <HASH>
```
Esperado: estado **S1**, `cron_jobs|0`, huellas idénticas. Parada: error de permisos o pg_cron ya presente (aborta antes de escribir). Reversión: `p0-pgcron-disable.sql` (solo con `cron.job` vacío).

**A2a — migración 202612190001 + job inactivo + registro (una transacción)**
```bash
P0_AUTORIZADO=si-autorizado-por-el-propietario bash supabase/drafts/staging-application/p0-staging.sh a2a <HASH>
```
Hace, dentro de un único `begin/commit`: guardias (versión no registrada, función ausente, 0 jobs) → huellas previas → cuerpo de la migración → pausa del job → huellas posteriores idénticas → job único/inactivo/`*/15`/comando esperado → inserción de la versión. Esperado: estado **S2**, job `active=false`, 0 ejecuciones, huellas de contenido y de archivado idénticas. Parada: cualquier falla (todo revertido). Reversión: `revert-a2`.

**Revisión de elegibilidad** (solo lectura, repetir justo antes de A2b y de A3):
```bash
bash supabase/drafts/staging-application/p0-staging.sh eligible <HASH>
```
Entrega los ids, la hora de archivable (inicio + 120 min o fin del día civil, `America/Santiago`) y `P0_ELEGIBLES_N=<n> P0_ELEGIBLES_MD5=<md5>`. Hoy: n = 0.

**A2b — primer ciclo manual único**
```bash
P0_AUTORIZADO=si-autorizado-por-el-propietario P0_ELEGIBLES_N=<n> P0_ELEGIBLES_MD5=<md5> bash supabase/drafts/staging-application/p0-staging.sh a2b <HASH>
```
Se detiene sin escribir si la elegibilidad actual difiere de la revisada. Una transacción: ejecuta `private.radarrisas_archive_finished_v1()` una vez, exige archivados == n, huellas de contenido idénticas y no elegibles intactos, escribe la marca y lista los ids archivados en la evidencia (`a2b.txt`). Esperado: estado **S3**, job inactivo, `archive_eligible_now|0`. Parada: cualquier desviación (todo revertido, sigue S2). Reversión: `revert-a2` (no desarchiva; la evidencia lista los ids para decidir).

**A3 — activar el MISMO job y observar**
```bash
P0_AUTORIZADO=si-autorizado-por-el-propietario P0_ELEGIBLES_N=<n> P0_ELEGIBLES_MD5=<md5> bash supabase/drafts/staging-application/p0-staging.sh a3 <HASH>
bash supabase/drafts/staging-application/p0-staging.sh a3-observe <HASH>      # repetir hasta ≤ 15 min; sale con código 2 mientras no haya ejecución correcta
```
Rechazada sin marca de A2b o si la elegibilidad cambió desde la revisión. Esperado: estado **S4**, 1 job activo; `a3-observe`: ≥ 1 ejecución `succeeded` en `cron.job_run_details` y contenido editorial idéntico al de A3. Reversión: `revert-a2`.

**A4 — cerrojo (202612200001)**: exige S4 y al menos una ejecución correcta observada del job.
```bash
P0_AUTORIZADO=si-autorizado-por-el-propietario bash supabase/drafts/staging-application/p0-staging.sh lock <HASH>
npm run check:engine-lock     # exit 0 = bloqueado
```
Registra la versión solo si `catalogue_ok|true`. Reversión: `supabase/rollback/202612200001_engine_lock_v1_rollback.sql` con autorización.

**A5 — registrar 202612200002**: `P0_AUTORIZADO=… bash …/p0-staging.sh register <HASH>` (36 huellas, 56 filas en `schema_migrations`, sin backfill).

**Comprobación de catálogo real** (solo lectura): `p0-catalogue-check.sql`, esperado `catalogue_ok|true` (incluye «job activo solo con A2b validada y registro»). Fases 7–10: A6/A7 y pruebas de panel, aprobación manual y parada de emergencia.

**Reversión de A2 (`revert-a2`)** — estados S2/S3/S4/PREMATURE, una transacción: desprograma el job, restaura las tres funciones heredadas (pasos 2–4 idénticos byte a byte al rollback de producción, comprobado por prueba), elimina la función interna y borra la fila de `schema_migrations`; vuelve a **S1** y A2a puede repetirse. **No desarchiva eventos**: los archivados por A2b permanecen archivados (ids en la evidencia). En staging no existía un job previo, por eso se desprograma en lugar de reprogramar el heredado de producción.

## 5. Criterios de parada generales
Cualquier huella editorial, de candidatas, vínculos, sincronizaciones, decisiones, configuración o historial distinta de la base; motor distinto de `MANUAL|false|{}`; error en una transacción (no se reintenta: se informa); elegibles ≠ esperado; más de 1 job de archivado; flujo `[staging]` en curso; CA no reconocida.

## 6. Reversión por fase (resumen)
A1: `p0-pgcron-disable.sql`. A2a/A2b/A3: `revert-a2` (→ S1) + A1 si se desea. A4: rollback 200001. A5: borrar la fila del registro. Recuperación total: el respaldo de la fase 1 según `docs/respaldo-mvp.md`, con autorización.

## 7. Costo
USD 0 adicionales: pg_cron es una extensión incluida; un job de milisegundos cada 15 min; sin servicios, add-ons ni planes nuevos. **[I]** Confirmar en el panel de staging la disponibilidad del módulo Cron antes de A1.

## 8. Producción (no se ejecuta)
Los controles obligatorios de v1.0 son procedimiento, no código del control declarativo: antes de cualquier promoción, ejecutar `p0-catalogue-check.sql` y las comprobaciones del runbook en el entorno real (catálogo, permisos, disparadores, pg_cron, cerrojo). `supabase/production-migrations.json` **no debe declarar** estas migraciones como aplicadas hasta que exista evidencia de aplicación real; `check-production-promotion.mjs` real permanece BLOQUEADA (esperado). La ampliación propuesta del control queda para v1.1.

## Garantías verificadas en el ensayo local [C]
- **Marca P0-A2B:** es solo un comentario de catálogo sobre la función interna; cuerpo, propietario y permisos son idénticos antes y después. Solo el propietario (`postgres`) puede escribirla o borrarla: `anon`, `authenticated`, `service_role` y `radarrisas_automation` no pueden ni comentar ni ejecutar la función.
- **Concurrencia:** A2b y A3 toman `LOCK TABLE public.events IN SHARE ROW EXCLUSIVE MODE` con `lock_timeout` de 5 s al inicio de la transacción; elegibilidad, huellas y archivado ocurren bajo ese bloqueo (las lecturas siguen). Si otra sesión está escribiendo, la fase falla (55P03) sin cambios. El job sigue inactivo durante A2b.
- **Estados anómalos:** PREMATURE e INCONSISTENT detienen toda fase (salvo `revert-a2` desde PREMATURE, por decisión suya); el orquestador no repara nada automáticamente.
- **revert-a2:** no desarchiva eventos ni toca contenido editorial, candidatas, decisiones ni evidencias (huellas idénticas antes y después).
