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

### Paso 1: endurecer los workflows productivos (una PR)

- Añadir la entrada `trigger` (`manual` | `external_schedule`). Con
  `external_schedule`:
  - el modo de escritura sale de `vars.RADARRISAS_WRITE_ENABLED`, igual
    que con `schedule`;
  - `write_enabled` se ignora.
- Permitir `write_enabled=true` solo si `github.actor` es el propietario.
  El actor de una GitHub App es su bot, así que la App nunca puede forzar
  escrituras.
- Adaptar `p0-f6-run-check.sh` (hoy espera `event=schedule` en modo
  escritura), la prueba `workflow-separation.test.mjs` y actionlint.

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

## 5. Decisiones pendientes del propietario

1. Aprobar el paso 1 como cambio de workflows productivos: PR, pruebas y
   merge con autorización.
2. Elegir el programador: Cloudflare con GitHub App (recomendado) o
   cron-job.org con token.
3. Fijar la frecuencia objetivo y los nuevos plazos de Healthchecks.
