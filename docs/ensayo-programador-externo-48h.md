# Ensayo de 48 h del programador externo (Cloudflare) — procedimiento

Estado: **preparado, no ejecutado**. Cada paso remoto (deploy, Cron Triggers) requiere autorización expresa del propietario. Requiere antes: PR de `recentRun` fusionado y desplegado con `crons = []`.

## Configuración (aceptada por el propietario, 2026-12-16)
- `wrangler.toml` local (ignorado por Git): `main = "entry.mjs"`, `crons = ["41 */3 * * *", "13 * * * *"]`. **Sin** `17 11 * * *`: el descubrimiento queda fuera del ensayo inicial (lo sigue cubriendo el cron de GitHub, `17 12 * * *`; la desalineación de una hora con `CYCLES` se resuelve antes de activar escrituras).
- Escrituras externas deshabilitadas: variable `RADARRISAS_EXTERNAL_WRITE_ENABLED` ausente (no se toca). Los despachos del bot corren en solo lectura y no notifican a Healthchecks de ciclo productivo.
- Duración 48 h = **48 franjas**: 16 del ciclo completo (`41 */3`) + 32 del de 36 h (`13 * * * *`; las 16 horas UTC múltiplo de 3 las cubre la completa).
- Éxito: **≥ 44 controles dentro de ±5 min** de la franja nominal.
- Objetivo de cobertura (no requisito): ≥ 36 despachos efectivos. Si GitHub cubre una franja, no despachar es correcto. Si hay pocos despachos efectivos se documenta la limitación y se decide si ampliar el ensayo (p. ej. +24 h) antes de pasar a escritura externa.
- Fracaso inmediato: escritura del bot, franja duplicada, 4xx de autorización, error «exceeded CPU», hueco > 2 franjas seguidas.

## Registro (por separado, franja a franja)
| Métrica | Fuente |
|---|---|
| Controles ejecutados (invocaciones del Worker, incl. omitidas/pausa) | `wrangler tail` / panel de Cloudflare |
| Despachos efectivos (`dispatched`; run del bot con título `external_schedule <ciclo>@<franja>` a ±5 min) | `gh run list` + cuerpo del ping |
| Franjas cubiertas por GitHub (`skipped_recent_run` sin `unverified`) | cuerpo del ping, `gh run view` |
| Ejecuciones exitosas / fallidas (desenlace final, también de las activas) | `gh run list` |
| Despachos duplicados (más de un run por franja) | títulos de los runs |
| Consumo de CPU | panel de Cloudflare (límite 10 ms), `wrangler tail` |
| Subrequests por invocación (esperado ≤ 14, máx. ≈ 19; límite 50) | cálculo + `wrangler tail` |
| Errores de API (4xx/5xx de GitHub, `/fail` en Healthchecks) | `wrangler tail`, panel de Healthchecks |

## Reversión (de menos a más drástica)
1. `SCHEDULER_PAUSED=true` (variable del Worker, panel de Cloudflare; ping de éxito `{"status":"paused"}`).
2. `crons = []` y `wrangler deploy`.
3. `wrangler rollback <versión anterior>` (última conocida: `f5eac5c6-51d1-4d13-90a1-b9bb0e31f240`).
4. Suspender la instalación de la GitHub App.
5. Emergencia de datos: `RADARRISAS_WRITE_ENABLED=false`.
Ninguna toca datos.
