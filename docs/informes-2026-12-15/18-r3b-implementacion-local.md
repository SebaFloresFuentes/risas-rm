# R3b: clasificación de resultados de la ingesta — implementación local (sin commit)

Worktree `../risas-rm-r3b`, rama `local/r3b-ingest-classification`, desde `28c1320`. Sin commit, push, deploy, migraciones, despacho ni cambios en producción/staging. RPC v2, F1, `recentRun` y Cloudflare sin tocar. Parche completo: `18-r3b-clasificacion.patch` (959 líneas; 5 archivos modificados, 5 nuevos). Documento asociado: `docs/r3b-clasificacion-ingesta.md` (en el worktree).

## Diff (resumen)
| Archivo | Cambio |
|---|---|
| `scripts/lib/ingest-outcome.mjs` (nuevo) | Lista blanca de 6 motivos, clases processed/retained/error/violation/unknown, códigos de salida 0/1/2/3, `resolveTolerance`, `isSecurityViolation` |
| `scripts/lib/apply-sync.mjs` (nuevo) | Núcleo de la ingesta con dependencias inyectables (el cuerpo del bucle original, sin cambios de lógica salvo la clasificación y las paradas) |
| `scripts/apply-supabase-sync.mjs` | Ahora es una envoltura: escribe **siempre** `supabase-sync-result.json`, `::warning::`, salidas y resumen del job, y fija el código de salida |
| `scripts/lib/retained-identities.mjs` (nuevo) + `associate-evidence-staging.mjs` + `record-source-evidence-staging.mjs` | El registro guarda `origin_key`/`performance_key`; la asociación omite las observaciones de claves retenidas (`retained_identity`) antes de llamar a la RPC |
| `.github/workflows/staging-discover-events.yml` | Solo `id: shadow_ingest` y un comentario; sin variables nuevas ni cambios de condiciones |
| `scripts/tests/apply-sync-outcome.test.mjs` (nuevo, 21 pruebas) y `association-empty.test.mjs` (lista de archivos copiados) | Pruebas |

## Decisiones de diseño (diferencias con el informe 17)
1. **Sin interruptor propio en el workflow:** la tolerancia se deriva dentro del script solo si D5 está activa (`RADARRISAS_SOURCE_ID_TRANSITION`, único punto de activación, que el workflow ya limita al despacho del propietario en modo sombra) **y** escritura habilitada, sin C.2, solo candidatas y proyecto de staging. `RADARRISAS_IDENTITY_RETENTION_TOLERANCE=false` la apaga; `=true` sin las condiciones es un error de configuración. Producción no puede activarla (el proyecto lo impide y sus workflows no la mencionan; hay prueba).
2. **Máximo:** por defecto y techo 10 (`RADARRISAS_MAX_IDENTITY_RETENTIONS` solo puede bajarlo; >10 o no entero → error). La retención 11 detiene el procesamiento (salida 1).
3. **Motivo desconocido/ausente:** salida 3 y parada inmediata; nunca se deduce.
4. **Violación:** HTTP 401/403 o mensajes de no autorización/rol inesperado/destino distinto → salida 2 y parada inmediata. `22023` («Identidad o candidato inválido») se trata como **error técnico**, no como violación (cambio respecto del informe 17).
5. **«Completada con advertencias»:** GitHub no tiene esa conclusión; se señala con `::warning title=Completada con advertencias::`, el resumen del job, `outcome=ok_with_warnings` (salida del paso) y el campo `outcome` del artefacto.
6. Los pasos de observaciones y `shadow-verify` **no** usan `always()`: solo continúan si la ingesta sale con 0 (ok o con advertencias). Los artefactos se guardan con `always()`.

## Pruebas [C]
- **Nuevas (21):** 0, 1, 2, 10 y 11 retenciones; máximo configurable (2, 0, 11, negativo, no numérico); motivo desconocido/vacío/ausente/numérico; violación (403, 401, mensajes) que detiene aunque queden válidos, incluida la ocurrida en la clasificación previa; error técnico que no detiene a los demás; paridad con el comportamiento anterior (retención = error con el mismo mensaje); mala configuración fail-closed; `conflict*`/`history_review_required` siguen siendo error; lista blanca idéntica a la de la migración `202612070002` (leída del SQL); **regresión de R3** (175 registros, 2 retenciones: 173 completados, 2 retenidas, salida 0, y sin tolerancia falla como R3); **idempotencia** desde el estado posterior a R3 (71 existentes, 51 heredadas ya vinculadas, 12 nuevas ya insertadas, 29 vinculadas, 10 de observación, 2 retenidas → 0 escrituras en dos repeticiones, mismas 2 retenciones); modo ensayo; informe sin credenciales; guarda de observaciones; cableado del workflow (tolerancia sin interruptor propio, D5 con un único punto, pasos sin `always()`, artefactos con `always()`, `shadow-verify` sin `always()`, workflows de producción sin la variable).
- **Mutaciones:** 6 defectos introducidos a propósito (aceptar motivo desconocido; no detener el bucle; violación como error técnico; sin tope; sin comprobar el proyecto de staging; sin guarda de observaciones) fueron detectados por las pruebas; el código se restauró.
- **Suite completa del worktree:** 403/403. `workflow-separation.test.mjs` pasa. ESLint de lo modificado, limpio. YAML del workflow válido (Ruby).
- **No ejecutado / límites:** `actionlint` no está instalado (no se descargó nada); `npm run build` no se ejecutó (no cambia código de la aplicación) y `tsc --noEmit` en el worktree da un error de `LayoutProps` en `app/layout.tsx` (tipos generados por Next ausentes en el worktree; el checkout principal compila sin salida). Las pruebas usan solo mocks y fixtures; el paso del workflow y el resolutor SQL no se ejecutaron en un entorno real.

## Riesgos residuales
- **Retención persistente:** A y B (Exageraldo, Mr. Feromonas) seguirán retenidos en cada ciclo hasta una resolución editorial o un refinamiento aparte de la RPC; con el máximo en 10 podría haber más retenciones legítimas y detener D5 (ajustable solo hacia abajo sin otro cambio).
- **Trazabilidad:** las retenciones viven en el artefacto (14 días), el resumen y `STATUS.md`; no hay cola persistente. `run_id` nulo en los 51 vínculos de R3: documentado, no corregido.
- La guarda de observaciones depende de que `origin_key`/`performance_key` coincidan con la clave de idempotencia (verificado con datos de R2); el resolutor SQL ya responde `unmatched` y es la defensa principal.
- Cambia el comportamiento solo con D5; un cambio futuro de los motivos de la RPC v2 detiene el flujo (salida 3), por diseño.
- El push necesario para ejecutar el workflow cambia el commit de la rama remota (≠ `28c1320`).

## Procedimiento propuesto (cada paso con su autorización)
1. Commit local en `local/r3b-ingest-classification` (su autorización); revisión del diff.
2. `node scripts/check-production-promotion.mjs` (solo informativo; la corrección no toca producción) y validación mínima completa (`npm test`, lint, `tsc`, `build`, `actionlint` instalado con su permiso).
3. Push de la rama a `codex/fase2-p0` o a una rama de staging equivalente (el workflow corre desde la rama remota); registrar el nuevo commit esperado.
4. `d5-activation-check.sh before` (línea base = estado post-R3: 37/316/3, 90 vínculos [CP 83, T+ 7], 29/12, 15 duplicados, `hold013=false`), con respaldo y restauración aislada.
5. Despacho de **R3b** con los mismos parámetros que R3 (`write_enabled`, `shadow_mode`, `source_id_transition=true`, `c2_synthetic_run=false`, `trigger=manual`), identificado como R3b; autorización inmediata y aprobación de `staging-verifier`.
6. Esperado: 173 procesados + 2 retenidas (A y B) → completada con advertencias, 0 vínculos nuevos, 0 candidatas nuevas salvo descubrimientos genuinos, observaciones registradas por primera vez, `shadow-verify` ejecutado, decisiones 29/12, huellas editoriales iguales.
7. `after`, `shadow-day.sh`, comparación R1/R2/R3/R3b (efecto D5 / nuevas detecciones / sesgo del lote). R3 (`2026-12-16-r3/`) se conserva como evidencia.
8. Reversión: no repetir `source_id_transition`; vínculo erróneo → `radarrisas_admin_revoke_identity_link_v1`; último recurso, restaurar el respaldo del paso 4.

## Actualización: endurecimiento y commit local (2026-12-16)
Commit local **`542e148771e921b9268a5aecbb5c4804d8831d88`** en `local/r3b-ingest-classification` (11 archivos, +872/−147; sin push). Parche regenerado (`18-r3b-clasificacion.patch`, formato `git format-patch`).

**Cambios previos al commit**
- La tolerancia exige explícitamente `RADARRISAS_SHADOW_MODE=true` (fijado solo en el paso de ingesta en modo sombra) además de D5, staging, escritura, solo candidatas y sin C.2; una matriz de pruebas desactiva la tolerancia al quitar cada condición.
- **Descubierto y corregido:** la parada por violación y la nueva forma del informe se aplicaban también fuera del modo nuevo (afectaba a la ingesta de producción, que usa el mismo script). Ahora, sin el modo nuevo, el informe conserva exactamente su forma original y una violación no detiene el bucle (error y continuar, salida 1). Hay pruebas de paridad.
- `callAutomationRpc` conserva el código PG (`error.code`, aditivo). Violación = HTTP 401/403, `42501`, `55000` o mensaje de no autorización/destino.
- **22023 como error técnico (justificación):** en las migraciones `22023` solo valida parámetros (42 usos) y las guardas de seguridad levantan `42501` (25 usos), incluida «Acceso de automatización no autorizado»; una prueba lee ambos mensajes del SQL de la RPC v2. Un `22023` termina en salida 1 (bloquea observaciones y verificación) y una violación real posterior sigue deteniendo de inmediato (prueba). `23505` (índice único) también es técnico. Riesgo residual: un `22023` repetido no detiene el bucle (comportamiento anterior).
- Las observaciones retenidas se excluyen por `origin_key|performance_key`; una prueba con la misma URL compartida pero otra fecha/hora u otro origen demuestra que no se excluyen.

**Validaciones [C]**
- Suite completa del worktree: **410/410**; ESLint limpio; `workflow-separation` y pruebas de workflows pasan.
- Pruebas del script real con `fetch` simulado: salida 0 (advertencias), 1, 2 y 3 y `supabase-sync-result.json` escrito siempre; prueba de que los pasos intermedios (observaciones, verificación) no llevan `always()`, `failure()`, `cancelled()` ni `continue-on-error`, y que solo informe, artefactos, cobertura, resumen y Healthchecks usan `always()`.
- Mutaciones: 12 defectos (6 nuevos) detectados por las pruebas; código restaurado.
- **`tsc`:** el error `LayoutProps` es de tipos globales generados por Next (`next typegen`) y **existe también en el commit base `28c1320`** (`app/layout.tsx` idéntico y sin `.next/types` en un worktree limpio). Tras `npx next typegen` (local, escribe solo en `.next/`, ignorado), `tsc --noEmit` sale con **0**.
- **`npm run build` (Webpack):** completa con salida 0 usando solo recursos locales: `NEXT_FONT_GOOGLE_MOCKED_RESPONSES` (hook de pruebas de Next, evita contactar Google Fonts) y una URL/clave de Supabase ficticias en `127.0.0.1:9` (sin servicios remotos). Sin esas variables el build no es posible en el worktree: sin `NEXT_PUBLIC_SUPABASE_URL` falla en `/sitemap.xml` (`supabaseUrl is required`; no es un error del cambio). Ningún archivo rastreado cambió.
- **`actionlint`: no se pudo ejecutar.** No está instalado en este equipo ni en ningún worktree (`node_modules/.bin`, Homebrew, `~/go/bin`, imágenes de Docker; `mdfind` sin resultados) y no se descargó nada. Sustituto parcial: el YAML se parsea sin errores (Ruby) y las pruebas de workflow pasan; queda pendiente `actionlint` real, con su autorización para instalarlo.

**Verificado intacto:** `codex/fase2-p0` local `929c61f` (19 entradas sin confirmar suyas, sin cambios de mi parte), remoto `28c1320`, F1 `a4abee4`, `recentRun` `e027e54`, sus worktrees sin cambios; ninguna rama remota nueva; sin ejecuciones en curso.

## actionlint (2026-12-16, autorizado)
Instalado con Homebrew (`actionlint` 1.7.12 y su dependencia `shellcheck` 0.12.0; herramientas locales, sin servicios ni costo). Ejecutado sobre los 5 workflows en el commit `542e148` y en el base `28c1320`: **los mismos 4 avisos SC2337 (`grep -q` con `pipefail`) en el paso de Healthchecks de `discover-events.yml`, `staging-discover-events.yml`, `staging-verify-commercial.yml` y `verify-commercial.yml`, ya presentes en el base** (en el de staging solo cambia el número de línea, 343→350, por mis comentarios). Ningún aviso nuevo ni en las líneas modificadas. No se tocaron esos pasos (fuera del alcance; pendiente de endurecimiento aparte).
