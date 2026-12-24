# B — recuperación de R4 por «solo verificación»: implementación local (sin commit, sin push, sin despacho)

Fecha: 16-12-2026. Etiquetas: **[C]** comprobado aquí; **[I]** no comprobado hasta una ejecución real.
Decisión editorial previa: `decisiones-r4-49937563816.json` es final (aceptar con explicación 15→17 grupos; ver informe 08). R4 sigue **NO validada**.

## Dónde está
Worktree aislado `~/Desktop/risas-rm-bverify`, rama local `local/b-verify-only`, base `542e148` (= remoto). Confirmado localmente en `82d0783d83f6bca0f7f480a859668650bfdf42d8` (sin push); sin upstream. Su checkout principal, sus ramas y sus archivos modificados no se tocaron.

## Qué hace
- Nuevas entradas del workflow `staging-discover-events.yml`: `verify_only_run_id` y `verify_only_confirmation` (vacías por defecto). Con `verify_only_run_id` no vacío, `coordinate` y por tanto `discover` y `shadow-verify` se omiten: **no hay descubrimiento ni ingesta**.
- `verify-guard` (solo lectura, sin entorno ni secretos): valida despacho y corrida original contra una **constante revisable en Git** (`RECOVERY_AUTHORIZATION`): corrida 49937563816, nº 22, intento 1, commit `542e148…`, rama, workflow, actor 49701603, concluyó `failure` solo por «Señalar cobertura incompleta», `shadow-verify` y `verify-associated` omitidos, artefacto `risas-rm-discovery-22` único, vigente, con digest `sha256:2de5cb45…` y perteneciente a esa corrida; ventana de 7 días (hasta 2026-12-24T00:03:24Z).
- `verify-only` (entorno `staging-verifier`, requiere su aprobación): descarga ese artefacto, valida los **hashes exactos** de los 4 archivos y la misma ejecución (`7a439825-…`), fija el alcance (fuentes con `success` y sin marca incompleta; hoy: PuntoTicket, Comedy Pass, Club San Miguel, Ticketealo, Palermo; **Ticketplus excluida**) y corre el lote existente con `selectBatch(allowedSources)`.
- Límites intactos: 25 pares, 10 por fuente, 15 min, 3 s por fuente; topes 50/20/30 min. Motor MANUAL, sin RPC de publicación, sin identidad de automatización, sin cambios de código en extractores.

## Autorización no reutilizable para otras corridas [C por pruebas]
El id, el número, el commit, el digest y los hashes están en el código; no hay entrada que apunte a otra corrida. Otra corrida, confirmación incorrecta, otro actor, relanzado por otro, reintento, rama distinta, corrida original como corrida de recuperación, artefacto de otra corrida/duplicado/caducado/con digest distinto/ausente/a punto de caducar, archivos alterados o de otra ejecución, alcance alterado o de otra corrida: todos fallan cerrados (pruebas negativas). **Matiz honesto:** la misma corrida autorizada **sí** puede despacharse otra vez dentro de la ventana (las reclamaciones por observación y la vigencia de 24 h evitan duplicados, pero no hay «uso único»); si desea uso único hay que decidirlo aparte.

## Validación [C]
`npm test` 436/436 (incluye `workflow-separation`; +26 pruebas nuevas), `npm run lint` limpio, `npx tsc --noEmit` limpio, `npm run build` (Webpack) correcto con variables ficticias (el worktree no tiene `.env`; no se leyó ninguno), `actionlint` sin hallazgos nuevos (queda el aviso SC2337 que ya existía). Metadatos reales de la corrida (consultados ahora con `gh`) pasan la guardia; los 4 archivos reales pasan, y uno alterado se rechaza. Simulación sobre datos reales: ≤25 pares, ≤10 por fuente, sin Ticketplus.
Defecto hallado y corregido durante la prueba: el checkout parcial de `verify-guard` (solo `scripts`) no incluía `lib/`, que importa el selector; ahora incluye `scripts` y `lib` y una prueba lo comprueba.

## No comprobado hasta una ejecución real [I]
Semántica de GitHub (cadena de `needs` omitidos; `download-artifact` entre corridas con `actions: read` y `github-token`); fase `remote` contra la API en vivo desde un runner; consumo real del lote. Los verificadores consultan las fuentes públicas.

## Integración de ramas (propuesta, no ejecutada)
Divergencia: local `929c61f` (1 commit, solo `STATUS.md`) vs remoto `542e148` (R3b, 11 archivos). **No hay archivos en común**; `git merge-tree` da fusión limpia, y los cambios de B no solapan con el commit local ni con sus archivos modificados. Estrategia no destructiva: (1) confirmar B localmente en `local/b-verify-only`; (2) en el principal, `git merge origin/codex/fase2-p0` (fusión, sin reescribir historia; sus modificados sin confirmar se conservan); (3) fusionar `local/b-verify-only` encima; (4) repetir la validación; (5) presentar el resultado antes de cualquier push. Respaldo previo: etiqueta local `backup/pre-integracion-b` sobre `929c61f`.

## Despacho posterior (NO autorizado todavía)
Solo tras push autorizado, su autorización expresa y la aprobación de `staging-verifier`: `verify_only_run_id=49937563816`, `verify_only_confirmation=VERIFICAR-SIN-INGESTA-49937563816`, `shadow_mode=true`, `write_enabled=true`, `c2_synthetic_run=false`, `trigger=manual`. Las 24 verificaciones vigentes caducan esta noche (23:10–23:11, hora de Santiago) y se dejan expirar; esta corrida no las renueva: crearía verificaciones nuevas, solo con su autorización.
