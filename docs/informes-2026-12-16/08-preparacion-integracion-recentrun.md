# Informe 08 (16-12-2026) — Preparación de la integración de `recentRun` (sin integrar, sin desplegar)

Solo lectura y pruebas locales. Sin merge, push, deploy, despachos, variables, secretos ni escrituras en staging/producción. Cron Triggers de Cloudflare sin activar. Etiquetas: **[C]** comprobado en esta sesión · **[I]** informado/no verificable desde aquí.

## 1. Veredicto
**Lista para PR cuando usted lo autorice; recomiendo no desplegar ni iniciar el ensayo esta noche** (ver §6 y §9). Sin conflictos, 87/87, lint limpio, sin dependencias nuevas. Hay cuatro decisiones/inconsistencias que conviene resolver antes del ensayo (§8).

## 2. Integridad del commit y del worktree [C]
- `../risas-rm-recentrun`, rama `local/fix-recentrun`, HEAD `e027e54fe5e70cbef41eb1561299fa9145b7ed18` (coincide exactamente). `git status` limpio (0 cambios).
- 1 commit por encima de `origin/main`; 3 archivos: `scheduler/cloudflare-worker/dispatcher.mjs` (+60/−10), `scripts/tests/external-scheduler-coverage.test.mjs` (nuevo, 141 líneas), `docs/recentrun-pendientes-integracion.md` (nuevo).
- `git fetch origin main` y `git ls-remote`: `origin/main` = `30adf46` (PR #8) = merge-base del commit. El commit no está desfasado.

## 3. Comparación con `origin/main`; conflictos y dependencias [C]
- `git merge-tree --write-tree origin/main HEAD`: fusión limpia, sin conflictos (es un avance directo).
- Dependencias: ninguna en `package.json`. Único cambio de código con efecto de empaquetado: `dispatcher.mjs` ahora importa `../coordination.mjs`, que **no tiene imports ni APIs de Node** (solo funciones puras). `import()` local correcto; la prueba de bundle con `wrangler deploy --dry-run` **no se pudo hacer aquí** (wrangler no está instalado en este worktree) → hacerla localmente en la fase de PR/despliegue.
- Compatibilidad: se elimina el export `recentRun` (sustituido por `findCoverage`/`runCoverage`). Ningún otro archivo ni documento lo importa [C: grep]. Los workflows no cambian; el nombre del trabajo `Coordinar ciclo` está fijado en el código y existe en ambos workflows productivos [C], pero **ninguna prueba lo ata a los YAML** (propuesta §8-d).

## 4. Pruebas [C]
- `node --test scripts/tests/*.test.mjs` en el worktree: **87 pruebas, 87 pasan, 0 fallos/omitidas** (incluye `external-scheduler` 12, `external-scheduler-coverage` 13, `scheduler-coordination`, `workflow-monitoring`, `production-dispatch-owner`, `workflow-separation`).
- ESLint sobre `scheduler/` y la prueba nueva: sin avisos.
- No aplican `tsc`/`build`/`actionlint` (sin cambios de app ni de workflows).
- Límite honesto: son simulaciones con `fetch` falso; **nunca se ha ejecutado contra la API real de GitHub** (igual que dice el informe 14).

## 5. Límites gratuitos
**Cloudflare Workers Free [C: documentación oficial consultada hoy]:** 100 000 solicitudes/día; 50 subrequests por invocación; 10 ms de CPU por invocación (también por Cron Trigger); 5 Cron Triggers **por cuenta**.
- Uso del ensayo: 32 invocaciones/día (8 de `41 */3` + 24 de `13 * * * *`, de las que 8 salen sin consultar nada) → 0,03 % del límite diario. Cron Triggers: 2 (sin descubrimiento) o 3 de 5; cuenta con 1 Worker [C: `workers_list`].
- Subrequests con la corrección (cálculo [C] sobre el código): token 1 + lista 1 + hasta 10 llamadas a trabajos + 2 pings = **≤ 14** sin despacho; con despacho y reintentos máximos ≈ 19. Muy por debajo de 50. Antes eran ≈ 5.
- CPU 10 ms: **no medida**. La firma RS256 y el análisis de hasta 10 respuestas JSON son el único riesgo; la prueba del 13-12 (1 invocación, 2,1 s de reloj) no midió CPU. Medir en el ensayo (`wrangler tail`/panel) y fijarlo como criterio de parada si hay errores «exceeded CPU».
**GitHub Actions [C]:** repositorio **público** → ejecutores estándar sin coste/minutos facturables. El ensayo añade ≈ 48 ejecuciones del bot en 48 h (~90 s cada una) y el cron actual sigue igual. API de GitHub: token de instalación, límite ≥ 5 000 solicitudes/h; el Worker usa ≤ 20 por invocación.
**Coste total previsto: USD 0.** Sin cambios de plan.

## 6. Escrituras externas durante el ensayo [C]
- Variables del repositorio [C: `gh variable list`]: solo `RADARRISAS_WRITE_ENABLED=true`. **`RADARRISAS_EXTERNAL_WRITE_ENABLED` ausente.**
- En `verify-commercial.yml` (leído en el worktree): un despacho del bot solo pasa la condición del trabajo si `trigger=external_schedule`, actor bot ID 366163256, intento 1 y `!inputs.write_enabled`; `RADARRISAS_WRITE_ENABLED` del bot es `'true'` únicamente con `RADARRISAS_EXTERNAL_WRITE_ENABLED=='true'`, así que **hoy es `false`**. El paso «Notificar a Healthchecks» exige la variable externa → el ensayo **no** cuenta como ciclo productivo. Grupo de concurrencia propio de solo lectura (`…-readonly-<run_id>`) para el bot. El Worker no posee secretos de Supabase.
- La corrección no toca workflows, `coordination.mjs`, permisos ni la variable. Con la variable ausente el cron de GitHub no se omite (sigue siendo el único que escribe).

## 7. Protecciones contra ejecuciones duplicadas [C: código y pruebas]
Capas vigentes y su modificación:
1. **`findCoverage`/`runCoverage` (cambiada):** solo una ejecución que hizo (o hace) el trabajo del ciclo detiene el despacho; omitidas, canceladas, fallidas, de otro horizonte (el completo cubre al de 36 h, no al revés) y «tardías» (`started_at` del trabajo principal fuera del intervalo) no cubren. Activas = cobertura **provisional**. API de trabajos caída = cautela anterior (cubre, `unverified`).
2. Franja `ciclo@AAAA-MM-DDTHH:MMZ` en el título y reintentos que buscan primero la franja (sin duplicar tras 5xx).
3. `coordinate` del workflow (valida actor/evento/franja).
4. Concurrencia por grupo; sin `rerun`; el Worker nunca relanza un fallo.
**Riesgos residuales (los acepta el documento del commit):** (i) disparo simultáneo cron GitHub/Worker antes de que exista un run visible → doble ejecución (solo de lectura en el ensayo); (ii) un run fallido ya no cubre pero el Worker tampoco lo reintenta (`skipped_recent_failed`): franja sin cubrir; (iii) una activa que luego falla deja la franja descubierta hasta el siguiente disparo.

## 8. Hallazgos que requieren decisión antes del ensayo
a. **Cron de descubrimiento desalineado [C]:** `discover-events.yml` programa `17 12 * * *`; el Worker (`CYCLES`, `wrangler.example.toml`, documentos) usa `17 11 * * *` (una hora antes). Los documentos hablan de «≥ 2 descubrimientos» en el ensayo, pero el commit propone omitir ese cron. Propuesta: omitir el descubrimiento en el ensayo (como dice el commit), sin contarlo en las 48 franjas, y decidir la hora antes de activar escrituras.
b. **Franjas por fallo:** el commit sugiere contar las fallidas como «franja sin cubrir» y decidir luego si habrá reintento. Propongo **no cambiar código** ahora y contarlas como no cumplidas.
c. **Healthchecks y pausa:** un ping de pausa es un éxito (check «up») sin despacho; el informe del ensayo debe conciliar pings vs despachos efectivos.
d. **Prueba que ate `Coordinar ciclo` a los YAML:** trivial de añadir al PR (lee los dos workflows). Sugerida; no hecha (no autorizado cambiar el commit).

## 9. Ensayo de 48 h: definición de métricas
**Franjas esperadas en 48 h = 48:** 16 de `commercial` (`41 */3`) + 32 de `commercial_upcoming` (`13 * * * *`, las 16 horas UTC múltiplo de 3 se excluyen porque las cubre la completa). Descubrimiento: 0 del Worker (los 2 del cron de GitHub no cuentan).
Definiciones (propuestas, para registrar franja por franja):
- **Despacho efectivo:** resultado `dispatched` y existe un run `workflow_dispatch`, actor `radarrisas-scheduler[bot]`, título `external_schedule <ciclo>@<franja>`, con `created_at` dentro de ±5 min del minuto nominal.
- **Intervalo cubierto por GitHub:** resultado `skipped_recent_run` **sin** `unverified`, con run de `schedule` (o manual) cuyo trabajo principal empezó dentro del intervalo mínimo. Las `unverified` no cuentan.
- **Ejecución exitosa:** run finalizado `success` (se registra el desenlace final de las activas).
- **Ejecución de control dentro de tolerancia** = franja con despacho efectivo exitoso **o** cubierta por GitHub con run exitoso. **Éxito del ensayo: ≥ 44 de 48** (91,7 %). Se informan por separado las tres cifras y las franjas por `paused`, `skipped_recent_failed`, `/fail`, sin invocación o fuera de ±5 min. Propuesta adicional (a decidir por usted): al menos 36 despachos efectivos, para que el éxito no dependa del cron de GitHub, que desde el 15-12 12:13Z solo registra 2 ejecuciones comerciales (05:54 y 06:07Z del 16-12) [C].
- **Fracaso inmediato:** cualquier run del bot con escritura, duplicado de franja, 4xx de autorización, error de CPU o hueco > 2 franjas seguidas (criterios del procedimiento 9).

## 10. Estado actual del Worker (solo lectura)
- `workers_list`/`get_worker_code` [C]: `radarrisas-scheduler` (id `e068e59b…`), modificado por última vez `2026-12-13T21:47:16Z`. El código desplegado es **idéntico en lógica al de `main` anterior a la corrección** (`recentRun` original, `CYCLES` con tres crons, `SCHEDULER_PAUSED`, sin imports). La corrección **no está desplegada**.
- No verificable desde aquí [I]: Cron Triggers actuales (último estado conocido `crons = []`, versión `f5eac5c6`), valor de `SCHEDULER_PAUSED` y secretos (la herramienta no expone triggers ni variables). Único indicio de que sigue sin disparar: sin ejecuciones del bot tras el 13-12 21:41Z en ambos workflows [C: `gh run list`].
- Pausa: `SCHEDULER_PAUSED=true` (panel de Cloudflare, sin redeploy) → el Worker no pide token ni despacha y pinga éxito con `{"status":"paused"}`.

## 11. Healthchecks: lo que necesito de usted
No tengo credencial ni herramienta para el panel [C]. Comprobaciones **suyas**:
1. ¿El check `radarrisas-scheduler` (periodo 1 h, gracia 30 min) está pausado o activo? Desde el 13-12 21:41Z no debe recibir pings; si está activo estará «down» y habrá alertas.
2. ¿La alerta llega al correo? ¿Quedó anotado el estado de los checks productivos (`commercial`, `discovery`)? No deben cambiar con el bot en ensayo.
3. Antes del ensayo: reactivar/desbloquear el check y anotar la hora de la primera señal «up».
4. Panel de Cloudflare: confirmar «No cron triggers», valor de `SCHEDULER_PAUSED` y que no hay despliegues posteriores a `f5eac5c6`.
5. GitHub: la App no está suspendida (Settings → Installations).
Nota: hay ping a Healthchecks incluso con :13 en hora múltiplo de 3 porque entonces dispara :41; la cadencia mínima es de un ping por hora, compatible con periodo 1 h + gracia 30 min.

## 12. No interferencia con R4 de esta noche [C]
R4 = `staging-discover-events.yml`, `codex/fase2-p0`, 17-12 00:20Z (21:20 Santiago), solo staging. El Worker solo puede despachar `discover-events.yml` y `verify-commercial.yml` en `main`, y **hoy no tiene cron activo** ni lo activaremos. Aun si se activara: grupos de concurrencia distintos, bases distintas (el ensayo lee producción, R4 escribe staging), el Worker no incluye el flujo de staging en `CYCLES` (solo existe `STAGING_TEST_CYCLE`, alcanzable únicamente por una ruta HTTP que exige `SELFTEST_TOKEN`, no cargado) y R4 es `trigger=manual` con actor propietario. Único recurso compartido: la capacidad de ejecutores de GitHub (público, gratuita). **Aun así recomiendo no solapar:** el control previo de R4 exige «sin ejecuciones concurrentes» y el procedimiento 9 pide una ventana sin R3/respaldos. Inicio del ensayo: después de cerrar R4 y su comparación (17-12 mañana, Santiago).

## 13. Procedimiento de integración, PR, despliegue, ensayo y reversión (todo requiere su autorización por paso)
**A. Integración (PR):** (1) autorización; (2) `git push origin local/fix-recentrun` y PR a `main` (descripción con §1–§8); (3) CI verde, revisión de usted; (4) opcional antes del PR: añadir la prueba §8-d; (5) merge **sin** desplegar. Reversión: `git revert` del merge; nada remoto cambia.
**B. Despliegue** (local, desde `scheduler/cloudflare-worker/`, `wrangler.toml` con `crons = []`): (1) `wrangler whoami`; (2) `wrangler deploy --dry-run --outdir` para validar el bundle con `../coordination.mjs`; (3) `wrangler deploy` (versión nueva sin cron; no hay efecto observable); (4) leer el código desplegado y compararlo con `dispatcher.mjs`. Reversión: `wrangler rollback f5eac5c6…`.
**C. Ensayo 48 h:** precondiciones: variable externa ausente; Healthchecks en orden (§11); R4 cerrada; sin ejecuciones en curso. `wrangler.toml`: `crons = ["41 */3 * * *", "13 * * * *"]` (sin `17 11`); anotar hora UTC de inicio y alinear el conteo a franjas. Seguimiento cada 12 h de: lista de runs del bot, `ignored/unverified` en los pings, CPU/errores. Cierre a las 48 h con tabla de 48 franjas y las tres cifras de §9.
**D. Reversión del ensayo (de menos a más drástica):** `SCHEDULER_PAUSED=true` · `crons = []` y `wrangler deploy` · `wrangler rollback` · suspender la App · `RADARRISAS_WRITE_ENABLED=false` (emergencia de datos). Ninguna toca datos.
**E. Más adelante (no incluido):** paso a escritura externa (`RADARRISAS_EXTERNAL_WRITE_ENABLED=true`) solo con decisión posterior, respaldo y F4.

## 14. Recomendación
1. **Autorizar el PR de `local/fix-recentrun` ahora o mañana** (riesgo bajo, sin efecto en producción hasta desplegar), idealmente con la prueba §8-d.
2. **No desplegar ni activar cron esta noche**; desplegar con `crons = []` mañana tras R4 y empezar el ensayo cuando usted confirme Healthchecks (§11).
3. Aprobar las definiciones de §9 (44/48; sugerido ≥ 36 despachos efectivos) y omitir el descubrimiento del ensayo (§8-a).
Espero su autorización expresa antes de cualquier push, PR, merge o despliegue.

## Alcance y límites
Sin tocar `codex/fase2-p0` (divergencia sin resolver), D5, E1, R3b ni F1. `git fetch origin main` solo actualizó la referencia remota local. Sin lectura de secretos ni de `.env*`.
