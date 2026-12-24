# E — Retirada del mecanismo temporal B y orden de C, D y Worker (propuesta; nada ejecutado)

Fecha: 17-12-2026. Etiquetas: **[C]** comprobado; **[P]** propuesta.

## 1. Retirada de B como cambio independiente [P]
- **Cuándo:** solo cuando el propietario confirme que no hará otra recuperación sobre la corrida 49937563816. Hasta entonces el mecanismo queda inerte: exige despacho del propietario, confirmación literal, aprobación de `staging-verifier` y caduca el 24-12-2026 00:03Z.
- **Qué se retira:** `git revert` del commit `82d0783` en una rama nueva (inputs `verify_only_*`, jobs `verify-guard`/`verify-only`, condición añadida a `coordinate`, `allowedSources` de `selectBatch`, `scripts/verify-source-run-guard.mjs`, `scripts/lib/verify-source-run-guard.mjs` y sus 2 archivos de pruebas). Sin `reset`, sin reescribir historia.
- **Qué se conserva (evidencia histórica):** el commit `82d0783` y los merges `5475700`/`c30bfe4` en la historia; etiqueta local `backup/b-82d0783` (más una etiqueta `evidence/b-recovery-r4` si el propietario lo autoriza); evidencia 0700 `~/RadarRisas-backups/staging/shadow/2026-12-17-r4-recovery/` y `…/2026-12-17-r4/`; run 49955410008 y su artefacto (14 días en GitHub; copia local ya hecha); `STATUS.md`, `09-implementacion-local-b.md` y `r4/post-recuperacion-b.txt`.
- **Validación previa a pedir push:** `npm test`, lint, tsc, build, actionlint y `workflow-separation.test.mjs`; `git diff` solo con los archivos de B; sin secretos.
- **Autorización:** push y cualquier despacho posterior, por separado, del propietario. **Antes del 27-12 (congelación).**

## 2. Orden propuesto de C, D y Worker (uno a la vez) [P]
Contexto: fecha objetivo **28-12**; congelación el 27-12; ventana de promoción 20–23-12. Ninguno es requisito de v1.0.
| Orden | Tarea | Por qué en ese lugar | Criterio para empezar |
|---|---|---|---|
| 1 | **D** Ticketplus: retirada vs error de extracción (solo diagnóstico, cobertura sigue incompleta) | Cierra la salvedad de Ticketplus con el menor cambio; no toca el gating | Decisión del propietario; implementación local, pruebas, push aparte |
| 2 | **C** tolerancia a fallos por fuente (resultado global sigue reflejando cobertura incompleta) | Mayor riesgo (toca `if` de `shadow-verify`, Healthchecks); exige una ejecución de validación en staging | Solo si D está cerrada y cabe una validación en staging **antes del 22-12**; si no, se aplaza a v1.1 |
| 3 | **Cloudflare Worker (Fase 3)** | Tras prueba de 48 h; los crons de GitHub siguen programando; no es requisito de v1.0 | Autorización expresa; tras la promoción o después del lanzamiento |
Previos fuera de esta lista: decidir lote/triaje con la medición de producción; CATEG-01 4a **sigue pendiente** hasta decidir qué hacer con Comedy Pass (§Comedy Pass en STATUS).
