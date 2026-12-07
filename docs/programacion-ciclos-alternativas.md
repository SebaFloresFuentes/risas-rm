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

## 7. Comparación resumida de programadores [I]

| Criterio | Solo GitHub `schedule` | Cloudflare Workers Cron + App | cron-job.org + token | Vercel Cron |
|---|---|---|---|---|
| Fiabilidad del disparo | Baja (medida) | Alta | Alta | Alta (1/día en Hobby) |
| Costo | 0 | 0 (plan gratuito) | 0 | 0 / ~20 USD |
| Seguridad | Sin credencial externa | Clave de App en secretos del Worker | Token en un tercero | Credenciales productivas en la web |
| Mantenimiento | Nulo | Bajo (~30 líneas) | Muy bajo | Medio |
| Recuperación | — | Desinstalar la App; respaldo `schedule` | Revocar el token | Retirar la ruta |

## 8. Decisiones pendientes del propietario

1. Aprobar el paso 1 (ya implementado y probado en local) como cambio de
   workflows productivos: push, PR, pruebas y merge con autorización.
2. Elegir el programador: Cloudflare con GitHub App (recomendado) o
   cron-job.org con token.
3. Fijar la frecuencia objetivo y los nuevos plazos de Healthchecks.
