# Informe 14 — Preparación de la rotación de las dos URLs de ping de producción

Fecha: 16-12-2026 (≈15:10 Santiago, UTC−3). Etiquetas: **[C]** comprobado por Claude · **[I]** informado/documentación · **[NV]** no verificable por Claude.

**Estado:** solo preparación. **No se ha regenerado ninguna URL, no se ha modificado ningún secreto, no se ha tocado Cloudflare, staging, workflows ni R4.** Claude nunca vio ningún valor de URL. Este informe no contiene URLs ni UUID.

## 1. Decisión del propietario (recordatorio)

Rotar **antes de las 20:45** las dos URLs de producción (primero **Production Commercial**, y tras verificarla, **Production Discovery**). Staging Discovery, Staging Commercial y `radarrisas-scheduler` quedan para después de R4. El incidente sigue **abierto** hasta confirmación expresa del propietario.

## 2. Revisión de `c3-rotate-all-ping-urls.sh` (no se ejecuta)

| Pieza | Decisión |
|---|---|
| `EXPECTED_MAIN=7f0a485…` y el comentario «el main actual no usa estos secretos» | **Obsoletos**: `main` es `c91a68c…` y consume ambos secretos. Ejecutado tal cual abortaría (o, peor, se apoyaría en una premisa falsa). **No se usa.** |
| Alcance: 4 secretos de staging+producción, 3 entornos | Demasiado amplio: tocaría staging (R4). **Descartado.** |
| Validación de formato, `read -s`, limpieza del portapapeles, `umask 077`, rechazo de `set -x`, instantáneas de nombres+fechas, abortar con ejecuciones activas, verificación posterior de que solo cambió el secreto objetivo, `printf … \| gh secret set` | **Reutilizadas** en el script nuevo. |

Script nuevo, fuera de Git (0700): `~/RadarRisas-backups/c3-scripts/rotate-production-ping.sh` (sha256 `482ac449874d2b65ec7cc855101316cbc903436ad37e66e2ef2039adc3be1e0c` — **actualizar si se edita**). Subcomandos: `preflight`, `rotate`, `restore`, `verify-run`, `verify-old-invalid`; argumento `commercial` o `discovery`. Solo opera sobre el entorno `production` y un único secreto por invocación; rechaza cualquier nombre `STAGING_*`.

## 3. Consumidores verificados en `main` [C]

| Check | Secreto (entorno `production`) | Workflow / trabajo / paso |
|---|---|---|
| Production Commercial | `HEALTHCHECKS_COMMERCIAL_PING_URL` | `verify-commercial.yml` · `verify` · «Notificar a Healthchecks» (`if: always()`, éxito o `/fail`) |
| Production Discovery | `HEALTHCHECKS_DISCOVERY_PING_URL` | `discover-events.yml` · `discover` · mismo paso |

El script lo **comprueba en vivo contra `main`** (`preflight`): que el workflow siga consumiendo `secrets.<NOMBRE>` y `environment: production`. Además comprueba que el secreto exista en el entorno, que no haya secretos de Healthchecks a nivel de repositorio, y que `main` siga en `c91a68c…` (se puede sobrescribir con `RADARRISAS_EXPECTED_MAIN=<sha completo>` solo tras revisar el cambio).
**[NV]** El valor actual de cada secreto y si los secretos tienen más consumidores fuera del repositorio (p. ej. un script local): Claude no puede leerlos.

Comportamiento relevante del paso de ping: si el secreto falta o su formato es inválido, solo emite una advertencia y el paso termina en éxito. **Por eso un workflow en verde no demuestra que el ping funcionó**: hay que leer el registro del paso («Healthchecks notificado (success)») y el panel del monitor.

## 4. Mecanismo de entrada segura de las URLs [C: probado con simuladores]

- Las URLs se teclean/pegan en `read -r -s` (sin eco); nunca como argumento, variable exportada, archivo, historial ni informe.
- `gh secret set` y `curl -K -` reciben la URL **por entrada estándar**; el script limpia el portapapeles al terminar de leer y borra las variables al salir (`trap … EXIT`).
- Se rechaza `set -x`, URLs que acaben en `/fail`, `/start`, `/log` o en número, y que la nueva sea igual a la antigua.
- Efecto secundario aceptado: el portapapeles queda vacío tras cada pegado; la URL se vuelve a copiar desde el panel.

## 5. Procedimiento exacto (el propietario ejecuta; Claude no)

**Ventana horaria.** Los ciclos de producción corren en los minutos `:13` (cada hora) y `:41` (cada 3 h UTC) y GitHub suele retrasarlos. Ejecute `rotate` en **minutos 52–59 o 24–29** de cualquier hora (los minutos son los mismos en UTC y en Chile). El script además aborta si hay ejecuciones activas o en cola, antes de empezar y justo antes de escribir.

### 5.1 Production Commercial (ahora)
1. Terminal (comprobaciones de solo lectura):
   ```bash
   bash ~/RadarRisas-backups/c3-scripts/rotate-production-ping.sh preflight commercial
   ```
2. Healthchecks (manual): renombrar «RadarRisas - Production - Commercial» a «OBSOLETO - Production - Commercial» (su URL no cambia) y crear un monitor nuevo «RadarRisas - Production - Commercial» con **la misma configuración** (periodo, gracia, integraciones/correo, etiquetas). El monitor nuevo nace en estado «new» y no genera alertas hasta recibir su primer ping.
3. Rotar (pide: URL antigua → URL nueva → palabra de confirmación):
   ```bash
   bash ~/RadarRisas-backups/c3-scripts/rotate-production-ping.sh rotate commercial
   ```
   Hace `POST <nueva>/log` (**solo conectividad: no cambia el estado del monitor, nunca envía una señal de éxito**), pide escribir `ROTAR-COMMERCIAL`, actualiza únicamente `HEALTHCHECKS_COMMERCIAL_PING_URL` en `production` y comprueba que ningún otro secreto/variable cambió. Anote la hora UTC que imprime.
4. Healthchecks: **pausar** «OBSOLETO - Production - Commercial» (si no, pasará a DOWN y alertará en falso al dejar de recibir pings).
5. Esperar el siguiente ciclo programado productivo y verificar (solo lectura):
   ```bash
   bash ~/RadarRisas-backups/c3-scripts/rotate-production-ping.sh verify-run commercial 2026-12-16T18:xx:xxZ
   ```
   (sustituya por la hora UTC impresa en el paso 3). Salida 0 = el paso «Notificar a Healthchecks» terminó y su registro dice «notificado (success)»; salida 3 = aún no hay ejecución (esperar); salida 4 = no confirmado (ver §7). Confirme además en el panel que el monitor **nuevo** muestra un ping de esa hora y estado «up».
6. Solo entonces, borrar «OBSOLETO - Production - Commercial» en Healthchecks y comprobar la invalidación:
   ```bash
   bash ~/RadarRisas-backups/c3-scripts/rotate-production-ping.sh verify-old-invalid commercial
   ```
   (introduce la URL antigua oculta; HTTP 404 = invalidada; HTTP 200 = el monitor sigue existiendo; la API de ping responde 404 a un UUID inexistente en los endpoints `/log`).

### 5.2 Production Discovery (solo después de 5.1 verificada)
Mismos pasos con `discovery`. **Diferencia:** su único ciclo es el diario 12:17 UTC (09:17 Chile) y despachar el workflow de producción requeriría una autorización adicional que no existe. Por tanto la **verificación productiva ocurre el 17-12-2026 ≥ 09:17** (con el retraso habitual de GitHub). Hasta entonces: rotar el secreto, **pausar** el monitor OBSOLETO y **no borrarlo**; tras `verify-run discovery 2026-12-16T…Z` correcto, borrarlo y ejecutar `verify-old-invalid discovery`. Si prefiere esperar a ese ciclo para rotar Discovery, el riesgo residual es solo que la URL expuesta de ese monitor siga viva unas horas más.

**Qué neutraliza el riesgo de inmediato:** en cuanto el secreto apunta a un monitor con UUID nuevo, quien conozca la URL antigua solo puede ensuciar un monitor obsoleto y pausado; ya no puede simular un «ok» del monitor que vigila producción. El borrado posterior cierra el resto.

## 6. Recuperación si algo falla

| Fallo | Estado real | Acción |
|---|---|---|
| `/log` de la URL nueva ≠ 200 | Nada modificado | Revisar el monitor nuevo / URL pegada; repetir `rotate` |
| `gh secret set` falla | Nada modificado (la URL antigua sigue vigente, el monitor antiguo sigue activo) | Reintentar |
| Se guardó una URL equivocada pero válida | Ping a otro monitor | `restore` con la URL antigua (el monitor OBSOLETO **no se ha borrado ni debe borrarse hasta verificar**); reanudar el monitor OBSOLETO si estaba pausado |
| `verify-run` = no confirmado («sin configurar», «formato», «No se pudo notificar» o `(failure)`) | Monitoreo degradado | `restore commercial` (devuelve la URL antigua, aún existente) y revisar; reanudar el monitor OBSOLETO |
| Monitor antiguo ya borrado y el nuevo falla | Sin respaldo | Crear otro monitor nuevo y repetir `rotate`; por eso **nunca se borra antes de verificar** |

`restore` hace `POST /log` a la URL antigua para confirmar que aún existe (HTTP 200) antes de reescribir el secreto y exige `RESTAURAR-<NOMBRE>`.

## 7. Prueba de conectividad ≠ ejecución productiva

- Conectividad = `POST /log`: el monitor registra el evento **sin cambiar de estado** (documentación de Healthchecks, endpoint «Log»). No puede producir un «up» falso. [C: documentación leída hoy]
- Ejecución productiva = paso «Notificar a Healthchecks» de una **ejecución `schedule` real** de `main` que termina con `Healthchecks notificado (success)`; `verify-run` solo acepta ese caso. Una ejecución con `(failure)` envía `/fail` y se reporta como **no confirmada**.
- No se despacha ningún workflow de producción ni se envía ningún ping de éxito manual.

## 8. Pruebas del script [C, con simuladores, sin red ni credenciales]

`bash -n` correcto. Banco con `gh`/`curl`/`pbcopy` simulados: **16 escenarios** — preflight correcto; `main` distinto; workflow sin el secreto; ejecución activa; rotate correcto; nueva = antigua; `/log` 404; formato `/fail`; confirmación errónea; fallo de `gh secret set`; restore; invalidación 404 y 200; verify-run con éxito, sin ejecución y con «sin configurar». Resultados: todos se comportaron como se esperaba; **0 fugas de URL** en salida y registro; las únicas llamadas de red simuladas fueron `POST …/log` (ningún ping de éxito ni `/fail`); las escrituras `gh` fueron solo `secret set` del secreto objetivo.
**Límites [NV]:** no probado contra GitHub ni Healthchecks reales; el formato real de `gh run view --log` y los permisos del `gh` del propietario (listar secretos de entorno) deben comprobarse con `preflight`, que es de solo lectura. Defecto corregido durante las pruebas: la selección del trabajo de Discovery por nombre (`Buscar funciones de comedia`) no coincidía; ahora se busca el paso por nombre en cualquier trabajo.

## 9. ID de instalación de la GitHub App

**190166700 es solo referencia histórica**, no confirmación del valor del secreto actual. Fase 4 (autenticación real) debe verificar **funcionalmente** que el token emitido corresponde a esa instalación y solo al repositorio `risas-rm` (listar `GET /installation/repositories` con el token de instalación debe devolver exactamente ese repositorio, y la lectura de las ejecuciones de `main` debe funcionar). [NV] hasta entonces.

## 10. Evidencia del ensayo de 48 h sin depender solo de `wrangler tail` (evaluación; **no se crea nada**)

| Opción | Cubre | Costo / límites | Estado |
|---|---|---|---|
| GitHub Actions API (ya en `observe-ensayo.mjs`) | Qué ejecuciones existen, su título, evento, actor, conclusión | USD 0 | Disponible |
| **Workers Logs** (Cloudflare) | Un evento de invocación por cada disparo `scheduled` (hora, resultado, CPU), incluso sin despacho; consultable en el panel y exportable a JSON/CSV | Incluido en Free. Documentación actual: desde el 01-12-2026 aplica el modelo «Observability»: **Free = 0,5 GB/día de ingestión y 7 días de retención; al llegar al tope deja de ingerir (no cobra)**. El panel del propietario mostró «0 de 200.000 eventos» (modelo anterior): **discrepancia a revisar en el panel antes de decidir** [NV]. 48 invocaciones/día son ínfimas frente a ambos topes | Requiere activar `[observability] enabled = true` en `wrangler.toml` al desplegar (hoy `false`): es un cambio remoto → decisión en Fase 3. El Worker no tiene `console.log`, así que solo se vería la metadata de la invocación, no el motivo de cada decisión (`dispatch`/`skipped_recent_run`); añadir un `console.log` de una línea sería un cambio de código fuera de la autorización actual |
| **API de Healthchecks, clave de solo lectura** | Documentación leída hoy: la clave de solo lectura **solo** sirve para listar/ver checks (con `last_ping`, `n_pings`), cambios de estado (`flips`) e insignias, y omite datos sensibles (incluidas las URLs de ping). **El endpoint de log de pings (`/checks/<uuid>/pings/`) no figura entre los permitidos** | Gratis, pero crea una credencial | **No cubre el registro por franja**; sirve como control grueso (último ping, n.º de pings, caídas). Obtener el detalle por ping exigiría una clave de lectura-escritura (puede borrar/pausar checks): **no recomendada** |
| Panel de Healthchecks (manual) | Registro de pings del check `radarrisas-scheduler` | Sin costo; retención del log en el plan gratuito **[NV]** | Exportación manual al cierre del ensayo (captura/copia) |

**Recomendación (a decidir por el propietario):** combinar (1) GitHub Actions API + (2) Workers Logs activado en la Fase 3 con muestreo 100 % + (3) clave de solo lectura **solo si** quiere el control grueso; descartar claves de lectura-escritura. `wrangler tail` queda como apoyo opcional, no como única fuente. No se crea ninguna clave ni se activa ningún servicio hasta su decisión expresa.

## 11. Lo que NO se ha hecho

No se regeneró ninguna URL, no se modificó ningún secreto, no se desplegó ni se activó ningún cron, no se despachó ningún workflow, no se escribió en staging/producción, no se contrató nada, no se tocó el Worker, R4, `codex/fase2-p0` ni el procedimiento de la Fase 3.

## 12. Pendiente

- Autorización expresa para que el propietario ejecute §5.1 y, después, §5.2.
- Staging Discovery, Staging Commercial y la URL de `radarrisas-scheduler`: después de R4 (esta última se cambia con `wrangler secret put` tras la Fase 3 y antes de la Fase 4).
- Decisión sobre la observabilidad del ensayo (§10).
- Cierre del incidente: solo con confirmación expresa del propietario tras borrar los cinco monitores antiguos y verificar su invalidación.
- Siguiente trabajo indicado: diagnóstico de categorías de Comedy Pass y Ticketplus.
