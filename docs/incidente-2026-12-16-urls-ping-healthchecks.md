# Incidente 2026-12-16 — URLs privadas de ping de Healthchecks visibles durante una revisión manual

**Estado: ABIERTO** (hasta confirmación expresa del propietario). Este documento no contiene URLs, UUID ni capturas.

## Hechos
- [I, confirmado por el propietario el 2026-12-16] Quedaron visibles **cinco** URLs privadas de ping: `radarrisas-scheduler`, Production Discovery, Production Commercial, Staging Discovery y Staging Commercial. No consta si hubo captura, grabación o difusión.
- Claude **no recibió ni vio** ningún valor. Verificado [C]: en el repositorio y `docs/` solo hay una URL de ping **inventada** de pruebas (`scripts/tests/workflow-monitoring.test.mjs`) y referencias genéricas a `hc-ping.com`; ninguna URL real.
- Precedente: incidente análogo del 2026-12-06 (cinco URLs en una captura), resuelto con la rotación consolidada (`~/RadarRisas-backups/c3-scripts/c3-rotate-all-ping-urls.sh`, sin valores en pantalla ni archivos).

## Impacto potencial
Con una URL, un tercero puede enviar pings falsos de éxito (enmascarar una caída), de inicio o de fallo (falsas alertas) a ese check. No da acceso a datos, a Supabase, GitHub ni Cloudflare, ni permite leer el estado. Riesgo por URL: Production Commercial/Discovery = alto (pueden ocultar una caída real del ciclo productivo); scheduler = bajo hoy (check en DOWN, sin cron) y alto durante el ensayo; staging = bajo (checks pausados e ignorando pings, según la configuración de C.3 [I]).

## Inventario de consumidores (sin valores) [C: workflows leídos; el panel de secretos lo confirma el propietario]
| # | Check | Secreto | Dónde se actualiza | Consumidor | Verificación posterior |
|---|---|---|---|---|---|
| 1 | `radarrisas-scheduler` | `HEALTHCHECKS_DISPATCHER_URL` | **Cloudflare**, Worker `radarrisas-scheduler` (`wrangler secret put`; crea una versión nueva) | `dispatcher.mjs`: `/start`, éxito con el desenlace, `/fail` | Fase 4: log del check con `/start` + éxito (cuerpo `status`) tras el disparo controlado; `wrangler tail` sin excepciones |
| 2 | Production Discovery | `HEALTHCHECKS_DISCOVERY_PING_URL` | **GitHub → Settings → Environments → `production` → Environment secrets** | `discover-events.yml` (en `main`), trabajo `discover`, paso «Notificar a Healthchecks» (también ciclos externos con escritura efectiva, PR #8) | Siguiente ejecución programada con escritura (cron diario `17 12` UTC): paso correcto y ping en el log del check nuevo |
| 3 | Production Commercial | `HEALTHCHECKS_COMMERCIAL_PING_URL` | GitHub → Environments → `production` | `verify-commercial.yml` (`main`), trabajo `verify`, mismo paso | Siguiente ciclo programado (`41 */3` o `13 *`) con escritura: paso correcto y ping en el log |
| 4 | Staging Discovery | `STAGING_HEALTHCHECKS_DISCOVERY_PING_URL` | GitHub → Environments → `staging` | `staging-discover-events.yml` (**`codex/fase2-p0`**, usada por R4) | Tras R4: ping de prueba manual; o la siguiente ejecución de staging autorizada |
| 5 | Staging Commercial | `STAGING_HEALTHCHECKS_COMMERCIAL_PING_URL` | GitHub → Environments → `staging` | `staging-verify-commercial.yml` (solo `codex/fase2-p0`, manual) | Ping de prueba manual / siguiente despacho autorizado |
Otros consumidores a descartar al rotar: copias en el Llavero, notas, scripts locales (`~/RadarRisas-backups/c3-scripts/*`, que piden las URLs por entrada oculta y no las almacenan), y la URL del respaldo (`scripts/backup/radarrisas-backup.sh`, parámetro propio: confirmar si ese check también estuvo visible; no está entre los cinco).
Comprobación de ubicación del secreto (nombres solo): GitHub → Settings → Secrets and variables → Actions → pestaña **Environment secrets** de `production` y `staging` (y confirmar que no existan copias a nivel de repositorio, retiradas en P0-F5).

## Secuencia de rotación propuesta (NO ejecutada; mínimo de interrupciones y sin tocar R4)
Principio: crear → cargar → validar → retirar. Las URLs nuevas solo entran por entrada oculta o por el panel del destino; nunca en chat, Git, informes ni capturas. Para cada check: **renombrar el actual `OBSOLETO - …` (no cambia su URL), crear el nuevo con idéntica configuración** (periodo, gracia, correo, tags; los de staging pausados e ignorando pings con reanudación manual, como en C.3), actualizar el secreto, validar y solo entonces borrar el obsoleto (eso invalida la URL expuesta).
| Orden | Qué | Cuándo | Por qué ahí |
|---|---|---|---|
| 1 | **Production Commercial** (#3) | Hoy, antes de las 20:45 (Santiago), justo después de un ciclo comercial | Es el de mayor riesgo; no comparte secretos ni entorno con R4 (`staging`); se valida en ≤ 3 h con el siguiente ciclo con escritura; se borra el obsoleto solo tras ver el ping nuevo |
| 2 | **Production Discovery** (#2) | Hoy, misma ventana | Idem; se valida con la ejecución diaria `17 12` UTC (09:17 Santiago del 17-12); se conserva el obsoleto hasta entonces |
| 3 | R4 | 21:20 | Sin cambios: usa `staging`/`staging-verifier`; **no rotar #4 ni #5 antes** |
| 4 | **Staging Discovery** (#4) y **Staging Commercial** (#5) | Tras cerrar R4 y su comparación | #4 lo consume R4: rotarlo antes arriesga el ping de R4 (el paso avisa sin fallar, pero perdería la señal) |
| 5 | **`radarrisas-scheduler`** (#1) | Con la Fase 3: después de desplegar el código nuevo sin cron y **antes de la Fase 4** | `wrangler secret put` crea una versión; hacerlo tras el despliegue evita una versión intermedia con código antiguo. Hoy el check está en DOWN y sin cron, riesgo bajo |
Alternativa de menor número de pasos: tras R4, ejecutar la rotación consolidada de una vez (una sola ventana) y la del scheduler con la Fase 3. Se evita así tocar secretos la tarde de R4; a cambio, las URLs de producción quedan expuestas hasta mañana.
**Reutilización del script de C.3:** `c3-rotate-all-ping-urls.sh` rota exactamente los cuatro secretos de GitHub (#2–#5) con entrada oculta y falla cerrado. **No usar tal cual:** su guarda `EXPECTED_MAIN` (`7f0a485…`) y su comentario («el main actual no usa estos secretos») están obsoletos, porque `main` (`c91a68c`) ya los consume. Revisarlo y actualizarlo es previo; no se ha modificado ni ejecutado.
## Verificación general tras cada rotación
1. Log del check nuevo: ping con la hora esperada y el cuerpo correcto; estado «up».
2. Registro de la ejecución de Actions: paso «Notificar a Healthchecks» correcto (sin advertencia de URL ausente/formato).
3. `gh secret list --env <entorno>` (solo nombres y fechas de actualización; requiere autorización).
4. El check obsoleto ya no recibe pings y se borra; si se conserva en pausa, confirmar que no reanuda.
5. Capturas solo del log y de la lista de nombres, sin URLs. Borrar capturas previas con URLs visibles.
6. Registrar en `STATUS.md` fecha, checks rotados y destinos. El incidente sigue abierto hasta confirmación expresa del propietario.


## Actualización (informe 14)

Procedimiento específico de rotación de las dos URLs de producción preparado y no ejecutado: `docs/informes-2026-12-16/14-preparacion-rotacion-ping-produccion.md`. El incidente sigue abierto hasta confirmación expresa del propietario.

## Estado de Production Commercial (16-12-2026)

- 18:32:16Z: secreto `HEALTHCHECKS_COMMERCIAL_PING_URL` (entorno `production`) actualizado por el propietario; conectividad verificada con `/log` (HTTP 200). Monitor antiguo renombrado «OBSOLETO - …», aún sin borrar. Verificación productiva y borrado pendientes.
- La URL del monitor nuevo quedó visible en una captura del propietario: debe borrarse; si hubiera salido de su equipo, repetir la rotación.

## Decisión del propietario: aceptación del riesgo residual (16-12-2026)

- El propietario decidió **mantener las URLs de ping actuales** y **cancelar todas las rotaciones pendientes o previstas antes del lanzamiento** (Commercial, Discovery, Staging y Scheduler). Acepta expresamente el **riesgo residual** de las URLs expuestas: quien las conozca podría enviar pings falsos de éxito o de fallo a esos monitores (no puede modificarlos ni leer datos de la aplicación) [I, documentación de Healthchecks].
- Se mantienen el monitoreo y las notificaciones existentes. No se volverán a proponer rotaciones por las exposiciones ya conocidas, **salvo evidencia de uso indebido** (p. ej. pings que no provienen de los workflows, estados que contradicen los registros de GitHub).
- Pendiente: completar la verificación programada de Production Commercial y, tras confirmación expresa del propietario, eliminar el monitor OBSOLETO. El incidente deja de tener acciones de rotación; su cierre formal es del propietario.
