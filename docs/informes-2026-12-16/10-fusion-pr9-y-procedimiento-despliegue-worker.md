# Informe 10 (16-12-2026) — Fusión del PR #9 y procedimiento definitivo de despliegue del Worker (NO ejecutado)

Etiquetas: [C] comprobado en esta sesión · [I] informado/no verificable desde aquí.

## 1. Condiciones previas (16:00Z) [C] — todas cumplidas
1. Vercel (vista previa) `SUCCESS`; `Vercel Preview Comments` `SUCCESS`.
2. `MERGEABLE`, `mergeStateStatus CLEAN`.
3. `main` = `30adf46a5c0fc01a6f660ca9d4a5573c370ece08`; HEAD del PR = `b30390c7f88c00da689fe7ea5cf131da2b6e76bc`.
4. Archivos del PR (7): solo `scheduler/cloudflare-worker/{dispatcher.mjs,entry.mjs,wrangler.example.toml}`, `scripts/tests/external-scheduler-{coverage,workflows}.test.mjs`, `docs/ensayo-programador-externo-48h.md`, `docs/recentrun-pendientes-integracion.md`; 2 commits (`e027e54`, `b30390c`).
5. Ninguna ejecución en curso o en cola en `verify-commercial`, `discover-events` ni los dos workflows de staging.
6. Variables del repositorio: solo `RADARRISAS_WRITE_ENABLED=true`; `RADARRISAS_EXTERNAL_WRITE_ENABLED` ausente.
7. Sin despliegue automático del Worker: ningún workflow menciona wrangler/Cloudflare, el repositorio no tiene webhooks, y las únicas apps con comprobaciones sobre `main` son `github-actions` y `vercel` (sin Workers Builds). Los cron triggers viven en la configuración remota del Worker, no en el repositorio.
8. Vercel: el repositorio está conectado; al fusionar en `main` se crea un deployment **de producción** (ver §3).

## 2. Fusión [C]
`gh pr merge 9 --merge --match-head-commit b30390c…` (merge commit; sin squash ni rebase). Fusionado 2026-12-16T16:00:37Z. **`main` = `c91a68c31872209ea7469d526af632e8aad1edd5`** (padres `30adf46` y `b30390c`). `e027e54` y `b30390c` son ancestros de `main` (comprobado con `merge-base --is-ancestor`).

## 3. Verificaciones posteriores [C]
- **Vercel:** deployment de producción `dpl_2jDefchZ89nS55B1vunWMqRxxaaW` (creado tras la fusión, commit `c91a68c`, `READY`); el anterior de producción `dpl_DidnqfhekXLiBzMcxiVqAQQyzjgZ` (`30adf46`) queda como candidato de reversión. El código de la aplicación no cambió (el diff solo toca `scheduler/`, pruebas y documentos).
- **Web pública (solo GET):** `radarrisas.cl` 200 (redirige a `www`), título «RadarRisas | Stand-up y comedia en Santiago»; `www` 200 en 0,7 s; `/admin` redirige a `www` y responde 200. No se evaluó contenido de eventos más allá del título.
- **Variables:** sin cambios (solo `RADARRISAS_WRITE_ENABLED=true`, fecha original 2026-11-26).
- **Worker:** `radarrisas-scheduler` con `modified_on` `2026-12-13T21:47:16Z`, idéntico al de antes → sigue en su versión anterior (sin la corrección). Cron Triggers/`SCHEDULER_PAUSED` no visibles desde aquí [I].
- **`codex/fase2-p0`:** remoto en `542e148` (R3b), sin cambios; local `929c61f` (divergencia previa, sin resolver). Preparación de R4 sin tocar (la última ejecución de staging del 17-12 00:20Z es R3b).
- **Escrituras inesperadas:** la fusión no crea ejecuciones de Actions (última ejecución: cron del 16-12 06:07Z); ninguna conexión a Supabase. Sin escrituras atribuibles.
- Pendiente: la ventana de cron de GitHub sigue irregular (sin ejecuciones comerciales desde 06:07Z, ≈ 10 h) [C].

## 4. Procedimiento definitivo de despliegue del Worker (PREPARADO, NO EJECUTADO; cada fase requiere su autorización)
**Versión de Wrangler:** `4.163.0` (la de la guía y la del dry-run validado): `npx wrangler@4.163.0 …` (sin añadirlo al proyecto, sin instalación global). `4.173.1` solo se usó para la prueba de runtime local.

**Fase 0 — Precondiciones (propietario/yo, solo lectura)**
1. `gh variable list`: `RADARRISAS_EXTERNAL_WRITE_ENABLED` ausente. Sin ejecuciones activas de los dos workflows productivos.
2. Healthchecks: estado del check `radarrisas-scheduler` (informe 08 §11). Panel de Cloudflare: sin Cron Triggers, versión activa `f5eac5c6…`, valor de `SCHEDULER_PAUSED`.
3. R4 cerrada (si procede) y ninguna ventana de respaldo en curso.
4. Anotar la versión activa y descargar el código desplegado para poder compararlo.

**Fase 1 — `wrangler.toml` local (ignorado por Git; NO modificado todavía)** a partir de `wrangler.example.toml` de `main`:
```toml
name = "radarrisas-scheduler"
main = "entry.mjs"
compatibility_date = "2026-12-01"
workers_dev = false
preview_urls = false
[triggers]
crons = []
```
Trabajar desde `main` actualizado (`c91a68c`), no desde el worktree antiguo.

**Fase 2 — Validación del bundle definitivo (local)**
`npx wrangler@4.163.0 deploy --dry-run --outdir <dir temporal>` en `scheduler/cloudflare-worker/`: esperar ≈ 15,9 KiB / 5,35 KiB gzip, `coordination.mjs` incluido, solo `export default`, sin `node:`/`require`, sin bindings, sin secretos. `npm test` (92/92). Opcional: prueba local `wrangler dev --local --test-scheduled --var SCHEDULER_PAUSED:true` con 4.173.1.

**Fase 3 — Despliegue inicial sin cron (autorización expresa)**
`npx wrangler@4.163.0 whoami` (cuenta correcta) → `npx wrangler@4.163.0 deploy` → «No targets deployed». Anotar el id de la versión nueva. Comprobar: `workers_get_worker_code` coincide con el bundle (exports solo por defecto, `findCoverage` presente); secretos exactamente los cuatro (`wrangler secret list`, solo nombres); sin triggers. El Worker sigue sin poder iniciar nada por sí mismo.
Reversión: `npx wrangler@4.163.0 rollback f5eac5c6-51d1-4d13-90a1-b9bb0e31f240`.

**Fase 4 — Comprobación controlada de autenticación real con GitHub (autorización expresa, un solo disparo)**
La ruta `/selftest` está desactivada (sin `SELFTEST_TOKEN`) y no la activaremos. Opción recomendada: cron temporal de **un disparo** (como el 13-12): `crons = ["13 * * * *"]` en una hora UTC que **no** sea múltiplo de 3 y con el Worker **pausado = false**; esperar el primer minuto :13, `wrangler tail` para ver `outcome`, CPU y subrequests, y volver de inmediato a `crons = []` + deploy. Precondición: nada del workflow comercial en los últimos 25 min. Esperado: o `skipped_recent_run` (cobertura de GitHub verificada, 3–14 subrequests) o un `workflow_dispatch` del bot con título `external_schedule commercial_upcoming@<franja>` en modo ensayo (`RADARRISAS_WRITE_ENABLED=false`, sin notificar a Healthchecks de ciclo). Es la primera ejecución del código nuevo contra la API real: criterios de parada = error de autenticación, CPU excedida, o cualquier escritura.

**Fase 5 — Activación del ensayo de 48 h (autorización expresa)**
`crons = ["41 */3 * * *", "13 * * * *"]` (sin `17 11`), escrituras externas apagadas, `deploy`. Registrar la hora UTC de inicio y de fin (+48 h) y las 48 franjas. Métricas (documento `docs/ensayo-programador-externo-48h.md`): controles, despachos efectivos, franjas cubiertas por GitHub, éxitos, fallos, duplicados, CPU, subrequests, errores de API. Éxito ≥ 44 controles a ±5 min; 36 despachos efectivos = objetivo (si no, documentar y decidir ampliar).

**Fase 6 — Medición de CPU y subrequests**
- CPU: `wrangler tail --format json` (campo de CPU/duración por invocación) y la vista de métricas del Worker en el panel; criterio: ≤ 10 ms por invocación, sin «exceeded CPU». Si hay incumplimiento: pausar.
- Subrequests: contar por invocación a partir del cuerpo del ping y el registro (esperado 3–14; máx. teórico ≈ 19; límite 50). Contrastar con la lista de ejecuciones del bot y con las peticiones del día (100 000).
- Revisión cada 12 h y al cierre.

**Fase 7 — Pausa y reversión (de menos a más drástica)**
1. `SCHEDULER_PAUSED=true` (variable del Worker, panel de Cloudflare; sin redeploy). Ping de éxito `{"status":"paused"}`: el check se mantiene «up»; conciliar con el recuento de despachos.
2. `crons = []` y `wrangler deploy`.
3. `wrangler rollback <versión anterior>` (en la Fase 3 anotar la previa; sin la corrección: `f5eac5c6…`).
4. Suspender la instalación de la GitHub App.
5. Emergencia de datos: `RADARRISAS_WRITE_ENABLED=false`.
Ninguna toca datos.

## 5. Riesgos y pendientes
- El Worker aún no ha ejecutado el código nuevo contra GitHub real (Fase 4).
- Healthchecks y estado remoto de cron/`SCHEDULER_PAUSED` sin verificar (propietario).
- Descubrimiento: cron de GitHub `17 12`, Worker `17 11` (fuera del ensayo; resolver antes de escrituras externas).
- Regularidad del cron de GitHub: sin ejecuciones comerciales en ≈ 10 h → las franjas del ensayo se cubrirán casi todas por despacho efectivo.

Espero su autorización expresa antes de cada fase de despliegue. No toqué `wrangler.toml`, Cloudflare, variables, permisos, secretos ni bases de datos; no despaché workflows ni apliqué migraciones.
