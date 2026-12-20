# Guía: programador externo con Cloudflare Workers y una GitHub App

Arquitectura objetivo elegida por el propietario el 2026-12-07, sujeta a
validación técnica:
- GitHub Actions sigue siendo el motor de ejecución;
- Cloudflare solo dispara;
- el `schedule` de GitHub se conserva como respaldo.

**Estado (2026-12-07):** GitHub App y Worker creados y autenticados, sin Cron Triggers (ver `STATUS.md`). La integración de workflows (§5) está en la rama `feat/external-scheduler`, sin push. Los pasos §1–§3 ya están hechos; Cada paso marcado con 🔐 crea un
servicio o una credencial y requiere autorización explícita. El diseño está en
`docs/programacion-ciclos-alternativas.md` §7 bis. El prototipo está en
`scheduler/` y lo prueba `scripts/tests/external-scheduler.test.mjs`.

## 0. Principios

| Tema | Decisión |
|---|---|
| Identidad | El bot de una GitHub App propia (`radarrisas-scheduler[bot]`), distinto del propietario. Los workflows lo reconocen por su **ID numérico**, no por el nombre. |
| Permisos de la App | `Actions: Read and write` y `Metadata: Read` (obligatorio). Nada más: sin contenidos, secretos, variables, entornos ni *webhooks*. Instalada **solo** en `risas-rm`. |
| Escritura | El programador nunca envía `write_enabled`. Un despacho del bot escribe solo si `vars.RADARRISAS_WRITE_ENABLED` es `true`, igual que el cron. |
| Clave privada | Solo como secreto del Worker. No se guarda en el repositorio, en GitHub ni en el equipo tras cargarla (copia cifrada opcional en el gestor de contraseñas del propietario). |
| Tokens | Token de instalación de 1 h pedido en cada disparo, limitado a `risas-rm` y `actions: write`. El JWT de la App dura 9 min. |
| Duplicados | Ventana mínima por ciclo + franja (`slot`) en el título de la ejecución + `concurrency` sin cancelación + ingesta idempotente. |
| Reintentos | Solo del despacho (429, 5xx o red), máximo 2. Antes de reintentar se busca la franja. Nunca se relanza un workflow fallido. |
| Supervisión | Los checks de C.3 (ping al **terminar** cada workflow, éxito o fallo) más un check propio del programador. |
| Respaldo | El cron de GitHub corre igual. Si una ejecución externa correcta ya cubrió el ciclo, se omite sin leer secretos (`scheduler/coordination.mjs`). |

## 1. 🔐 Crear la GitHub App (propietario, en github.com)

1. *Settings → Developer settings → GitHub Apps → New GitHub App*.
2. Datos:
   - nombre `radarrisas-scheduler`;
   - página: la del repositorio;
   - **Webhook: desactivado**;
   - «Where can this GitHub App be installed?»: **Only on this account**.
3. Permisos de repositorio:
   - **Actions: Read and write**;
   - Metadata: Read-only (automático);
   - el resto, *No access*.
4. Crear. Anotar el **App ID**.
5. *Install App* → solo en **`risas-rm`** («Only select repositories»).
   Anotar el **Installation ID**, que aparece en la URL de la instalación.
6. Obtener el **ID numérico del bot**, que es público y no es secreto:
   `gh api /users/radarrisas-scheduler%5Bbot%5D -q .id`.
7. *Generate a private key*. Se descarga un `.pem` en PKCS#1.
   - Convertirlo localmente a PKCS#8, que exige el Worker:
     `openssl pkcs8 -topk8 -nocrypt -in app.pem -out app-pkcs8.pem`.
   - Los archivos quedan con permisos 600 y se borran en el paso 3.

## 2. 🔐 Crear la cuenta y el Worker de Cloudflare

1. Cuenta de Cloudflare con **2FA** y plan **Workers Free**. Sin dominio
   propio: el Worker no expone rutas (`workers_dev = false`).
2. Instalar Wrangler sin añadirlo al proyecto: `npx wrangler@latest login`
   (OAuth del propietario).
   - Como alternativa, un token de API limitado a «Workers Scripts: Edit»
     de esa cuenta.
3. En `scheduler/cloudflare-worker/`:
   - copiar `wrangler.example.toml` a `wrangler.toml`, que no se versiona
     (añadirlo a `.gitignore` en el mismo cambio);
   - no poner `account_id` en archivos versionados.

## 3. 🔐 Cargar los secretos del Worker

Desde la terminal del propietario, leyendo de archivo o del gestor de
contraseñas. Nunca se pegan en el chat ni se escriben en el repositorio.

```bash
npx wrangler secret put GITHUB_APP_ID
npx wrangler secret put GITHUB_APP_INSTALLATION_ID
npx wrangler secret put GITHUB_APP_PRIVATE_KEY < app-pkcs8.pem
npx wrangler secret put HEALTHCHECKS_DISPATCHER_URL
```

Después, borrar `app.pem` y `app-pkcs8.pem`. Si hace falta una copia, guardarla
solo cifrada en el gestor de contraseñas.

## 4. 🔐 Healthchecks

- **Check nuevo «radarrisas-scheduler»:** periodo 1 h, gracia 30 min. Recibe
  `/start`, éxito con el resultado del despacho y `/fail` con el motivo, sin
  token.
- **Checks existentes de C.3** (descubrimiento y comercial): siguen midiendo
  la **finalización efectiva** del workflow. El workflow los notifica en su
  último paso según `job.status`.
- **Ajustar plazos a la nueva frecuencia:**
  - descubrimiento: periodo 24 h, gracia 3 h;
  - comercial: periodo 1 h, gracia 1 h.
- El plan gratuito admite 20 checks. Se usarían 3.

## 5. 🔐 Cambio de workflows (PR propio, tras conocer el ID del bot)

Cambios propuestos. No están aplicados y no tocan los cron:

```yaml
on:
  workflow_dispatch:
    inputs:
      write_enabled: { type: boolean, default: false }
      trigger: { type: choice, options: [manual, external_schedule], default: manual }
      slot: { type: string, required: false, default: "" }
      # solo verify-commercial.yml:
      upcoming_hours: { type: choice, options: ["0", "36"], default: "0" }

run-name: ${{ inputs.trigger == 'external_schedule' && format('external_schedule {0}', inputs.slot) || github.workflow }}

jobs:
  coordinate:            # sin secretos ni entorno; solo lee ejecuciones
    permissions: { actions: read }
    outputs: { proceed: ${{ steps.decide.outputs.proceed }} }
    steps: [ ... node scheduler/coordination.mjs con GITHUB_TOKEN ... ]
  discover:
    needs: coordinate
    if: needs.coordinate.outputs.proceed == 'true' && <condición actual del job + bot autorizado>
```

**Expresión de escritura:** se añade una rama, sin tocar la del propietario.

```
(github.event_name == 'workflow_dispatch' && inputs.trigger == 'external_schedule'
 && github.actor_id == '<ID_BOT>' && github.triggering_actor == github.actor
 && vars.RADARRISAS_WRITE_ENABLED)
```

**Horizonte comercial:**

```
RADARRISAS_UPCOMING_HOURS: (github.event.schedule == '13 * * * *' || inputs.upcoming_hours == '36') && '36' || '0'
```

**Condición del job:** un despacho con `trigger=external_schedule` de un
actor distinto del bot se omite, para que nadie más se haga pasar por el
programador.

**Pruebas que acompañan el PR:**
- casos nuevos en `workflow-separation.test.mjs`: bot con interruptor
  activo y apagado, otro actor con `external_schedule`, bot con
  `write_enabled`, re-ejecución ajena;
- actionlint;
- adaptar `p0-f6-run-check.sh` para aceptar `workflow_dispatch` del bot en
  modo escritura.

## 6. Validación técnica antes de activar (orden)

1. **Local:** `npm test` (prototipo y coordinación) y actionlint.
2. **Despliegue sin efecto:** `npx wrangler deploy` con los cron **comentados**
   y una prueba con `npx wrangler dev --test-scheduled` en local contra un
   workflow de ensayo.
3. **Ensayo dirigido a staging:** apuntar temporalmente `CYCLES` a
   `staging-discover-events.yml`, que solo admite despacho manual y se
   ejecuta en simulación. Comprobar:
   - el despacho;
   - la franja en el título;
   - la omisión de un segundo disparo;
   - el reintento sin duplicado (forzado en local);
   - los pings.
4. **Producción en simulación:** activar los cron con el despacho del bot y
   `RADARRISAS_WRITE_ENABLED=false` durante un día.
   - Comprobar la puntualidad, que el cron de respaldo se omite cuando
     corresponde y que no hay ejecuciones duplicadas.
5. **Producción con escritura:** volver a `RADARRISAS_WRITE_ENABLED=true`
   con el respaldo, la huella y el control posterior habituales (F4).

## 7. Operación y recuperación

| Situación | Efecto | Respuesta |
|---|---|---|
| Cloudflare caído o Worker borrado | No hay disparos externos; el cron de GitHub no encuentra ejecución externa y corre | Ninguna inmediata; revisar el check del programador |
| GitHub API caída (despacho) | El Worker reintenta 2 veces y envía `/fail` | Healthchecks avisa; el siguiente disparo lo intenta de nuevo |
| GitHub Actions caído | No corre ningún ciclo | Healthchecks avisa por ausencia de pings; el estado comercial conserva el último dato confirmado |
| Ejecución externa fallida | El cron de respaldo no la cuenta como cubierta y corre | Revisar el fallo; si es de datos, `RADARRISAS_WRITE_ENABLED=false` |
| Clave de la App filtrada | Un tercero puede despachar, pero sin forzar escrituras: el modo depende de la variable | **Suspender o desinstalar la App** (inmediato), revocar la clave, generar otra y repetir el paso 3 |
| Rotación periódica (cada 90 días) | — | Generar una segunda clave, cargarla con `wrangler secret put`, comprobar un despacho y borrar la clave antigua en GitHub |
| Emergencia de datos | — | `RADARRISAS_WRITE_ENABLED=false` (afecta igual al cron y al programador) |
| Retirada del programador | — | Borrar los cron del Worker o el Worker; desinstalar la App; quitar la rama del bot de los workflows. El cron de GitHub sigue |

## 8. Costo

- Cloudflare Workers Free: 3 de 5 Cron Triggers y unos 30 disparos al día,
  frente a 100.000 peticiones diarias.
- GitHub App: sin costo.
- Healthchecks Hobbyist: 3 de 20 checks.
- Minutos de Actions: similares a los actuales, porque se omiten los
  respaldos ya cubiertos.
- **Total: 0 USD/mes.**

## 9. Siguiente bloque: lista de autorizaciones y entregas

Preparado el 2026-12-07. Nada creado. Cada fila se autoriza por separado.
- **Propietario:** pasos que hace él.
- **Claude:** lo que Claude hace después, en local y sin push salvo
  autorización.

| # | Propietario | Devuelve a Claude (ninguno es secreto) | Claude después |
|---|---|---|---|
| 1 | Crea la GitHub App (§1, pasos 1–6) e instálala solo en `risas-rm` | App ID, Installation ID e ID numérico del bot; captura de la página de permisos | Comprueba con `gh api` (lectura) que la instalación solo tiene `actions: write` y `metadata: read` y solo `risas-rm` |
| 2 | Genera la clave privada y la convierte a PKCS#8 (§1, paso 7). **No la comparte** | — | — |
| 3 | Crea la cuenta de Cloudflare con 2FA y ejecuta `npx wrangler@latest login` | Confirmación | Prepara `wrangler.toml` local (ignorado por Git, ya en `.gitignore`) con los cron **comentados** |
| 4 | Carga los cuatro secretos (§3) y borra los `.pem` | Salida de `npx wrangler secret list` (solo nombres) | Comprueba que los nombres son exactamente los cuatro |
| 5 | Crea el check «radarrisas-scheduler» en Healthchecks (§4) | Confirmación (la URL de ping va solo como secreto) | — |
| 6 | Autoriza el PR de workflows (§5) | — | Rama propia sobre `main` con `trigger`, `slot`, `upcoming_hours`, `run-name`, job `coordinate` y la rama del bot por ID; pruebas, actionlint y PR **sin merge** |
| 7 | Autoriza la validación §6, etapas 2–4 | — | Guion de despliegue sin cron, ensayo contra `staging-discover-events.yml` y lista de comprobación del día en simulación |
| 8 | Autoriza la etapa 5 (escritura) | — | Respaldo, huella y control F4 habituales |

**Requisitos previos:**
- el PR #6 (despachos con escritura solo del propietario) fusionado antes de
  la fila 6, porque el cambio de workflows parte de esas expresiones;
- F6 cerrada o, al menos, una ejecución programada válida sobre el `main`
  vigente.

## 10. Integración en los workflows (rama `feat/external-scheduler`)

Primera integración: **solo ensayo**. El bot nunca escribe y el cron de GitHub
nunca se omite (`RADARRISAS_EXTERNAL_PRIMARY: "false"` fijo en el workflow).

| Pieza | Implementación |
|---|---|
| Identidad | `github.actor_id == '366163256'` y `github.triggering_actor == github.actor`, y en el job `coordinate` además `actor.id`/`triggering_actor.id` de cada ejecución leída de la API. Nunca entradas del despacho. |
| Entradas | `trigger` (`manual`, `external_schedule`), `slot` (`<ciclo>@AAAA-MM-DDTHH:MMZ`, fecha real), `upcoming_hours` (`0`, `36`; solo comercial y coherente con el ciclo). Validadas en `scheduler/coordination.mjs`. |
| Ciclo | `run-name`: `schedule <cron>` o `external_schedule <franja>`. Es el registro persistente de coordinación (historial de GitHub). |
| `coordinate` | Job sin entorno ni secretos, `actions: read`. Decide `proceed` y el horizonte. Falla abierto para el cron, cerrado para el bot. |
| Concurrencia | Solo cron y escritura del propietario comparten grupo; los ensayos usan un grupo propio por ejecución. |
| Duplicados | Misma franja: continúa solo la ejecución de menor ID no cancelada; franja con más de 20 min o futura: rechazada. |
| Ciclo perdido | Si no hubo un comercial completo correcto en 210 min, la siguiente ejecución horaria se hace completa. |
| Salud | El Worker hace ping solo a su check. Descubrimiento y comercial siguen haciendo ping al **terminar** el workflow y solo en cron o escritura: un despacho aceptado o un ensayo nunca marca éxito de esos ciclos. |

## 11. Riesgo de `actions: write` y permisos no restringibles

GitHub no permite separar en el permiso `actions` «despachar» de «relanzar,
cancelar, borrar ejecuciones o registros, habilitar o deshabilitar workflows»,
ni limitarlo a ciertos workflows, ramas o entradas. Tampoco hay permisos por
workflow para Apps. Mitigaciones en los workflows:
- relanzar un ciclo (programado o despachado) solo vale si lo hace el actor
  original; el bot no puede relanzar un cron con escritura;
- el bot solo puede `trigger=external_schedule`, primer intento, sin escritura;
- `write_enabled` de cualquiera distinto del propietario omite el job;
- otras ramas: el job exige `refs/heads/main` y el entorno `production` está
  restringido a `main`;
- ejecuciones antiguas o repetidas: franja de 20 min y deduplicación.

Riesgo que **queda** y no se puede mitigar en los workflows: con la clave, un
tercero podría cancelar ejecuciones, borrar registros o deshabilitar
workflows (denegación de servicio, sin acceso a datos ni escritura). Lo
detectan los checks de Healthchecks por ausencia de pings.

## 12. Suspensión de emergencia de la instalación (no ejecutada)

1. github.com → *Settings → Applications → Installed GitHub Apps →
   RadarRisas Scheduler → Configure* (instalación `190166700`).
2. *Danger zone → Suspend your installation*. Efecto inmediato: los tokens de
   instalación dejan de funcionar; la App y su clave se conservan.
3. Opcional: Cloudflare → Workers → `radarrisas-scheduler` → quitar los Cron
   Triggers (o `npx wrangler@4.163.0 triggers deploy` con `crons = []`).
4. El cron de GitHub sigue funcionando como respaldo; no hace falta tocar
   `RADARRISAS_WRITE_ENABLED` salvo emergencia de datos.
5. Si la clave se filtró: *Developer settings → GitHub Apps →
   radarrisas-scheduler → Private keys*: generar otra, cargarla
   (`wrangler secret put GITHUB_APP_PRIVATE_KEY` desde el Llavero) y borrar la
   antigua. Reanudar con *Unsuspend*.

## 13. Escritura productiva del programador externo (preparada el 2026-12-08, sin commit ni activación)

**Objetivo:** resolver F6. Con esto, las escrituras productivas dejan de
depender solo del cron de GitHub.

### Diseño

- **Interruptor:** variable del repositorio
  `RADARRISAS_EXTERNAL_WRITE_ENABLED`, ausente por defecto.
  - La GitHub App no puede cambiarla: solo tiene `actions: write`, sin
    permiso `variables`.
  - **Ausente o distinta de `true`:** el comportamiento es el actual. El
    bot solo ensaya y el cron de GitHub escribe y nunca se omite.
  - **`true`:** el despacho del bot escribe y el cron de GitHub pasa a ser
    respaldo.
  - La escritura exige además `RADARRISAS_WRITE_ENABLED=true`, que sigue
    siendo el interruptor general.

| Requisito | Cómo se cumple |
|---|---|
| Identidad exclusiva de la App | La escritura externa exige `github.actor_id == 366163256` y `triggering_actor == actor`. El bot no puede pedir `write_enabled`: el modo lo deciden las variables |
| Actor y origen | `trigger=external_schedule` solo vale para el bot. Un humano no puede usarlo ni enviar `slot`. Solo `main` |
| Reejecuciones | Las externas solo en el primer intento. Nadie, tampoco el propietario, puede relanzar una externa con escritura: se hace un despacho manual nuevo |
| Coordinación persistente | Historial de ejecuciones de GitHub con títulos verificables (`schedule <cron>` y `external_schedule <ciclo>@<franja>`). Un título solo cuenta si GitHub confirma el evento y el actor |
| Duplicados | El Worker omite un ciclo si ya hubo una ejecución en su intervalo mínimo. Las franjas repetidas se descartan con un desempate determinista. Con el programador como principal, el cron se omite si una externa correcta o en curso cubre el ciclo: descubrimiento 20 h, comercial completa 90 min, próximas 36 h 50 min. Con la escritura externa activa, las externas comparten el grupo de concurrencia con el cron y nunca corren a la vez |
| Recuperación de omitidos | Si el Worker falla o la externa termina mal, el cron de GitHub ejecuta el ciclo: falla abierto. Si no hubo una comercial completa en 210 min, el ciclo horario pasa a completo |
| Monitorización independiente | Healthchecks `radarrisas-scheduler` (Worker: `/start`, éxito, `/fail`, pausa) y los checks productivos de cada workflow (`HEALTHCHECKS_*_PING_URL`), que avisan si falta un ciclo, lo ejecute quien lo ejecute |
| Interruptor de emergencia | Ver la escala siguiente |
| Planes gratuitos | Cloudflare Workers Free: 3 de 5 Cron Triggers, unas 33 invocaciones al día. GitHub Actions: repositorio público, minutos sin costo. Healthchecks: checks existentes. Sin servicios nuevos |

**Escala de parada, de menor a mayor alcance:**

1. `RADARRISAS_EXTERNAL_WRITE_ENABLED=false`, variable del repositorio. Es
   inmediata: el bot vuelve a ensayar y el cron vuelve a ser principal.
2. `SCHEDULER_PAUSED=true`, variable del Worker en Cloudflare. El Worker
   deja de despachar y lo comunica a Healthchecks.
3. `RADARRISAS_WRITE_ENABLED=false`. Detiene toda escritura de los
   workflows, sea cual sea su origen.
4. Suspender la instalación de la App (§ 12).

### Activación propuesta (cada paso con autorización expresa)

1. Revisar este cambio y hacer el commit en `feat/external-scheduler`.
   Después, push y merge del PR #7.
2. Activar los Cron Triggers del Worker, sin la variable del repositorio.
   Durante 24–48 h el bot solo ensaya, mientras el cron sigue escribiendo.
   - Comprobar puntualidad, franjas, ausencia de duplicados y
     Healthchecks.
   - Mientras tanto se duplican las consultas a las fuentes: unas 33
     ejecuciones de ensayo al día, sin escrituras.
3. Crear `RADARRISAS_EXTERNAL_WRITE_ENABLED=true`. Verificar los primeros
   ciclos con escritura:
   - el cron cubierto se omite con `covered_by_external`;
   - los checks productivos reciben su ping;
   - los datos no cambian fuera de lo esperado.
4. Si algo falla, aplicar la escala de parada. El cron vuelve a ser el
   principal sin desplegar nada.

**Validación local [C, 2026-12-08]:** `npm test` 72/72, que incluye la
tabla de 32 casos de identidad, reejecuciones e interruptores, la
cobertura por ciclo y la pausa del Worker. actionlint sin avisos y lint
correctos.
