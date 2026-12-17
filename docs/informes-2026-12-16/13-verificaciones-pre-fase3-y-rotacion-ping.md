# Informe 13 (16-12-2026) — Verificaciones previas a la Fase 3, observabilidad por franja y rotación de URLs de ping

Fase 3 **no autorizada** y pospuesta hasta el cierre satisfactorio de R4. Sin despliegue, crons, cambios remotos, secretos regenerados, workflows despachados ni escrituras en staging/producción. Etiquetas: [C] comprobado · [I] informado · [NV] no verificable por Claude.

## 1. Nombres de los cuatro secretos del Worker [C]
`wrangler@4.163.0 secret list --name radarrisas-scheduler --format json` (desde `../risas-rm-worker-deploy`, sesión de Wrangler ya iniciada; solo nombres y tipo, sin valores): exactamente
`GITHUB_APP_ID`, `GITHUB_APP_INSTALLATION_ID`, `GITHUB_APP_PRIVATE_KEY`, `HEALTHCHECKS_DISPATCHER_URL` (todos `secret_text`). Coincide con lo esperado, sin extras. Un despliegue no los borra (documentación de Cloudflare).

## 2. Identificador de instalación de la GitHub App [NV]
- Valor esperado: **no está documentado en el repositorio, STATUS ni los informes**, y el secreto no se puede leer (por diseño). Por tanto no puedo afirmar su valor ni darlo por confirmado.
- Procedimiento para contrastarlo (propietario):
  1. GitHub → foto de perfil → **Settings → Applications → Installed GitHub Apps → RadarRisas Scheduler → Configure**. La URL termina en `/settings/installations/<ID numérico>`: anote ese número (no es secreto; puede pegarlo en el chat para registrarlo).
  2. Contraste con lo que se cargó: su registro de la carga (Llavero/notas de la configuración del 2026-12-07) o el panel de Cloudflare solo confirma que el secreto existe, no su valor.
  3. Contraste funcional, sin leer el secreto: en la **Fase 4** el Worker pide `POST /app/installations/<ID>/access_tokens` con un solo repositorio; que devuelva un token (y que el Worker despache o salte con cobertura verificada, sin `/fail` por 401/404) prueba que el ID corresponde a esa App y a ese repositorio. Antecedente [C]: el 13-12 21:41Z el mismo secreto produjo un despacho del bot (`49167599629`).
  4. Si el ID del panel no coincidiera con el cargado: no desplegar; corregirlo con `wrangler secret put GITHUB_APP_INSTALLATION_ID` (autorización aparte).

## 3. Cómo confirmar el plan gratuito de Cloudflare
- **Ruta 1 (plan de Workers):** dash.cloudflare.com → **Workers & Pages → Plans** (equivale al enlace `dash.cloudflare.com/?to=/:account/workers/plans`). Esperado: plan **Free** marcado como actual, sin botón de «Manage subscription» ni fecha de renovación. Impide continuar: «Workers Paid» o «Standard».
- **Ruta 2 (facturación):** **Manage Account → Billing → Subscriptions** (y **Billable Usage**): sin suscripción de Workers; sin método de pago obligatorio ni cargos. Sin límites de gasto aplicables (solo existen en Paid).
- **Ruta 3 (consumo):** Worker → **Metrics**: solicitudes frente a 100 000/día; Account Home → **Workers & Pages** (cuota diaria).
- Captura: pantalla de Plans con el plan actual y la de Subscriptions (sin datos de pago). Ya declarado por usted: 0/100 000 solicitudes y 0/200 000 eventos; el plan en sí queda pendiente de esa captura [NV].

## 4. ¿Registra la observabilidad cada franja, incluso sin despacho?
**Antes de hoy: no.** El informe se apoyaba solo en `gh`: sin ejecución del bot, una franja «cubierta por GitHub» se veía, pero un disparo que saltó por `skipped_recent_failed`, `paused` o falló (`/fail`) era indistinguible de un Worker que no disparó. Ahora `observe-ensayo.mjs` combina **tres fuentes**:
| Fuente | Qué prueba | Cómo se obtiene |
|---|---|---|
| GitHub (`gh`, automático) | despacho efectivo del bot (título `external_schedule <ciclo>@<franja>`), ejecuciones programadas que cubren | el propio script |
| `wrangler tail --format json` (`--tail-log`) | **el Worker disparó** (cron + `scheduledTime`), resultado `ok`/excepción, CPU si el evento la incluye | sesión abierta; cortar y reabrir tiene huecos |
| Log de Healthchecks (`--hc-log`, JSON de la API v3 con clave de solo lectura, o equivalente) | **estado de negocio** de cada disparo: `dispatched`, `skipped_recent_run`, `skipped_recent_failed`, `paused` o motivo del `/fail` | el propietario exporta o copia el log |
- [C] Probado con datos sintéticos: 3 franjas, una con `skipped_recent_run`, una `paused` y una con `/fail` + excepción, sin despacho en ninguna → las tres quedan registradas con su estado y se cuentan como «controles ejecutados»; solo `skipped_recent_run` cuenta como control dentro de tolerancia (`paused`/`fail` no). Una franja sin ningún registro aparece como `sin_evidencia` (sin `--tail-log/--hc-log`) o `sin_disparo_ni_control` (con ellos): se distingue «no hay datos» de «no disparó».
- [C] Probado con datos reales: la ejecución `49167599629` del 13-12 se registra como despacho efectivo exitoso.
- Limitaciones honestas: (a) las franjas `13 *` de horas múltiplo de 3 no son franjas (el Worker sale antes de pingar); (b) `wrangler tail` no es continuo durante 48 h: el panel de Cloudflare → **Metrics** cubre invocaciones y errores agregados; (c) el estado de negocio solo está en Healthchecks (el Worker no escribe `console.log`); una línea `console.log(JSON.stringify(outcome))` haría que `tail` lo muestre, pero es un cambio de código fuera de esta autorización; (d) la clave de solo lectura de la API de Healthchecks es una credencial: crearla es decisión del propietario, y sin ella el log se copia a mano.
- Registro por separado de lo pedido: controles ejecutados, despachos efectivos, franjas cubiertas por GitHub, exitosas, fallidas, duplicados, CPU, subrequests y errores de API (cabecera del informe del script).

## 5. Subrequests: estimados vs. efectivamente medidos
- **Medidos [C, simulación con el código real, `fetch` instrumentado, no en Cloudflare]:** pausa 1 (solo ping); sin ejecuciones previas → despacho 5 (3 GitHub + 2 Healthchecks); una ejecución de GitHub que cubre 5; diez ejecuciones omitidas + despacho 15; despacho con 2 reintentos 9; diez omitidas + 2 reintentos **19 (máximo)**. Límite del plan gratuito: 50.
- **Estimados [no medidos]:** el uso real en Cloudflare (solicitudes, CPU, subrequests efectivos por invocación) hasta la Fase 4/6; el panel de Metrics y `wrangler tail` darán invocaciones y CPU, pero **no** subrequests por invocación (el Worker no los cuenta). Hoy se informan como «medido en simulación 1–19; operativo esperado 5–15».

## 6. Incidente de Healthchecks (actualizado)
Cinco URLs confirmadas visibles. Documento actualizado: `docs/incidente-2026-12-16-urls-ping-healthchecks.md` (inventario de consumidores, ubicación de cada secreto, verificación y secuencia). Resumen de la secuencia: **Production Commercial y Production Discovery** hoy antes de las 20:45 (no comparten entorno con R4); **R4 a las 21:20 sin tocar los secretos de staging**; **Staging Discovery/Commercial** después de cerrar R4; **`radarrisas-scheduler`** con la Fase 3, antes de la Fase 4. Existe un script de la rotación del 06-12 reutilizable tras actualizar su guarda `EXPECTED_MAIN` y su comentario (obsoletos). Alternativa: toda la rotación tras R4. Nada regenerado ni modificado.

## 7. Programador externo preparado para retomar después de R4
Estado [C]: `main` = `c91a68c`; Worker en `f5eac5c6` sin cron; worktree `../risas-rm-worker-deploy` limpio, `wrangler.toml` local con `entry.mjs` y `crons = []`; Wrangler 4.163.0; bundle (huella `4ed29b95…d6be`), 92/92 y ESLint; scripts en `~/RadarRisas-backups/scheduler/deploy/` (`preflight.mjs`, `deploy-phase3.sh`, `observe-ensayo.mjs`). Secretos del Worker: 4 nombres correctos.
Lista de reanudación (cada punto con su autorización):
1. R4 cerrada y comparada; sin ejecuciones de staging en curso. Decidir la rotación (informe/incidente).
2. Repetir Fase 0 en 5 minutos: `ls-remote main` (= `c91a68c` o revisar si cambió), variable externa ausente, sin ejecuciones activas, `preflight.mjs` 14/14, `workers_list` sin cambios, Healthchecks (estado DOWN esperado).
3. Pendientes del propietario: ID de instalación (§2) y captura del plan (§3).
4. Fase 3: `bash ~/RadarRisas-backups/scheduler/deploy/deploy-phase3.sh` (confirmación `DESPLEGAR-FASE-3`); verificar sin cron, 4 secretos, versión nueva; rotar #1 si procede.
5. Fase 4: disparo único de autenticación real con `wrangler tail` abierto y `--hc-log`; Fase 5: ensayo de 48 h; informe con `observe-ensayo.mjs`.

## 8. R4 [C]
Intacta: `codex/fase2-p0` remoto `542e148`, carpeta `r4/` sin cambios, sin ejecuciones de staging activas. Nada de este informe toca Cloudflare, GitHub, Healthchecks ni Supabase salvo lecturas (`wrangler secret list` solo nombres).

Siguiente paso a su indicación: diagnóstico de categorías de Comedy Pass y Ticketplus.
