# Informe 09 (16-12-2026) — PR de `recentRun`: bundle, prueba de compatibilidad y ensayo de 48 h

PR: https://github.com/SebaFloresFuentes/risas-rm/pull/9 (abierto, **no fusionado**, sin despliegue). Etiquetas: [C] comprobado en esta sesión · [I] informado.

## Hashes y rama [C]
- Rama publicada: `fix/recentrun-coverage` (independiente; local `local/fix-recentrun` sin publicar).
- `e027e54fe5e70cbef41eb1561299fa9145b7ed18` (original, intacto, ancestro) → `b30390c7f88c00da689fe7ea5cf131da2b6e76bc` (nuevo). Base `origin/main` = `30adf46a5c0fc01a6f660ca9d4a5573c370ece08`. Fusión limpia (`MERGEABLE`).
- Diff total contra `main`: 7 archivos, +300/−11, solo `scheduler/`, pruebas y 3 documentos. Sin D5, E1, R3b, F1 ni cambios del checkout principal. Este informe y `STATUS.md` no están en el PR.

## 1. Bundle con Wrangler [C]
- Versión: `wrangler 4.163.0` (la fijada en la guía del programador, `guia-programador-externo.md`; el repositorio no la instala, solo `npx`). `wrangler deploy --dry-run --outdir`, sin autenticación ni envío.
- Imports: resuelven; `coordination.mjs` incluido (1 aparición en el bundle); sin `node:`/`require`; sin bindings; 15,86 KiB / 5,35 KiB gzip (muy por debajo de los límites del plan gratuito); sin tokens, claves ni URLs de ping (solo el texto de un mensaje de error que menciona «BEGIN PRIVATE KEY»). `compatibility_date = 2026-12-01` aceptada por 4.173.1.
- Runtime local (`wrangler dev --local --test-scheduled`): **hallazgo.** Con 4.163.0 el workerd local solo admite fechas hasta 2026-11-23; con 4.173.1 el Worker no arranca: «Incorrect type for map entry 'REF'… not of type function or ExportedHandler», porque `dispatcher.mjs` exporta constantes y funciones con nombre (para las pruebas). **También ocurre con el `main` actual** (comprobado con una copia de `origin/main`), no es regresión de este cambio. El despliegue del 13-12 funcionó con ese patrón, pero un despliegue nuevo podría fallar. Corrección: `entry.mjs` reexporta solo el manejador y `wrangler.example.toml` usa `main = "entry.mjs"`. Con ella el manejador programado responde `ok` (con `SCHEDULER_PAUSED=true`, ciclos `41 */3` y `13 *`) y las rutas HTTP dan 404. **Si se despliega, el `wrangler.toml` local debe cambiar a `main = "entry.mjs"`.**
- Limitación: el runtime local no prueba la autenticación real con GitHub ni los límites del plan en producción; el dry-run no valida el despliegue en sí [I].
- Limpieza: eliminé el `wrangler.toml` temporal y `.wrangler/` del worktree; sin despliegues.

## 2. Prueba de compatibilidad con los workflows [C]
`scripts/tests/external-scheduler-workflows.test.mjs` (5 pruebas): `COORDINATE_JOB` (ahora exportado) == `jobs.coordinate.name` de `verify-commercial.yml` y de `discover-events.yml`; mutaciones en memoria (otro nombre, espacio doble, trabajo renombrado) deben **fallar** la comparación; el trabajo principal depende de `coordinate`; `entry.mjs` solo exporta el manejador y el ejemplo de wrangler lo usa. Sin dependencias nuevas (regex, no `js-yaml`).
- `node --test scripts/tests/*.test.mjs`: **92/92** (87 previas + 5 nuevas), 0 fallos/omitidas. ESLint sin avisos.

## 3. Configuración del ensayo (aceptada) [documento `docs/ensayo-programador-externo-48h.md`, en el PR]
- Sin descubrimiento (`crons = ["41 */3 * * *", "13 * * * *"]`); escrituras externas deshabilitadas (variable ausente, sin cambios); 48 franjas = 16 completas + 32 de 36 h; éxito ≥ 44 controles a ±5 min.
- 36 despachos efectivos: objetivo de cobertura, no requisito. Una franja cubierta por GitHub sin despacho redundante es correcta. Con pocos despachos se documenta y se decide ampliar (propuesta: +24 h) antes de cualquier paso a escritura.
- Registro separado: controles ejecutados, despachos efectivos, franjas cubiertas por GitHub, ejecuciones exitosas, fallidas, despachos duplicados, CPU, subrequests y errores de API (fuente de cada una en el documento).
- Sigue pendiente (propietario): Healthchecks y estado de cron/`SCHEDULER_PAUSED` en Cloudflare (informe 08 §11). Desalineación del descubrimiento `17 12` (GitHub) vs `17 11` (Worker) anotada, no resuelta.

## 4. Seguridad de publicar la rama y abrir el PR [C]
- Los dos workflows de `main` solo tienen `workflow_dispatch` y `schedule` (sin `push` ni `pull_request`): tras el push **no se creó ninguna ejecución de Actions** (última: cron del 16-12 06:07Z). Sin protección de rama y sin auto-fusión (el repositorio no la permite).
- El Worker solo se despliega con `wrangler` manual; no hay integración de Cloudflare con el repositorio. Variables, permisos y secretos sin tocar.
- Efecto observado: Vercel creó un deployment de **vista previa** (como en el PR #8); no es producción y el diff no toca código de la aplicación.
- R4: sin cambios en su preparación (nada de `codex/fase2-p0`, ni de staging).

## 5. Impedimentos / pendientes
- Estado de CI del PR: Vercel Preview Comments correcto; Vercel (vista previa) pendiente al cerrar este informe.
- Healthchecks, cron triggers y `SCHEDULER_PAUSED`: sin verificar (requieren al propietario).
- Prueba contra la API real de GitHub: solo en el ensayo.
- Divergencia de `codex/fase2-p0`: sin resolver, como se pidió.

Espero su autorización para fusionar; el despliegue (con `crons = []`, `main = "entry.mjs"`) y el ensayo requieren autorizaciones aparte.
