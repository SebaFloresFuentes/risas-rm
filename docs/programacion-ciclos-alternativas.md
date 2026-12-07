# Programación de los ciclos productivos: diagnóstico y alternativas

Fecha: 2026-12-07. Solo análisis. No se implementa ningún programador nuevo
ni se modifican los cron productivos. **[C]** comprobado en esta sesión;
**[I]** dato informado (documentación de proveedores o conocimiento
general), que hay que verificar antes de decidir.

## 1. Diagnóstico [C]

Datos de `gh run list` y `gh run view`, solo lectura.

| Workflow | Cron configurado | Ejecuciones esperadas | Observado |
|---|---|---|---|
| Descubrimiento | `17 12 * * *` (09:17 Chile) | 1/día | 10 en 11 días (falta el 30-11). Inicio real entre 01:53Z y 21:26Z: retraso típico de unas 8 h y, a veces, más de 12 h |
| Verificación comercial | `41 */3` + `13 *` | unas 32/día | 15 entre el 04-12 y el 06-12 (unas 5/día). Huecos de hasta unas 8 h. Ninguna entre 19:15Z y al menos 00:24Z del 07-12 |

- Duración real: descubrimiento unos 1,7 min; verificación comercial
  entre 1 y 1,5 min.
- El repositorio es **público**: los minutos de Actions de los
  ejecutores estándar no tienen costo [I].
- GitHub documenta el `schedule` como de mejor esfuerzo: puede retrasarse
  o descartarse con carga alta [I]. Además, en repositorios públicos
  desactiva los programados tras 60 días sin actividad [I].
- Consecuencias:
  - el estado comercial puede tener horas de antigüedad;
  - la reposición de nivel B (E2) depende de que haya ciclo;
  - el plazo de Healthchecks comercial (6 h + 2 h) dará alertas falsas.

## 2. Requisitos

1. Se mantienen la seguridad P0 (los secretos solo en el entorno
   `production`, restringido a `main`), el interruptor
   `RADARRISAS_WRITE_ENABLED`, la concurrencia y la idempotencia.
2. Un programador externo **no puede** forzar escrituras. Hoy, un
   `workflow_dispatch` con `write_enabled=true` escribe aunque la variable
   esté en `false`. Cualquier token capaz de despachar debe tratarse como
   «puede escribir» mientras eso no cambie.
3. Frecuencia objetiva:
   - comercial, cada 1–3 h;
   - descubrimiento, 1–2 veces al día;
   - tolerancia de unos 15 min.
4. Bajo mantenimiento, sin reescribir los extractores y sin ampliar el
   alcance del MVP.

## 3. Alternativas

| # | Opción | Costo [I] | Seguridad | Fiabilidad | Mantenimiento |
|---|---|---|---|---|---|
| 0 | Mantener solo `schedule` de GitHub | 0 | Sin cambios | **Baja** (medida) | Nulo |
| 1 | Disparador externo → `workflow_dispatch` (Cloudflare Workers Cron Triggers, cron-job.org o GitHub App + Worker); la ejecución sigue en Actions | 0 (planes gratuitos) | Hay que custodiar un token con `actions:write` fuera de GitHub. Requisito 2: cambio de workflow previo. Mejor como GitHub App instalada solo en este repositorio, con claves rotables | Alta: el disparo es puntual y GitHub ejecuta un dispatch en segundos o minutos | Bajo: un Worker de unas 30 líneas, secretos del Worker y rotación |
| 2 | `repository_dispatch` desde el exterior | 0 | Peor: un token fino exige `contents:write` | Alta | Bajo |
| 3 | Vercel Cron Jobs → ruta del sitio que ejecuta el pipeline | Hobby: 1/día; Pro unos 20 USD/mes | **Peor**: la contraseña del usuario técnico pasaría a la plataforma pública del sitio y la ingesta a una ruta HTTP | Alta | Medio: límites de duración, el pipeline usa Node con dependencias pesadas y hay que proteger la ruta |
| 4 | Supabase `pg_cron` + `pg_net` → API de GitHub | Incluido | El token de GitHub quedaría en la base productiva (Vault); requiere migración productiva | Alta | Medio |
| 5 | Supabase Edge Functions con cron | Incluido o bajo | Secretos en Supabase. Habría que reescribir los extractores a Deno | Alta | **Alto** (reescritura) |
| 6 | VPS o ejecutor autoalojado con cron | 4–6 USD/mes | Máquina propia con secretos productivos; parches y acceso | Alta si se mantiene | **Alto** |

## 4. Recomendación

**Opción 1**: disparador externo de `workflow_dispatch`, con
`schedule` de GitHub como respaldo.

Cambios en dos pasos, cada uno con su autorización.

### Paso 1: endurecer los workflows productivos (implementado en local, 2026-12-06) [C]

Cambio local en `discover-events.yml` y `verify-commercial.yml`, sin push:

- La condición del job exige, para un `workflow_dispatch` con
  `write_enabled=true`, que `github.actor_id` sea el ID numérico del
  propietario (`49701603`) y que `github.triggering_actor` coincida con
  `github.actor`. Así se excluye la re-ejecución por otro actor. Si no se
  cumple, el job se omite: no lee secretos, no autentica y no envía ping.
- Las tres expresiones `RADARRISAS_WRITE_ENABLED` de cada workflow exigen lo
  mismo (defensa en profundidad).
- Sin cambios para el `schedule` (sigue `vars.RADARRISAS_WRITE_ENABLED`) ni
  para los ensayos manuales sin escritura, de cualquier actor.
- Se usa el ID numérico y no el nombre de usuario: un nombre se puede
  renombrar y reutilizar.
- `workflow-separation.test.mjs` evalúa las expresiones reales en diez
  casos: cron con el interruptor activo y apagado; ensayos del propietario,
  de otro actor y de una App; escritura del propietario, de otro actor y de
  una App; re-ejecución ajena; rama distinta de `main`. actionlint correcto.
- Pendiente con el programador externo (paso 2): una entrada `trigger`
  (`external_schedule`) que tome el modo de `vars.RADARRISAS_WRITE_ENABLED`,
  y adaptar `p0-f6-run-check.sh`, que hoy espera `event=schedule` en modo
  escritura.

### Paso 2: programador externo

- GitHub App propia instalada solo en `risas-rm` con permiso
  `Actions: write` (y nada más).
- Clave privada en los secretos del Worker de Cloudflare: la Cron
  Trigger obtiene un token de instalación de 1 h y despacha.
- Frecuencia:
  - comercial cada 2 h (cada 1 h entre 18:00 y 01:00, horario de
    funciones);
  - descubrimiento 2 veces al día.
- La concurrencia del workflow ya evita solapamientos.
- Healthchecks se mantiene como vigilancia independiente. Hay que
  ajustar sus plazos a la nueva frecuencia.
- Se conserva el `schedule` de GitHub como respaldo; la idempotencia hace
  inocuas las ejecuciones duplicadas.

### Alternativa más simple y menos segura

cron-job.org con un token fino `actions:write`. Solo es aceptable después
del paso 1, con caducidad de 90 días y rotación documentada.

### Riesgos

- Un token o una clave filtrada permite despachar ejecuciones (no
  escribir, tras el paso 1) y agotar cuotas. Mitigación:
  - permiso mínimo e instalación en un solo repositorio;
  - rotación;
  - revocación inmediata desinstalando la App.
- Dependencia de un tercero (Cloudflare). Si falla, queda el `schedule`
  de GitHub y Healthchecks alerta.
- Hay que confirmar [I]: límites del plan gratuito de Workers, política de
  60 días y precisión de las Cron Triggers.

## 5. Identidad técnica del programador frente a la del propietario

La identidad humana del propietario (su cuenta de GitHub) despacha
ejecuciones manuales y es la única que puede forzar escrituras. El
programador externo necesita una identidad **técnica** distinta, que solo
pueda despachar y nunca escribir por sí misma.

| Opción | Alcance | Caducidad y rotación | Riesgo si se filtra | Valoración |
|---|---|---|---|---|
| GitHub App propia, instalada solo en `risas-rm`, permiso `Actions: write` [I] | Un repositorio; solo despachar o re-ejecutar workflows | Clave privada rotable; tokens de instalación de 1 h | Despachar ejecuciones (sin escritura tras el paso 1); revocable desinstalando la App | **Recomendada** |
| Token fino (fine-grained PAT) del propietario, `Actions: write`, un repositorio [I] | Igual, pero ligado a la cuenta humana | Caducidad máxima configurable; rotación manual | Actúa como el propietario: con el paso 1 **sí podría** escribir con `write_enabled=true` | Rechazada como solución permanente |
| Token clásico (PAT) | Todos los repositorios de la cuenta (`repo`/`workflow`) | Sin granularidad | Amplio: código, workflows y secretos indirectos | **Rechazada** |
| Cuenta de máquina (usuario bot) con token fino | Un repositorio, identidad separada | Rotación manual; consume un asiento | Despachar; su ID no es el del propietario | Alternativa válida si no se quiere una App |
| `repository_dispatch` | Exige `contents:write` | — | Puede modificar el código | Rechazada |

Con la App, el `github.actor` de un despacho es su bot
(`<app>[bot]`), distinto del ID del propietario: el paso 1 garantiza que
sus ejecuciones sean ensayos sin escritura, salvo que el paso 2 añada el
modo `external_schedule` gobernado por `vars.RADARRISAS_WRITE_ENABLED`.
**No se crean la App, los tokens ni el servicio externo** hasta su
autorización.

## 6. Concurrencia, reintentos, duplicados y caídas

- **Ejecuciones simultáneas.** Cada workflow productivo tiene un grupo de
  `concurrency` fijo (`risas-rm-discovery`, `risas-rm-commercial-verification`)
  con `cancel-in-progress: false` [C]: la ejecución en curso nunca se cancela
  y un segundo disparo espera. Si se acumulan varios pendientes, GitHub
  conserva solo el más reciente [I]. Un cron de GitHub y un disparo externo
  cercanos se serializan igual.
- **Disparos duplicados.** La ingesta es idempotente (claves de
  descubrimiento e identidad de origen; candidatas `pending`) y la
  verificación comercial solo aplica observaciones más recientes que la
  última confirmada. Un duplicado cuesta minutos de Actions y peticiones a
  las fuentes, no datos. El programador debe evitar ráfagas: un disparo por
  franja y un intervalo mínimo (p. ej. 45 min entre ciclos comerciales).
- **Reintentos.** El programador reintenta solo el *despacho* (error HTTP de
  la API de GitHub), con un máximo de 2 reintentos y espera creciente.
  Nunca reintenta un workflow fallido: esa decisión es humana, porque un
  fallo de ingesta puede exigir poner `RADARRISAS_WRITE_ENABLED=false`.
- **Fuentes.** Los extractores ya limitan reintentos y tiempo; más
  frecuencia no debe superar los límites de las fuentes (comercial cada
  1–2 h como máximo).
- **Caída del programador externo.** Se mantiene el `schedule` de GitHub
  como respaldo y Healthchecks alerta si no hay ciclo en el plazo.
- **Caída de GitHub Actions.** No hay ciclo con ninguna opción basada en
  Actions; Healthchecks alerta y el estado comercial conserva el último dato
  confirmado (los errores producen `unknown`, que nunca sobrescribe).
- **Clave o token comprometidos.** Desinstalar la App o revocar el token.
  Con el paso 1 no hay escritura forzada. Si se sospecha abuso, poner
  `RADARRISAS_WRITE_ENABLED=false`.

## 7. Comparación técnica y económica (actualizada el 2026-12-07) [I]

Datos de la documentación oficial y de terceros consultados el 2026-12-07;
confirmar en la consola de cada servicio antes de contratar.

| Criterio | GitHub `schedule` (actual) | Cloudflare Workers Cron + GitHub App | cron-job.org | Google Cloud Scheduler | Vercel Cron (Hobby) |
|---|---|---|---|---|---|
| Costo para 3 ciclos | 0 | 0 (plan gratuito: 5 Cron Triggers por cuenta, 100.000 peticiones/día) | 0 (uso razonable) | 0 hasta 3 trabajos por cuenta de facturación; luego 0,10 USD por trabajo y mes. Exige cuenta con tarjeta | 0, pero solo 1 vez al día y con ±59 min de ventana; minuto exacto y más frecuencia solo en Pro (~20 USD/mes) |
| Puntualidad | Baja: retrasos de ~8 h y un día sin ejecución (medido) | Alta (minuto UTC) | Alta | Alta, con reintentos configurables | Baja en Hobby |
| Llamada a la API de GitHub | — | Sí: firma el JWT de la App y pide un token de 1 h | Solo con un token fijo en cabecera (PAT) | Sí, pero con token fijo o una función intermedia | Exige una ruta en el sitio público con credencial de GitHub |
| Credencial | Ninguna | Clave privada de la App (secreto del Worker); token de instalación efímero, solo `actions` en `risas-rm` | PAT de larga duración guardado en un tercero | PAT o clave en Secret Manager + función | Credencial de GitHub en el despliegue web productivo |
| Duplicados y concurrencia | Grupos `concurrency` | Comprobación de ejecuciones recientes antes de despachar + `concurrency` | Solo `concurrency` | Solo `concurrency` | Solo `concurrency` |
| Mantenimiento | Nulo | Bajo: ~130 líneas probadas, sin dependencias | Muy bajo | Medio: proyecto GCP, IAM, facturación | Medio: acopla el sitio a la automatización |
| Revocación | — | Desinstalar la App (inmediato) | Revocar el PAT | Revocar el PAT o la cuenta de servicio | Retirar la ruta y la credencial |

Otras opciones descartadas: Healthchecks.io no dispara (solo vigila); los
servicios de *webhooks* programados de pago (EasyCron, FastCron) no aportan
frente a Cloudflare; un VPS o un Raspberry Pi añade mantenimiento y un punto
único de fallo.

**Recomendación:** Cloudflare Workers Cron Triggers + GitHub App de permisos
mínimos, conservando el `schedule` de GitHub como respaldo. Es gratuita,
puntual, sin credenciales de larga duración fuera de GitHub salvo la clave de
la App (revocable al instante) y no toca el sitio público. cron-job.org es el
plan B aceptable solo con un PAT de grano fino, 90 días y rotación anotada.

## 7 bis. Arquitectura propuesta (prototipo local, sin desplegar) [C]

Prototipo en `scheduler/cloudflare-worker/` (`dispatcher.mjs`,
`wrangler.example.toml`), probado con credenciales ficticias y un `fetch`
simulado en `scripts/tests/external-scheduler.test.mjs` (9 pruebas). La
coordinación con el respaldo está en `scheduler/coordination.mjs`. La guía
de creación y configuración paso a paso es `docs/guia-programador-externo.md`.
No existe ningún servicio, App ni credencial real.

```
Cloudflare Cron (UTC) ──► Worker ──JWT RS256──► GitHub: token de instalación (1 h, actions)
                            │                        │
                            ├─ ¿ejecución reciente? ◄─┘ (lista de ejecuciones del workflow)
                            ├─ workflow_dispatch(main, trigger=external_schedule)
                            └─ ping Healthchecks del programador (start / ok / fail)
GitHub Actions (motor) ─ concurrency ─ vars.RADARRISAS_WRITE_ENABLED ─ entorno production ─ Supabase
                       └─ ping Healthchecks de cada workflow (C.3, ya en main)
```

- **Ciclos (UTC):**
  - descubrimiento diario a las 11:17 (08:17 en verano de Chile);
  - verificación comercial completa cada 3 h a las :41;
  - funciones de las próximas 36 h cada hora a las :13, salvo en las horas
    de la completa, que ya las cubre.
  - El `schedule` de GitHub sigue igual como respaldo.
- **Duplicados:** antes de despachar, el Worker consulta las ejecuciones del
  workflow en `main` y no despacha si hay una no cancelada dentro del
  intervalo mínimo (descubrimiento 6 h; completa 20 min; próximas 36 h
  25 min). Así, un respaldo de GitHub que llegue tarde y un disparo del
  Worker no se suman. Los restantes casos los serializa `concurrency`
  (`cancel-in-progress: false`) y la ingesta es idempotente.
- **Franja (`slot`):** cada disparo lleva `<ciclo>@<AAAA-MM-DDTHH:MMZ>` como
  entrada; el workflow la incluye en su `run-name`
  (`external_schedule <slot>`), de modo que la ejecución es localizable sin
  depender de la respuesta del despacho.
- **Reintentos:** solo del despacho, ante 429, 5xx o error de red, con
  2 reintentos (1 s y 2 s). **Antes de cada reintento** el Worker busca una
  ejecución con su franja: si el primer intento sí la creó (respuesta perdida),
  la adopta (`recovered: true`) y no despacha otra. Un 401/403/404/422 no se
  reintenta. Un workflow fallido nunca se relanza automáticamente.
- **Coordinación con el respaldo:** un primer job sin secretos
  (`actions: read`) del workflow aplica `decideScheduledRun`: el `schedule`
  de GitHub se omite solo si una ejecución externa de la ventana terminó con
  éxito o sigue en curso. Si falló, se canceló o no existe, el respaldo corre.
  Ante una respuesta inválida, corre (la ingesta es idempotente).
- **Escritura:** el Worker no envía `write_enabled`. El workflow debe tratar
  el despacho del programador como un `schedule`: escribe solo si
  `vars.RADARRISAS_WRITE_ENABLED` es `true` y `github.actor_id` es el ID
  numérico del bot de la App. El interruptor de emergencia sigue siendo la
  variable.
- **Supervisión:** un check de Healthchecks propio del programador (start,
  ok con el resultado, fail con el motivo, sin token) más los checks de C.3
  de cada workflow, que se notifican en el último paso según `job.status`:
  miden la **finalización efectiva** del ciclo, no el despacho. El plan
  gratuito de Healthchecks admite 20 checks.
- **Credenciales:** clave privada PKCS#8 de la App como secreto del Worker
  (`wrangler secret put`); token de instalación pedido en cada ejecución
  con `repositories: ["risas-rm"]` y `permissions: {actions: "write"}`. El
  Worker no conoce ningún secreto de Supabase ni del entorno `production`.
  No expone rutas HTTP.
- **Recuperación:**
  - caída de Cloudflare: el `schedule` de GitHub no encuentra ejecución
    externa, corre como respaldo y el check del programador avisa;
  - caída de la API de GitHub: el Worker reintenta, envía `/fail` y el
    siguiente disparo vuelve a intentarlo;
  - caída de GitHub Actions: no corre ningún ciclo; los checks de C.3 avisan
    por ausencia de ping y el estado comercial conserva el último dato
    confirmado;
  - clave comprometida: desinstalar la App y rotar la clave; sin el ID del
    bot autorizado, un despacho ajeno es solo un ensayo;
  - error de datos: `RADARRISAS_WRITE_ENABLED=false`.

**Cambio de workflows necesario (no aplicado; requiere autorización y la App
creada para conocer el ID de su bot):**

1. Entradas `trigger` (`manual` por defecto, `external_schedule`) y, en
   `verify-commercial.yml`, `upcoming_hours` (`0` o `36`).
2. Modo de escritura: añadir
   `(github.event_name == 'workflow_dispatch' && inputs.trigger == 'external_schedule' && github.actor_id == '<ID_BOT_APP>' && vars.RADARRISAS_WRITE_ENABLED)`
   a las expresiones existentes, sin tocar la rama del propietario.
3. `RADARRISAS_UPCOMING_HOURS` debe leer también `inputs.upcoming_hours`.
4. Entrada `slot`, `run-name` con `external_schedule <slot>` y job
   `coordinate` previo con `decideScheduledRun`.
5. Ampliar `workflow-separation.test.mjs` y `p0-f6-run-check.sh` (que hoy
   espera `event=schedule` en modo escritura).

## 8. Decisiones pendientes del propietario

1. Aprobar el paso 1 (ya implementado y probado en local) como cambio de
   workflows productivos: push, PR, pruebas y merge con autorización.
2. Elegir el programador: Cloudflare con GitHub App (recomendado) o
   cron-job.org con token.
3. Fijar la frecuencia objetivo y los nuevos plazos de Healthchecks.
4. Autorizar, en este orden: crear la GitHub App (solo `Actions: read and
   write`, instalada solo en `risas-rm`), la cuenta y el Worker de
   Cloudflare, el check de Healthchecks del programador y el cambio de
   workflows del §7 bis.

Fuentes (2026-12-07): límites de Workers
(https://developers.cloudflare.com/workers/platform/limits), Cron Triggers
(https://developers.cloudflare.com/workers/configuration/cron-triggers/),
precios de Cloud Scheduler (https://cloud.google.com/scheduler/pricing),
Vercel Cron (https://vercel.com/docs/cron-jobs/usage-and-pricing),
cron-job.org (https://cron-job.org/faq/), despacho con identificador de
ejecución (https://github.blog/changelog/2026-02-19-workflow-dispatch-api-now-returns-run-ids)
y Healthchecks.io (https://healthchecks.io/pricing).
