# Propuesta: pausa controlada de escrituras durante la ventana del 22-12

Estado: PROPUESTA. **No ejecutada; ninguna variable modificada.** Requiere tu autorización expresa e independiente (cambio en GitHub). [C] comprobado en los workflows; [I] a confirmar.

## 1. Cómo funcionan hoy los controles [C]
- `Discovery` y `Commercial` se ejecutan por cron en `main`. Su escritura efectiva exige `vars.RADARRISAS_WRITE_ENABLED`; con valor distinto de `true` cada ciclo **sigue corriendo pero en ensayo (sin escribir)**. La evaluación final se hace en el script (`=== "true"`).
- `RADARRISAS_EXTERNAL_WRITE_ENABLED` solo afecta al programador externo (bot); si no está en `true` el bot solo ensaya. Hoy no es necesario tocarla [I: su valor actual no se consultó].
- Los ciclos programados notifican a Healthchecks (también los ensayos programados): una pausa **no** produce falsas alertas de ausencia, mientras los ciclos sigan corriendo. Un fallo sí enviaría `/fail`.
- Cron `13 * * * *` y `41 */3 * * *` de Commercial; Discovery con cron propio. GitHub los retrasa de forma irregular (hoy 16:06Z). La concurrencia agrupa y GitHub conserva una pendiente por grupo.
- La cartelera pública no depende de las automatizaciones: se sirve desde la base; una pausa no la altera.
- El archivado (pg_cron, `5 * * * *` hoy; `*/15` tras `apply-archivado`) **corre dentro de la base** y es independiente de `RADARRISAS_WRITE_ENABLED`: la pausa no lo detiene ni debe detenerlo (la validación natural de las 23:00 depende de él).

## 2. Propuesta
| Momento | Acción | Quién | Verificación |
|---|---|---|---|
| 22-12 13:15 | Fijar `RADARRISAS_WRITE_ENABLED=false` (variable de repositorio) | tú, en GitHub → Settings → Variables (con tu autorización) | `gh variable list -R SebaFloresFuentes/risas-rm` muestra `false` |
| 13:15–13:30 | Esperar a que terminen ejecuciones iniciadas antes (no hay cancelación forzada) | — | `gh run list --status in_progress,queued,waiting` = vacío durante 5 min seguidos |
| 13:30 | Go/No-Go (preflight) y firma del respaldo ya con huellas estables: la pausa elimina las escrituras comerciales, por lo que las huellas deberían coincidir en cada franja | — | `preflight` sin diferencias |
| Fases 1–5 | Como en `ventana-produccion-22-12.md`; las guardas siguen activas (el procedimiento no depende de la pausa) | — | — |
| Tras el postcheck Q1 (≈16:35–16:50) | **Restaurar** `RADARRISAS_WRITE_ENABLED=true` solo si el postcheck es limpio **y** el cerrojo está liberado/medido como corresponde; si falla algo, la variable sigue en `false` | tú | variable = `true` |
| 17:00 | Primera verificación tras reactivar: ciclo Commercial programado siguiente `succeeded`, sin duplicados ni cambios en campos editoriales; Healthchecks recibe ping | tú / yo (solo lectura) | `gh run list`; READ ONLY de conteos y huellas editoriales |
| 23:00 | Archivado natural (independiente de la variable) | pg_cron | ver `ventana-produccion-22-12.md` §7 |

Efectos y límites:
- **Ejecuciones iniciadas antes de la pausa:** continúan con la configuración con que arrancaron; por eso se espera el vaciado antes de la primera copia. Un ciclo que se encole durante la pausa corre en ensayo.
- **Ausencia de escrituras concurrentes:** no hay una prueba absoluta; se acredita con (a) `gh run` sin ejecuciones en curso, (b) huellas de respaldo idénticas entre franjas, (c) las guardas de `prod-phase.sh` (fallan cerrado).
- **Frescura comercial:** se pierden como máximo ~3 ciclos (unas 3 h); los precios/disponibilidad quedan con la última verificación (los errores nunca sobrescriben el último estado confirmado). Discovery (cron propio): si su hora cae en la ventana, corre en ensayo y las candidatas del día se recogerán en el siguiente ciclo.
- **Efectos en el cron heredado y el nuevo:** ninguno. `apply-archivado` reemplaza el job `5 * * * *` por `*/15` dentro de la transacción de la fase.
- **Si una fase falla:** la variable permanece en `false` hasta decidir (reversión o parada); no se restaura por reloj.
- **Riesgo propio de la pausa:** olvidarse de restaurarla. Mitigación: es el último paso de la lista y se verifica con el primer ciclo posterior.
- **Alternativa sin pausa:** confiar solo en las guardas (más abortos por huellas distintas, más franjas). Recomendación: **pausa recomendada**, porque reduce abortos sin tocar la seguridad.
