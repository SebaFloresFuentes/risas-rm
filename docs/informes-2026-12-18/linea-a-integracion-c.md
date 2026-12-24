# Línea A — integración local aislada de C (19-12-2026)

Etiquetas: **[C]** comprobado · **[I]** propuesta. Sin push, despliegue, despachos, migraciones, consultas externas, renovaciones ni escrituras remotas. Motor MANUAL|false|{}.

## 1. Integración [C]
- Última referencia remota conocida: `origin/codex/fase2-p0` = `7c7c6caa964e92932792ca38930420c3919ee0b4`; `origin/main` = `1cff3d302927a541ed2b6c6d7ee8cd07dfc555e8` (comprobadas con `ls-remote` el 18-12 13:41; esta sesión usó solo las referencias locales de seguimiento).
- Worktree independiente `~/Desktop/risas-rm-int-cobertura`, rama `local/integracion-c-cobertura`, creada desde `7c7c6ca`:
  - `84afa51` = cherry-pick de C (`fb74f9b`); árbol de los 10 archivos de C **idéntico** a `fb74f9b`.
  - `ec7762a` = prueba adicional de integración (4 pruebas: exclusión B/C ejecutando el CLI real, orden y solo-lectura del paso «Publicar resumen», fallo simulado del paso con cobertura parcial).
- Relación con los commits documentales: los 9 commits de documentación (`72323f1` … `fb8dc54`) viven en `local/integracion-c` y **no** se mezclan con la integración funcional; C original (`fb74f9b`) está en `local/c-source-coverage` sobre `90594b4`. La rama de integración = remoto + 2 commits funcionales.
- Conservado [C]: verificador Comedy Pass/API (`5fdd380`, `2a24442` son ancestros; `comedypass-store-api.mjs` presente) y catálogo de comediantes (`0d973c4` ancestro; `data/comedians.json` = 66 entradas = 30 + 36).
- Checkout principal [C]: HEAD `c30bfe4`, 23 cambios sin tocar, 0 stashes.

## 2. 37 aprobados vs 36 incorporados [C]
No es «37 − 1»: son dos conjuntos distintos. De los **37 aprobados** (`~/Downloads/decisiones-catalogo-comediantes.json`, 37/37 «aprobar»), **34** están en el catálogo y **3 son nombres de extracción deliberadamente excluidos**: **Claudio Moreno** (n.º 12, Club), **Amandisima** (n.º 35, Ticketealo) y **Tres Tristes Giles** (n.º 37, Ticketealo), los tres confianza Baja. Se añadieron además **2 nombres fuera de los 37** confirmados por el propietario con fuentes públicas: **Elías Yuyo** y **Andrés Pozo**. Total incorporado: 34 + 2 = **36**. No falta ningún nombre «restante» único: quedan pendientes los 3 de extracción (decisión del propietario).

## 3. Resultados tras integrar [C]
- `npm test` **527/527** (523 de C + 4 nuevas); lint 0 (tras corregir un import sin uso en la prueba nueva); `tsc` 0 (ejecutado tras el build, que genera los tipos); build OK (variables ficticias); `workflow-separation` 28/28; actionlint: 0 avisos nuevos, 4 SC2337 previos.
- Hashes reproducidos desde Git (SHA-256 sobre el contenido, mismo orden que el código):
  - Proceso hijo (el que se guarda en la base): `e094366b8fab328c53d739b508f5890ca7200573226342bd9bff84a5a053594c` — **idéntico** en `7c7c6ca` y en `ec7762a` (C no toca ninguno de sus 11 archivos).
  - Lote: `7c7c6ca` → `d8d24a5f739b94a62b11193b3f12b5bdc5de4b4f32b19d64f9db8200d0dd79cc`; integración → `46e955b6123ccd26dd39cfa9400269be5322d214e96e55d85910557fb1910a94` (cambia por C: modifica `verify-independent-batch-staging.mjs`/`independent-batch.mjs` y añade `coverage-scope.mjs`). Las verificaciones anteriores conservan el hash del hijo, pero el punto de control del lote de una corrida nueva usa el hash nuevo (no hay reutilización entre corridas).
- Exclusión B/C [C]: se ejecutó el lote real con `RADARRISAS_VERIFY_ONLY=true` y `RADARRISAS_COVERAGE_SCOPE_REQUIRED=true` y con red bloqueada: termina con error antes de leer observaciones o pedir nada. Precisión: hoy la causa que se dispara primero es la guardia de B (`readScope` rechaza porque la autorización de B está atada a la corrida 49937563816 y caduca el 24-12), no el mensaje de exclusión; ambas protegen. [I] Opcional: mover la comprobación de exclusión antes de `readScope` (cambio mínimo, requeriría un commit adicional). Workflow: `shadow-verify` no contiene `VERIFY_ONLY`/`verify-scope`; los jobs de B no contienen nada de C (probado).
- Cobertura parcial y fallos: las 40 pruebas de `coverage-scope.test.mjs` pasan (cobertura completa; 404 en una fuente; varias fuentes; todas; fallo de cada paso de ingesta; violaciones/errores de ingesta y de asociación; estado desconocido; archivos ausentes, alterados o de otra corrida; aprobación de `staging-verifier` rechazada ⇒ resultado global fallido; simulaciones de R4 y ciclo 2).
- Healthchecks [C]: el aviso sigue dentro de `discover` con `job.status` y `/fail`; está después del paso de cobertura; ni `shadow-verify` ni `resultado-global` contienen ping de éxito (pruebas existentes y nuevas).

## 4. Riesgo residual «Publicar resumen de la ejecución» [C]
Demostrado por pruebas y análisis:
1. **Orden:** corre *después* del cálculo del alcance, de la subida de artefactos y del paso de cobertura. No puede alterar nada de eso.
2. **Solo lectura:** lee cuatro JSON con `try/catch` (un error se escribe como «no generado») y añade texto a `GITHUB_STEP_SUMMARY`; no escribe en `data/`, no usa secretos y no toca la base.
3. **Salidas fijadas antes:** `coverage_state`, `ingest_ok` y `scope_digest` salen del paso `scope`, no de éste.
4. **Si fallara con cobertura parcial:** `discover` = failure; `ingest_ok=true` y `partial` ⇒ `shadow-verify` correría **igual que si el fallo fuese solo de cobertura**, y su validación del alcance (digest del trabajo, corrida, commit y huellas de los archivos descargados) pasa porque los archivos no cambian. No compromete controles de seguridad (siguen activos), integridad de artefactos (ya subidos y verificados por hash) ni alcance (las fuentes incompletas siguen excluidas). `resultado-global` sigue en fallo.
5. **Si fallara con cobertura completa:** `discover` = failure con `coverage_state=complete` ⇒ `shadow-verify` **no corre** (falla cerrado).
Conclusión: sin riesgo para controles; se acepta sin cambios.

## 5. Procedimiento de push y validación en staging (NO ejecutado) [I]
**Push** (autorización por hash exacto del propietario):
1. `git ls-remote origin refs/heads/main refs/heads/codex/fase2-p0`: repositorio `SebaFloresFuentes/risas-rm`; `main`=`1cff3d3`; rama=`7c7c6ca` (si cambiaron, parar y reevaluar).
2. `git merge-base --is-ancestor 7c7c6ca ec7762a` y `git diff --name-only 7c7c6ca ec7762a` = los 10 archivos de C + 1 prueba; sin `supabase/`, `package*.json`, `vercel.json`, `.env*`; búsqueda de secretos.
3. Repetir la batería (§3) y `node scripts/check-production-promotion.mjs` (sigue BLOQUEADA, sin empeorar).
4. `git push origin ec7762a37262c084e8d841675a15723ff9028c40:refs/heads/codex/fase2-p0` (fast-forward, sin force).
5. Verificar: remoto = `ec7762a…`; `main` intacta; sin ejecuciones nuevas (el `push` solo registra el workflow y sus jobs se omiten); sin despliegues nuevos de Vercel; motor MANUAL.
**Validación en staging** (despacho aparte, otro día o ventana acordada; parámetros del ciclo 1; **sin provocar errores en proveedores**):
- Línea base previa (`r4-controls.sql`) y copia en `~/RadarRisas-backups/staging/<ciclo>/`; remoto, sin ejecuciones activas, motor MANUAL|false|{}.
- *Aceptación A — corrida completamente satisfactoria:* 6 fuentes `success`; `coverage_state=complete`; `resultado-global` success; tras tu aprobación de `staging-verifier`: ≤25 pares, ≤100 GET/≤40 por fuente, intervalo ≥3 s, `exhausted=null`; `summary.coverageScope.partial=false`; 0 publicaciones; huellas de eventos y decididas intactas; hash del hijo `e094366b`, hash del lote `46e955b6…`.
- *Aceptación B — cobertura parcial correctamente aislada (solo si ocurre de forma natural):* `discover` falla **únicamente** en «Señalar cobertura incompleta»; `ingest_ok=true`, `partial`; «Validar alcance» OK; ningún par de las fuentes excluidas (`skipped.source_incomplete_coverage`); `resultado-global` **failure**; Healthchecks `/fail`; resto igual. Se registra como «parcial aislada»; **no** cuenta como ciclo limpio.
- *Parada inmediata:* `shadow-verify` ejecutada con `ingest_ok≠true` o estado distinto de partial/complete; petición a una fuente excluida; resultado global en éxito con `discover` fallido; ausencia de `/fail`; límites superados; publicación o cambio de huellas/motor.
- *Reversión:* `git revert ec7762a 84afa51` (sin migraciones ni datos) y push de la reversión con autorización; las verificaciones escritas son anexables y caducan a 24 h.
**Bloqueantes reales:** ninguno técnico. **Decisiones pendientes:** (1) autorizar el push de `ec7762a`; (2) ventana de la validación; (3) si se quiere mover la exclusión B/C antes de `readScope`; (4) los 3 nombres de extracción del catálogo.
