# Guía: programador externo con Cloudflare Workers y una GitHub App

Arquitectura objetivo elegida por el propietario el 2026-12-07, sujeta a
validación técnica:
- GitHub Actions sigue siendo el motor de ejecución;
- Cloudflare solo dispara;
- el `schedule` de GitHub se conserva como respaldo.

**Nada de esta guía está ejecutado.** Cada paso marcado con 🔐 crea un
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
