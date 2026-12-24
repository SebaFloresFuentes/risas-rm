# Informe 12 (16-12-2026) — Fases 1 y 2 (solo locales): entorno de despliegue y bundle definitivo del Worker

Sin despliegue, sin Cron Triggers, sin cambios remotos, de variables, permisos ni secretos; sin workflows despachados ni escrituras en bases de datos. Etiquetas: [C] comprobado · [I] informado por el propietario · [NV] no verificable por Claude.

## 1. Comprobaciones manuales del propietario (recibidas) [I]
- **Healthchecks:** `radarrisas-scheduler` no pausado; periodo 1 h, gracia 30 min; último ping 13-12 18:41 Santiago; DOWN desde 20:11; correo activo y alerta DOWN recibida; DOWN coherente con la desactivación.
- **Cloudflare:** Worker en Production, versión activa `f5eac5c6`, sin despliegues posteriores, sin URLs públicas, sin Cron Triggers/Queues/Email, sin bindings; `SCHEDULER_PAUSED` y `SELFTEST_TOKEN` ausentes; exactamente 4 secretos cifrados (2 nombres truncados en el panel); Workers Logs/Traces/Issues desactivados; 0 de 100 000 solicitudes y 0 de 200 000 eventos de observabilidad; límites coherentes con el plan gratuito.
- **GitHub:** App instalada, no suspendida, solo `risas-rm`, Metadata lectura, Actions lectura y escritura, sin otros permisos visibles.
- **Pendiente [NV]:** nombres completos de los 4 secretos, id numérico de la instalación y plan contratado de Cloudflare. Sin esos tres datos no se considera aprobada la identidad exacta de los secretos (solo el recuento).
- Contraste [C] con la Fase 0 (informe 11): las comprobaciones C1–C5, G1–G2, H1–H5 quedan **cubiertas por su declaración**, no por verificación propia.

## 2. Incidente: URLs privadas de ping de Healthchecks visibles
Registrado en `docs/incidente-2026-12-16-urls-ping-healthchecks.md` (**abierto**). Claude no vio ningún valor; el repositorio no contiene ninguna URL real (solo una inventada en una prueba) [C]. Impacto: pings falsos que enmascaran caídas o generan alertas; sin acceso a datos ni a otros servicios. Procedimiento de rotación de 8 pasos preparado y **no ejecutado** (crear check nuevo, cargar la URL sin exponerla, validar, retirar la antigua). Recomendación: rotar las URLs expuestas antes de la Fase 4 (antes de cualquier ping real) y, si no se sabe cuáles, las tres. Ningún valor entra en informes ni en Git.

## 3. Fase 1 — entorno [C]
- **Worktree nuevo y limpio:** `../risas-rm-worker-deploy`, HEAD desacoplado en `c91a68c31872209ea7469d526af632e8aad1edd5` (`origin/main` confirmado por `ls-remote`). El worktree antiguo `risas-rm-scheduler` no se tocó ni reutilizó.
- **`wrangler.toml` local** (ignorado por Git): `name`, `main = "entry.mjs"`, `compatibility_date = "2026-12-01"`, `workers_dev = false`, `preview_urls = false`, `keep_vars = true`, `[observability] enabled = false`, `[triggers] crons = []`. Sin `account_id`, rutas, `[vars]`, bindings, secretos ni URLs.
- **Preservación de los cuatro secretos:** documentación oficial de Cloudflare consultada hoy: «los secretos nunca se borran por un despliegue», con o sin `--keep-vars`. Las variables en texto plano sí se borrarían si no se usa `keep_vars`; hoy según su declaración no hay (`SCHEDULER_PAUSED`/`SELFTEST_TOKEN` ausentes) y de todos modos se fija `keep_vars = true`. El despliegue usará `--strict` (se detiene si hay cambios remotos no reflejados). Los secretos se identifican solo por nombre y no pasan por ningún archivo.
- **Wrangler 4.163.0** (caché de `npx`, `--no-install`).
- **Mecanismo contra activación accidental de crons** (en `~/RadarRisas-backups/scheduler/deploy/`, `0700`, fuera de Git):
  1. `preflight.mjs` (sin red): comprueba HEAD, worktree limpio, `main`, `name`, fecha, `crons = []` única aparición, `workers_dev`/`preview_urls`, `keep_vars`, ausencia de rutas/`[vars]`/bindings/`account_id`, ausencia de secretos/UUID/URLs de ping, `entry.mjs` con solo `export default`, `wrangler.toml` ignorado y Wrangler 4.163.0. **Probado con 6 mutaciones** (cron no vacío, `keep_vars=false`, `workers_dev=true`, `main` distinto, `[vars]` añadido, UUID añadido): las 6 devuelven código 1; sin mutación, 14/14 OK.
  2. `deploy-phase3.sh` (**no ejecutado**): preflight → `whoami` → dry-run con comparación de huella → confirmación escrita `DESPLEGAR-FASE-3` → `wrangler deploy --keep-vars --strict` → `deployments list`. Si el cron no es `[]`, la huella no coincide o falta la confirmación, aborta. No contiene la orden `triggers deploy` ni ningún cron.
  3. El ensayo usará un `wrangler.toml` distinto en fases 4/5 (otra autorización); no existe aún.

## 4. Fase 2 — bundle definitivo [C]
- `npx --no-install wrangler@4.163.0 deploy --dry-run --keep-vars --outdir`: **15,86 KiB / 5,35 KiB gzip**, «No bindings found», salida `entry.js` (16 243 bytes), solo `export default`, sin `node:`/`require`, sin tokens, claves, UUID ni URLs de ping. Contiene `findCoverage`/`runCoverage`/`COORDINATE_JOB` y `coordination.mjs`.
- **Huella SHA-256 del bundle:** `4ed29b9522c025e5ec38aa7552230286b5738e912af48d73855351aee6e6d6be` (comprobada por `deploy-phase3.sh` antes de desplegar). Aviso: la huella depende de la versión de Wrangler y de las rutas; se recalcula si cambia cualquiera.
- **Pruebas:** `node --test` en el worktree nuevo (con `node_modules` enlazado temporalmente y retirado después): **92/92**, 0 fallos/omitidas. **ESLint** (`scheduler`, pruebas del programador): sin avisos. Worktree limpio de nuevo al terminar; preflight 14/14.

## 5. Observabilidad del ensayo sin contratar servicios
Workers Logs/Traces siguen desactivados (activarlos sería un cambio remoto aunque gratuito: 200 000 eventos/día; solo con decisión suya, no preparado). En su lugar, tres fuentes locales/gratuitas:
1. **`observe-ensayo.mjs`** (solo lectura con `gh`): genera las 48 franjas y las cifras del ensayo por separado: controles dentro de ±5 min, despachos efectivos, cubiertas por GitHub, exitosas, fallidas, duplicados, sin control; admite un registro de `wrangler tail`. **Probado con datos reales:** ventana 13-12 21:00Z + 3 h → la ejecución `49167599629` del bot se identifica como despacho efectivo exitoso de la franja `commercial@21:41Z`.
2. **`wrangler tail --format json > tail.jsonl`** (gratuito, en directo; se corta si se cierra la sesión): CPU, resultado y excepciones por invocación; úsese en la Fase 4 y en ventanas de 12 h durante el ensayo.
3. **Panel de Cloudflare → Metrics** (solicitudes, errores, CPU p50/p99) y **log de Healthchecks** (cuerpo del ping con el desenlace: `dispatched`, `skipped_recent_run`, `ignored`, `paused`).
Limitación: los subrequests no se miden directamente; se acota por cálculo (≤ 14 típico, ≈ 19 máximo; límite 50). Medición real solo si el Worker incorporara un contador (cambio de código no solicitado).

## 6. R4 [C]
Sin cambios: `codex/fase2-p0` remoto `542e148`, `docs/informes-2026-12-16/r4/` intacto, sin ejecuciones de staging activas. Las fases 1 y 2 no tocan Cloudflare, GitHub ni Supabase.

## 7. Pendientes antes de la Fase 3
1. Nombres completos de los 4 secretos (`npx wrangler@4.163.0 secret list` solo lista nombres; lo ejecuta usted), id de instalación y plan de Cloudflare.
2. Decidir la rotación de URLs de ping (antes de la Fase 4).
3. Autorización expresa de la Fase 3 (despliegue sin cron con `deploy-phase3.sh`).
4. Hora de inicio del ensayo y verificación de que R4 esté cerrada.

Espero su autorización expresa para la Fase 3.
