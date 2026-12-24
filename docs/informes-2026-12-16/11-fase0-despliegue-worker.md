# Informe 11 (16-12-2026) — Fase 0 del despliegue del Worker (solo lectura)

Hora de las comprobaciones: 2026-12-16 17:24–17:40Z (14:24 Santiago). Etiquetas: **[C]** comprobado ahora · **[NV]** no verificable con las herramientas disponibles → **no aprobado, lo debe comprobar el propietario (§3)**. Sin cambios en `wrangler.toml`, Cloudflare, variables, permisos, secretos, workflows ni bases de datos.

## 1. Resultado de las 10 comprobaciones
| # | Comprobación | Resultado |
|---|---|---|
| 1 | `origin/main` = `c91a68c…` | **[C] aprobada.** `git ls-remote` y `git fetch` = `c91a68c31872209ea7469d526af632e8aad1edd5`. |
| 2 | `recentRun` y `entry.mjs` integrados | **[C] aprobada.** En `main`: `dispatcher.mjs` con `findCoverage`/`runCoverage`/`COORDINATE_JOB`, `entry.mjs` (solo `export default`), `wrangler.example.toml` con `main = "entry.mjs"`. Sobre un `git archive` limpio de `origin/main`: **92/92** pruebas. |
| 3 | `RADARRISAS_EXTERNAL_WRITE_ENABLED` ausente | **[C] aprobada** en variables del repositorio (solo `RADARRISAS_WRITE_ENABLED=true`, fecha 2026-11-26) **y** en el entorno `production` (solo `RADARRISAS_AUTOMATION_USER_ID`); `staging` y `staging-verifier` sin variables. Variables de organización: no aplica (cuenta de usuario). |
| 4 | Protecciones de escrituras externas | **[C] aprobada.** El diff `30adf46..c91a68c` no toca `.github/` ni `supabase/` (solo `scheduler/`, pruebas y documentos). En `main`, `verify-commercial.yml` conserva 9 referencias al actor bot/variable externa y `discover-events.yml` 8; las pruebas `external-scheduler`, `scheduler-coordination`, `workflow-monitoring` y `production-dispatch-owner` pasan. **Corrección a mi informe 08:** `workflow-separation.test.mjs` **no existe en `main`** (solo en `codex/fase2-p0`); no formaba parte de las 87/92 pruebas de `main`, contra lo que allí dije. |
| 5 | GitHub App con acceso y permisos mínimos | **[NV] no aprobada.** `gh` no puede consultar la App (exige JWT de la App: HTTP 401). Evidencia indirecta [C]: el 13-12 21:41Z el bot (ID 366163256) despachó la ejecución `49167599629`. Permisos actuales, instalación suspendida o no y repositorios: ver §3-G1…G3. |
| 6 | Worker desplegado en su versión anterior | **[C parcial].** `workers_list`: `modified_on` = 2026-12-13T21:47:16Z (sin cambios) y el código leído el 16-12 coincide con el `recentRun` antiguo. No verificable [NV]: el id de versión activa y los triggers (§3-C1…C3). |
| 7 | Sin ejecuciones concurrentes | **[C] aprobada ahora.** 0 ejecuciones `in_progress`/`queued` en los cuatro workflows; la última comercial programada (`49854969619`, 17:07:36Z) terminó `success`. Próximos cron de GitHub (:13 y :41) pueden coincidir con la Fase 4: comprobar de nuevo en ese momento. |
| 8 | Configuración local de Wrangler | **[C] no compatible todavía (esperado).** `risas-rm-scheduler/scheduler/cloudflare-worker/wrangler.toml` (ignorado por Git): `main = "dispatcher.mjs"`, `crons = []`, `compatibility_date = "2026-12-01"`, `workers_dev`/`preview_urls` desactivados, sin secretos. Pero ese worktree está en `0aa5239`, su `dispatcher.mjs` **difiere de `main`** y no tiene `entry.mjs`. Fase 1: desplegar desde un checkout limpio de `main` con `main = "entry.mjs"`. Wrangler: `4.163.0` y `4.173.1` en la caché de `npx` (no hay `wrangler` global ni local). No modificado. |
| 9 | Límites gratuitos | **[C documentación + cálculo]; [NV] CPU/uso real.** Cloudflare Free: 100 000 solicitudes/día, 50 subrequests, 10 ms CPU, 5 crons por cuenta (documentación oficial consultada el 16-12). Ensayo: 32 invocaciones/día, ≤ 19 subrequests, 2 crons, 1 Worker. GitHub Actions: repositorio público, ejecutores estándar gratuitos. CPU real no medida (Fase 6). Plan de la cuenta de Cloudflare y uso actual: §3-C4. |
| 10 | R4 lista para las 21:20 (Santiago) | **[C] aprobada.** Remoto `codex/fase2-p0` = `542e148` (sin cambios); `r4/` intacto (`PLAN-R4.md` 12:42, `baseline-pre-r4.txt`/`r4-compare.mjs` 12:40, `r4-controls.sql` 12:39; sin modificaciones posteriores); sin ejecuciones de staging activas o en cola. Sin cron en Cloudflare, el Worker no puede interferir. La divergencia local (`929c61f`) persiste, sin tocar. Nota: el despacho de las 21:20 sigue requiriendo su autorización expresa y las comprobaciones del plan (T-30). |

## 2. Resumen
Aprobadas [C]: 1, 2, 3, 4, 7, 10. Parcial: 6. **No aprobadas por falta de verificación: 5** (App), y la parte remota de 6 y 9 (triggers, versión, plan/uso). 8 es compatible solo tras la Fase 1. Sin impedimentos técnicos para empezar la Fase 1 una vez haga las comprobaciones manuales.

## 3. Comprobaciones manuales del propietario
Las rutas siguen la interfaz habitual de cada panel; si el nombre de un menú difiere, busque el equivalente. Capturas: recorte del elemento y la fecha/hora visible; ocultar cualquier valor secreto (no mostrar tokens ni URL de ping completas).

### Healthchecks (healthchecks.io)
| ID | Ruta | Valor esperado | Impide continuar | Captura |
|---|---|---|---|---|
| H1 | Proyecto → lista de checks → `radarrisas-scheduler` | Existe, ícono no en pausa | No existe o está en pausa **sin intención** | Lista de checks con estado |
| H2 | Check → **Settings** (Period / Grace) | Period 1 hora, Grace 30 min | Otros valores (falsas alertas o ceguera) | Pestaña Settings |
| H3 | Check → pestaña **Log** | Último ping = 13-12 ≈ 21:41Z; estado actual «down/late» es esperado sin cron | Pings recientes inesperados (alguien disparó el Worker) | Log con fechas |
| H4 | Check → **Integrations** (o Project → Integrations) | Alerta por correo asignada y verificada | Sin integración de alerta | Integraciones del check |
| H5 | Checks productivos de comercial/descubrimiento (nombres que usted definió) | Estado «up» con pings recientes del cron de GitHub (comercial 17:07Z) | «Down» o sin ping por más de su periodo | Lista con estado y hora del último ping |
| H6 | Project → **Settings** → plan | Plan Free, sin facturación activada | Cobro, trial o upgrade automático | Pantalla de plan |

### Cloudflare (dash.cloudflare.com)
| ID | Ruta | Valor esperado | Impide continuar | Captura |
|---|---|---|---|---|
| C1 | Workers & Pages → `radarrisas-scheduler` → **Settings → Trigger Events** (Cron Triggers) | Ninguno | Cualquier cron activo | Sección de Cron Triggers vacía |
| C2 | Worker → **Deployments** | Versión activa `f5eac5c6-51d1-4d13-90a1-b9bb0e31f240`, 100 %, sin despliegues posteriores | Otra versión activa o despliegues con fecha posterior al 13-12 21:47Z | Lista de versiones/despliegues |
| C3 | Worker → **Settings → Variables and Secrets** | Secretos solo `GITHUB_APP_ID`, `GITHUB_APP_INSTALLATION_ID`, `GITHUB_APP_PRIVATE_KEY`, `HEALTHCHECKS_DISPATCHER_URL` (valores ocultos); `SCHEDULER_PAUSED` ausente o `false`; **sin** `SELFTEST_TOKEN` ni `STAGING_TEST_ENABLED` | Variable `SELFTEST_TOKEN`/`STAGING_TEST_ENABLED` presente; secreto faltante o de más | Lista de nombres (valores ocultos) |
| C4 | Worker → **Settings → Domains & Routes**; luego Account → **Workers & Pages → Plans** | `workers.dev` y vista previa desactivados, sin rutas; plan **Free** | Ruta/dominio público activo; plan de pago o facturación | Ambas pantallas |
| C5 | Worker → **Metrics** (últimos 7 días) | 0 solicitudes tras el 13-12 21:47Z | Solicitudes inesperadas | Gráfico con rango |
| C6 | Account → **Manage Account → Billing / Notifications** | Sin cargos, sin suscripciones, límites de gasto si existen | Cualquier cargo o upgrade | Resumen de facturación |

### GitHub (github.com/SebaFloresFuentes/risas-rm y cuenta)
| ID | Ruta | Valor esperado | Impide continuar | Captura |
|---|---|---|---|---|
| G1 | Cuenta → **Settings → Applications → Installed GitHub Apps** → App del programador → **Configure** | Instalada solo en `risas-rm` (selected repositories), **no suspendida** | Suspendida, instalada en «All repositories» | Pantalla de instalación |
| G2 | Misma pantalla → **Permissions** | Actions: Read and write; Metadata: Read-only; nada más | Permisos extra (Contents, Secrets, Administration, Workflows…) | Lista de permisos |
| G3 | App → **Settings → Developer settings → GitHub Apps → (App) → General** | Una sola clave privada vigente; webhook desactivado; propietario = su cuenta | Claves antiguas sin retirar; webhook activo con URL desconocida | Sección de claves (sin descargar) y de webhook |
| G4 | Repo → **Settings → Secrets and variables → Actions → Variables** | Solo `RADARRISAS_WRITE_ENABLED = true` (y la del entorno `production` `RADARRISAS_AUTOMATION_USER_ID`) | Existe `RADARRISAS_EXTERNAL_WRITE_ENABLED` | Pestañas Variables (repositorio y entorno `production`) |
| G5 | Repo → **Actions** | Sin ejecuciones en curso/cola; últimas programadas verdes | Ejecuciones activas al empezar | Lista de ejecuciones filtrada por «In progress» |
| G6 | Repo → **Settings → Actions → General** | «Allow all actions» según su política actual; sin cambios recientes | Cambios no hechos por usted | Pantalla General |
| G7 | Repo → **Settings → Webhooks** y **Integrations** | Sin webhooks nuevos; Vercel y la App del programador | Integración de Cloudflare/Workers Builds inesperada | Listas |

## 4. Observaciones
- GitHub programó una ejecución comercial a las 17:07Z (`schedule 13 * * * *`) tras ≈ 11 h sin ninguna: la regularidad del cron sigue siendo baja.
- `wrangler dev` usó 4.173.1 y `deploy --dry-run` 4.163.0; para el despliegue real se propone 4.163.0 (la de la guía de reversión).
- Primera discrepancia documental detectada y corregida: `workflow-separation.test.mjs` no existe en `main` (informe 08).

**Fase 1 sin comenzar.** Espero su autorización y el resultado de las comprobaciones manuales de §3.
