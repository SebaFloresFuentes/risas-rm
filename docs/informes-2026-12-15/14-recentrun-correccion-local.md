# Corrección local de `recentRun` (Worker de Cloudflare) — sin deploy, sin push

Rama `local/fix-recentrun`, worktree `../risas-rm-recentrun`, desde `origin/main` (`30adf46`). Archivos: `scheduler/cloudflare-worker/dispatcher.mjs` (modificado) y `scripts/tests/external-scheduler-coverage.test.mjs` (nuevo). Sin commit (pendiente de su autorización). `coordination.mjs`, workflows, `wrangler.example.toml`, límites y protecciones de escritura: sin cambios.

## Qué cambia
`recentRun` contaba **cualquier** ejecución reciente del workflow como cobertura, incluso una de `schedule` omitida por `coordinate`. Ahora `findCoverage` + `runCoverage` evalúan cada ejecución del intervalo y **solo cubre la que realmente hizo (o hace) el trabajo del ciclo**:
- cancelada → no cubre; fallida (run o trabajo) → no cubre, pero **no se reintenta** (principio vigente) y se informa como `skipped_recent_failed`;
- omitida (trabajo principal `skipped`, p. ej. `covered_by_external`) → no cubre;
- otro horizonte: el ciclo de 36 h no cubre al completo; el completo cubre a ambos (`cycleOfRun` de `coordination.mjs`, con comprobación de actor/evento);
- tardía: se juzga por cuándo **empezó el trabajo** (`started_at` del trabajo principal), nunca por la franja nominal ni por `created_at`; si el trabajo quedó fuera del intervalo, `stale`;
- activa: con trabajo en curso o con `coordinate` aún sin decidir cubre (evita el despacho duplicado); activa con trabajo omitido no cubre;
- no verificable (API de trabajos caída): se conserva la cautela anterior (cubre, `unverified: true`), sin duplicar.
Coste: 1 llamada extra por ejecución listada (máx. 10; sin llamada para las canceladas) → ≈ 6–16 subrequests por invocación frente al límite de 50 del plan gratuito. Sin llamadas de escritura nuevas; el token sigue limitado a `actions: write`.

## Pruebas [C]
- 13 pruebas nuevas (omitidas, canceladas, fallidas, tardías, activas, ciclos incompatibles, despacho previo del bot, API caída, manual, presupuesto de llamadas, `SCHEDULER_PAUSED` + Healthchecks, `/fail` ante error de lista, y el escenario exacto del hueco F6).
- Contra el código actual de `main`: **9 de 13 fallan** (las pruebas detectan el defecto). Con la corrección: 13/13.
- Suite completa del worktree: **87/87**; ESLint sin avisos.
- Las 12 pruebas previas del Worker (`external-scheduler.test.mjs`) pasan sin modificarlas.

## Coexistencia, carreras y doble carga
- **GitHub Actions + Worker:** el cron de GitHub conserva su respaldo (`decideRun`, `coverMinutes` 1200/90/50); ahora una ejecución del cron omitida deja de bloquear al Worker.
- **Carreras:** si el cron y el Worker se disparan a la vez, el Worker ve la ejecución en cola (coordinación pendiente → cubre) o, si aún no existe, despacha; después `coordinate` del cron ve la externa y se omite, o, con el modo ensayo (escritura externa apagada), ambas corren (el bot solo lee). **Riesgo residual:** doble ejecución simultánea con escritura externa activa; la concurrencia del workflow la serializa y es idempotente, pero duplica carga.
- **Doble carga del descubrimiento durante el ensayo:** sin cambiar código, basta **omitir `17 11 * * *`** del `wrangler.toml` local del ensayo (ahí lo cubre el cron de GitHub, que escribe); se añade al final cuando se active la escritura externa.
- **`SCHEDULER_PAUSED`:** sin cambios; la pausa se evalúa antes de cualquier consulta y no consume subrequests; Healthchecks recibe un ping de éxito con `status:"paused"` (sin `/start`).
- **Healthchecks:** las omisiones y fallidas informadas son éxitos con detalle en el cuerpo (`ignored`, `unverified`); un error al listar o despachar sigue siendo `/fail`.

## Límites
No se probó contra GitHub real (solo simulación); el nombre del trabajo de coordinación (`Coordinar ciclo`) está fijado en el código y debe seguir coincidiendo con los workflows (se podría comprobar con una prueba de lectura de los YAML). Sin deploy no hay efecto en producción.

## Decisión pendiente
Autorizar (a) un commit local en `local/fix-recentrun` y (b) más adelante, su integración (PR) y deploy, cada uno por separado.
