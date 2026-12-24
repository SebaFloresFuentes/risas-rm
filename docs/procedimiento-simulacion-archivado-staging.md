# Simulación revertida del archivado en staging — procedimiento preparado (NO EJECUTADO)

Estado: **EJECUTADO UNA VEZ en staging el 2026-12-20 (03:18Z) por el propietario con resultado `SIM|OK`**; no se autorizan más simulaciones. Resultados, aceptación y
diferencias con el ROADMAP §5.1: `STATUS.md`, sección «Archivado: simulación revertida…». (Texto original: preparado y ensayado solo en local; ejecutarlo requería autorización expresa e independiente del
propietario.) No crea eventos, no altera fechas, no cambia la hora del servidor ni el job programado, y **no puede confirmar** ningún
cambio.

## 1. Qué hace
Ejecuta la función real `private.radarrisas_archive_finished_v1(p_now)` sobre los datos reales de staging con una hora de referencia
futura (fin de la primera función sin archivar + 60 s) dentro de **una transacción que siempre se aborta**, y comprueba el resultado
dentro de esa misma transacción.

Archivos (`supabase/drafts/staging-application/`): `p0-archive-sim-plan.sql` (solo lectura), `p0-archive-sim-run.sql` (simulación),
`p0-archive-sim-lib.sh` (funciones puras), `p0-archive-sim.sh` (envoltorio con compuertas). Ensayo local: `scripts/test-archive-sim-local.mjs`.

## 2. Garantías (por qué no existe ruta de confirmación)
1. `run.sql` no contiene ninguna sentencia de confirmación ni puntos de guardado; abre una sola transacción (`BEGIN ISOLATION LEVEL REPEATABLE READ`) y no la cierra.
2. El bloque `DO` termina **siempre** con `RAISE EXCEPTION 'SIM|…'` (también ante éxito: el resultado viaja en el mensaje). Con `ON_ERROR_STOP`, psql termina con error y cierra la conexión: PostgreSQL deshace todo.
3. El envoltorio exige que psql termine **con error**; si terminase sin error (posible ruta de confirmación) declara FALLO, y además compara las 8 huellas protegidas antes/después con lecturas independientes (si cambiasen: DETENER).
4. Aislamiento `REPEATABLE READ`: todas las huellas «antes/después» usan la misma instantánea; si otra sesión confirma un cambio sobre las filas tocadas, el `UPDATE` falla con `40001` y todo se aborta.
5. Acotación temporal: `lock_timeout` 3 s, `statement_timeout` 20 s, `idle_in_transaction_session_timeout` 30 s.
6. Compuertas de falla cerrada dentro de la transacción: rol `postgres`, función presente, job único activo `*/15` con el comando esperado, motor `MANUAL|false|{}`, cerrojo íntegro, referencia futura (> ahora + 1 h), elegibilidad a la referencia igual (n y huella MD5) a la revisada por el propietario.
7. Concurrencia con el cron (`*/15`: minutos 0, 15, 30, 45): solo se ejecuta entre los minutos 2 y 12 de cada ciclo (compuerta en SQL y en el envoltorio). Si coincidiera con el cron, el cron no encuentra elegibles reales (la simulación no confirma nada, así que no deja bloqueos tras terminar); si otra sesión mantiene la fila, la simulación aborta por `lock_timeout`.
8. Efectos laterales externos: ninguno. En staging no están instaladas `pg_net` ni `http`; los dos disparadores de `events` son locales (guarda de inserción y sincronización de `sold_out`); no hay reglas ni disparadores de evento que actúen sobre `UPDATE`. [C, consulta de solo lectura 2026-12-20]
9. Una sola ejecución: el envoltorio crea una marca local antes de lanzar la transacción y se niega a repetir sin nueva autorización.

## 3. Qué se comprueba dentro de la transacción
- 0 archivados con referencia = primer fin − 1 s (**antes** del umbral).
- ≥ 1 archivado con referencia = primer fin exacto (**en** el umbral).
- Total archivado = los esperados a la referencia revisada (**después**); repetir la función archiva 0 (**idempotencia**).
- Marcados: solo `archived_at`/`updated_at` de los esperados; 0 funciones no finalizadas a la referencia tocadas.
- 0 eventos ya archivados modificados o desarchivados.
- Huella editorial/comercial de `events` (sin `archived_at`/`updated_at`) idéntica; huella conjunta de candidatas, enlaces y sincronizaciones de identidad, decisiones, configuración e historial, `events_archive` y observaciones comerciales idéntica; la huella del estado de archivado **sí** cambia dentro de la transacción (prueba de que la simulación archivó) y es idéntica al terminar.

## 4. Requisitos del ROADMAP §5.1 y qué los cubre
| Criterio | Cobertura local (ya existente) | Cobertura de la simulación en staging | ¿Queda cubierto? |
|---|---|---|---|
| (a) ensayo «en staging con eventos de prueba» antes/en/después de 120 min | `test-archive-cron-local.mjs` / `test-archive-boundaries-local.mjs`: −1 s no, +0 s sí; cambio de horario | **Antes/en/después con el evento real** en staging (ref − 1 s, ref, ref + 60 s), sin eventos de prueba | **Parcial**: no usa «eventos de prueba» (decisión del propietario: no crearlos) |
| (a) hora nula | `test-archive-cron-local.mjs` («sin hora (defensivo)», tabla de prueba que admite NULL) y `test-archive-boundaries-local.mjs` | No aplica: `events.event_time` es **NOT NULL** en staging [C, solo lectura 2026-12-20] y la copia local lo confirma (ensayo `6`); la rama «sin hora» de la regla es defensiva | **Cubierto solo en local** (inalcanzable con datos reales) |
| (b) idempotente; nunca desarchiva ni borra; no toca campos editoriales/comerciales ni historial | Pruebas locales (300 funciones, 4 rutas concurrentes) | Idempotencia, 0 desarchivados, huellas editoriales y de otras tablas | Sí (en staging y local) |
| (c) no retira funciones futuras ni de hoy aún no iniciadas | Pruebas locales | 0 funciones no finalizadas tocadas a la referencia | Sí |
| (d) plan de reversión y huella editorial antes/después | `supabase/rollback/202612190001_archive_finished_cron_rollback.sql` | Reversión inherente (transacción abortada) + huellas antes/después | Sí |
| (e) tras la promoción: una ejecución real en producción con 0 errores | — | — | **No**: es posterior a la promoción a producción |
| (f) incluido en `check-production-promotion.mjs` | — | — | **No**: no se modifica el control |

**Conclusión:** la simulación **no satisface literalmente** todo el §5.1. Cubre en staging, de forma verificable y sin escribir, (a) parcialmente, (b), (c) y (d). Quedan fuera por naturaleza (e) y (f) (producción) y, en staging, los «eventos de prueba» literales (y la hora nula, que la base no admite); la evidencia complementaria es: las pruebas locales (hora nula, límites ±1 s, cambio de horario, concurrencia), las 4 + ejecuciones programadas correctas del job real en staging (0 elegibles), el catálogo idéntico (10 de 10 huellas) y la regla de aceptación (e) cuando se promueva.

## 5. Comandos (con las autorizaciones indicadas)
Sustituya `<SHA_PLAN>` y `<SHA_RUN>` por los SHA-256 impresos por el ensayo local (fijan los archivos revisados). El HEAD exigido es `0234cf44439fa9c7b2b64ee45ca7e6e368ce292d`.

1. **Plan (solo lectura; no requiere P0_SIM_AUTORIZADO)** — lo ejecuta el propietario o, con su autorización, un usuario autorizado:
```bash
cd ~/Desktop/risas-rm-integracion-conjunta && bash supabase/drafts/staging-application/p0-archive-sim.sh plan 0234cf44439fa9c7b2b64ee45ca7e6e368ce292d <SHA_PLAN> <SHA_RUN>
```
   Imprime `REF`, `N` y `MD5` revisables. Esperado hoy: `ref=2027-05-26T02:31:00Z`, `elegibles=1`.
2. **Simulación (requiere autorización expresa)**:
```bash
cd ~/Desktop/risas-rm-integracion-conjunta && P0_SIM_AUTORIZADO=si-autorizado-por-el-propietario P0_SIM_REF=<REF> P0_SIM_N=<N> P0_SIM_MD5=<MD5> bash supabase/drafts/staging-application/p0-archive-sim.sh run 0234cf44439fa9c7b2b64ee45ca7e6e368ce292d <SHA_PLAN> <SHA_RUN>
```
   Salida esperada: `Simulación OK (revertida; huellas idénticas antes/después): SIM|OK|esperados=1|antes_umbral=0|…`.

## 6. Criterio de aceptación y abortos
Aceptada si: veredicto `SIM|OK` con todos los valores esperados; psql terminó con error; 8 huellas protegidas, estado S4, motor y cerrojo idénticos antes/después; 0 cambios en producción. Cualquier otra salida (ABORTO, FALLO, 40001, `lock_timeout`, fuera de ventana) = **no se reintenta**, se informa y se verifica en solo lectura que nada cambió.

## 7. Limitaciones
No ejerce el archivado real de producción; es una escritura remota revertida (requiere autorización); depende de que el entorno de ejecución del propietario sea íntegro; el envoltorio fija los archivos por SHA-256 pero no los publica (siguen sin confirmar en git hasta autorización).
