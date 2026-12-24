# Procedimiento: ensayo del programador externo (Cloudflare Workers) — PREPARADO, NO EJECUTADO

> **Corrección 2026-12-15 (tarde):** la primera versión se escribió leyendo `scheduler/` de `codex/fase2-p0`, que está desfasada respecto de `main`. El Worker desplegado coincide con `main` (incluye `SCHEDULER_PAUSED`). La cobertura de coexistencia con el cron de GitHub se analizó de nuevo contra `main`: ver `12-hallazgos-cloudflare-y-fuentes.md`. En `main`, `coordination.mjs` además usa `coverMinutes` (descubrimiento 1200 min, completo 90, próximas 36 h 50).

Fuentes: `scheduler/cloudflare-worker/dispatcher.mjs`, `wrangler.example.toml`, `docs/guia-programador-externo.md` §6, workflows de producción en `main` (`30adf46`). Estado actual [C/I]: Worker `radarrisas-scheduler` sin Cron Triggers (versión `f5eac5c6`), GitHub App instalada, bot `radarrisas-scheduler[bot]` (ID 366163256), variable `RADARRISAS_EXTERNAL_WRITE_ENABLED` ausente.

## 0. Idea central
El ensayo es un **ensayo de producción en simulación, no de staging**: con `RADARRISAS_EXTERNAL_WRITE_ENABLED` ausente, un despacho del bot corre en modo lectura (`RADARRISAS_WRITE_ENABLED=false` calculado por el workflow, sin Healthchecks de ciclo y sin escritura) y el cron de GitHub **no se omite** y sigue escribiendo como hasta ahora. El despacho de prueba de lectura del 13-12 21:41Z ya validó esa ruta. El cron de staging no existe: `STAGING_TEST_CYCLE` solo se llama por HTTP manual (`/staging-dispatch-test`, doble llave) y el código no permite cron a staging; añadirlo exigiría un cambio de código que no recomiendo.

## 1. Configuración exacta
`wrangler.toml` (local, ignorado por Git):
```toml
name = "radarrisas-scheduler"
main = "dispatcher.mjs"
compatibility_date = "2026-12-01"
workers_dev = false
preview_urls = false
[triggers]
crons = ["17 11 * * *", "41 */3 * * *", "13 * * * *"]
```
Idéntica a `wrangler.example.toml` (una prueba exige que coincida con `CYCLES`). Secretos ya cargados: `GITHUB_APP_ID`, `GITHUB_APP_INSTALLATION_ID`, `GITHUB_APP_PRIVATE_KEY`, `HEALTHCHECKS_DISPATCHER_URL`; sin `SELFTEST_TOKEN` ni `STAGING_TEST_ENABLED` (sin rutas HTTP).
Despliegue: `npx wrangler deploy` desde `scheduler/cloudflare-worker/` (autorización explícita; comprobar antes `wrangler whoami` y que el código desplegado == `dispatcher.mjs` de `main`).

## 2. Frecuencia
- `17 11 * * *` → descubrimiento diario (UTC) = 08:17 Santiago.
- `41 */3 * * *` → comercial completo cada 3 h.
- `13 * * * *` → comercial de próximas 36 h cada hora (se omite en horas múltiplos de 3).
33 invocaciones/día. Cron triggers usados: 3 de 5 permitidos en el plan gratuito.

## 3. Healthchecks
Check `radarrisas-scheduler`: periodo 1 h, gracia 30 min, ping `/start`, éxito con el resultado del despacho y `/fail` con el motivo (solo URL secreta). Antes de desplegar: el propietario comprueba que el check no esté pausado y que su alerta llegue al correo; tras el primer disparo debe pasar a «up». El estado actual del panel no es verificable desde la sesión.

## 4. Duración
Mínimo 48 h (≥ 2 descubrimientos y ≥ 16 completos). Propuesta: arranque inmediatamente después del control de R3 y no solapado con él; cierre con evaluación a las 48 h. No pasar a escritura (`RADARRISAS_EXTERNAL_WRITE_ENABLED=true`) sin una decisión posterior y respaldo/F4.

## 5. Prevención de duplicados (capas)
1. `recentRun`: no despacha si existe una ejecución del mismo workflow dentro de `minGapMinutes` (360 / 20 / 25 min).
2. Franja `ciclo@minuto UTC` en `run-name` y reintentos que primero buscan la franja (sin duplicar tras 5xx/red).
3. `coordinate` del workflow valida la franja y solo cree el título si el actor es el bot o el evento es `schedule`.
4. Grupo de concurrencia: en ensayo, las ejecuciones del bot usan grupo propio de solo lectura (`…-readonly-<run_id>`) y no se mezclan con las de escritura.
5. El Worker nunca reintenta un workflow fallido ni usa `rerun`.

## 6. Prevención de escrituras no autorizadas
- El bot solo despacha con `trigger=external_schedule` y `write_enabled=false`; el workflow rechaza otra combinación (condición `if` del job) y calcula `RADARRISAS_WRITE_ENABLED=false` mientras `RADARRISAS_EXTERNAL_WRITE_ENABLED != 'true'`.
- El Worker no tiene secretos de Supabase; permiso de la App «Actions: read and write» sobre un solo repositorio; token de instalación de 1 h limitado a `actions: write`.
- Sin rutas HTTP (sin `SELFTEST_TOKEN`, 404 en todo).
- Vigilancia durante el ensayo: toda ejecución con actor bot debe tener `RADARRISAS_WRITE_ENABLED=false`; ningún cambio en `events`/`event_candidates` atribuible a ellas.

## 7. Criterios de éxito (48 h)
- ≥ 90 % de las franjas esperadas con ejecución del bot a ±5 min (frente al ~15 % del cron de GitHub observado), sin duplicados por franja.
- 100 % de las ejecuciones del bot en solo lectura y sin errores de autenticación.
- Healthchecks «up» sin alertas; el cron de GitHub continúa escribiendo sin cambios y sin ejecuciones canceladas.
- Cero cambios en eventos/candidatas por la ruta del bot; tabla de franjas esperadas vs reales anexa.
Fracaso: cualquier escritura del bot, duplicado, 4xx de autorización o hueco > 2 franjas seguidas.

## 8. Desactivación y rollback (de menos a más drástico)
1. `RADARRISAS_EXTERNAL_WRITE_ENABLED=false` (o ausente): ya es el estado del ensayo.
2. Quitar los cron: `crons = []` y `npx wrangler deploy` (vuelve a la versión `f5eac5c6`; minutos).
3. `SCHEDULER_PAUSED=true` como variable del Worker (en el panel de Cloudflare, sin redeploy de código): **implementado y desplegado** [C, 2026-12-15: código leído de Cloudflare y de `origin/main`, prueba en `external-scheduler.test.mjs`]. Con la pausa el Worker no pide token ni despacha y envía un ping de éxito con `{"status":"paused"}` (el check queda «up»: el estado de pausa solo se ve en el cuerpo del ping, no como alerta).
4. Suspender la instalación de la App (inmediato; revoca todo despacho).
5. Emergencia de datos: `RADARRISAS_WRITE_ENABLED=false` (afecta igual al cron).
Rollback de despliegue: `npx wrangler rollback <version>` o redeploy de `crons = []`.

## 9. Consumo estimado (USD 0) [I]
- Cloudflare Workers gratuito: 33 invocaciones/día de 100 000 permitidas; ≈ 6 subrequests por invocación (límite 50); CPU < 10 ms por firma RS256 [no medido en cron; la autoprueba funcionó]; 3 de 5 cron triggers.
- GitHub Actions: repositorio **público** → minutos de ejecutores estándar gratuitos; el ensayo añade ≈ 32 ejecuciones/día de ~90 s (≈ 48 min/día) sin coste.
- Healthchecks: plan gratuito, 3 de 20 checks.
- GitHub App: sin coste. Total 0 USD/mes.

## 10. Prerrequisitos y autorizaciones solicitadas
Panel de Healthchecks revisado; ventana sin R3 ni respaldos; autorización para (a) desplegar con cron (cambio remoto en Cloudflare), (b) el cierre a las 48 h. Hasta entonces Cloudflare sigue sin cron.
