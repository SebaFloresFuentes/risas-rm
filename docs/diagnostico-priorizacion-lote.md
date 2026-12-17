# Diagnóstico y propuesta: priorización del lote del verificador independiente

Estado: **solo diagnóstico y propuesta (2026-12-15). Nada implementado**: sin cambios de código, reglas, límites, migraciones ni push. La metodología de comparación R1/R2 no se toca. Etiquetas: **[C]** comprobado en el código o en los artefactos de R1/R2; **[I]** inferencia o estimación.

## 1. Cómo se selecciona hoy

- **[C]** `scripts/lib/independent-batch.mjs`: `buildPairs` forma pares (observación, candidata) **solo** con las observaciones de **una** ejecución de descubrimiento que la asociación vinculó a una candidata (`inserted`/`existing`). `selectBatch` descarta sintéticas, fuentes no verificables, fecha u hora desconocida y funciones ya iniciadas, aplica el checkpoint y **ordena solo por inicio de la función (más próxima primero), con `observationId` como desempate**. Después recorre la lista aplicando 25 por lote y 10 por fuente (`batch_limit`, `source_limit`).
- **[C]** Regla de frescura: una verificación `verified`/`mismatch` de la misma versión con menos de 24 h se omite (`fresh_verification`); `unavailable` se reintenta tras 6 h.

## 2. Por qué se repiten las mismas candidatas

1. **[C] El checkpoint no sobrevive entre ejecuciones.** `scripts/verify-independent-batch-staging.mjs` lo guarda en `independent-batch/<runId>/state.json`, indexado por el id de la ejecución de descubrimiento y, dentro, por `observationId`. Cada ejecución crea observaciones nuevas (inmutables) y un `runId` nuevo: la regla de 24 h **nunca se aplica entre R1 y R2** (R2 corrió ~23,5 h después de R1, y aun así no habría aplicado).
2. **[C] El orden es estático y favorece siempre lo mismo:** las funciones más próximas, hasta agotar los cupos. Sin memoria, las 25 más cercanas se repiten (R1→R2: 22 de 25).
3. **[C] Los 10 por fuente actúan de cuello de botella:** Palermo tiene 35 pares y solo entran 10 por ciclo; Club San Miguel 25 y entran 9–10; Ticketéalo 14–16 y entran 5–6.
4. **[C] Efecto visible:** `source_limit` 10–11 y `batch_limit` 38 omitidos por ciclo; ~48 pares sin verificar en ambos.

## 3. Propuesta de priorización (sin cambiar los límites)

Orden de prioridad dentro de cada fuente, y reparto entre fuentes por turnos:

1. **Nunca verificadas** (sin verificación vigente para la candidata/función).
2. **Evidencia modificada**: el hash de la observación actual difiere del de la última verificación de esa función (la verificación ya se vincula al `observation_hash`).
3. **Verificaciones vencidas** (≥ 24 h), de la más antigua a la más reciente.
4. **Reintentos** de `unavailable` pasadas las 6 h, con tope de intentos y espera creciente (no consumen el cupo de las nunca verificadas).
5. Desempate: función más próxima, luego identificador (determinista).
6. Se excluyen las verificaciones vigentes (< 24 h) y las ya iniciadas, como hoy.

**Sin cobertura permanente para una fuente:** repartir los 25 cupos en **rondas por fuente** (round-robin entre fuentes con pares pendientes, cada una con su orden de prioridad) y reservar un cupo mínimo por fuente con pares sin verificar (p. ej. 1) antes de que otra fuente use su límite de 10. Un contador «ciclos sin verificar» por fuente alimenta una alerta de cobertura (informe, no regla de publicación).

**Mantener los límites actuales:** 25 por lote, 10 por fuente, 15 min de presupuesto y 3 s entre solicitudes a la misma fuente; `LIMITS` y `batchOptions` no cambian. Solo cambia el orden.

**Estado entre ejecuciones (decisión de diseño pendiente):** hay que conocer la última verificación por candidata/función. No existe hoy una RPC de lectura que lo devuelva (**[C]**: solo hay `claim`, `get_verification_observation`, `record_*`, `reconcile`). Opciones:
- **A. RPC de solo lectura** para el verificador (última verificación por candidata, hash y `checked_at`): estado fiable y único, funciona igual en staging y producción; **requiere una migración** (autorización aparte).
- **B. Reutilizar el `state.json`/resumen del lote anterior** (artefacto o caché de Actions) sin migración: válido solo como prototipo en staging; el archivo es dato no confiable, debe validarse (versión, esquema, firma de integridad) y fallar cerrado a «sin memoria» (el comportamiento actual) si falta o es inválido.
Recomendación: **B** para la prueba separada en staging, **A** si se adopta para producción.

## 4. Simulación sin ejecutar nada (ya hecha)

`~/RadarRisas-backups/staging/shadow/2026-12-15-r2/sim-batch.mjs` reutiliza `buildPairs` con los pares reales de R2 (74: Club San Miguel 25, Palermo 35, Ticketéalo 14), un ciclo cada 24 h, 8 ciclos, los mismos límites y el conjunto de pares fijo (solo las funciones que van pasando salen):
- **Actual (sin memoria):** verifica siempre 25; solo 3–4 nuevas por ciclo; cobertura estancada en 25 de 73…55.
- **Propuesta (con memoria, nunca verificadas → vencidas):** 25 nuevas en los ciclos 1–2, cobertura 47/70 en el 2.º, 63/68 en el 3.º y **100 % en el 4.º**; después los 25 cupos se dedican a renovar vencidas.
- **[I]** En producción la cadencia y las observaciones nuevas cambian las cifras; la tendencia (cobertura completa en ~3–4 ciclos para 74 pares) se mantiene mientras haya cupo de sobra.

## 5. Impacto esperado

- **Cobertura:** de ~15 % de las candidatas futuras con verificación a, en régimen, todas las que tengan par vinculado (hoy solo Club San Miguel, Palermo y Ticketéalo) en 3–4 ciclos.
- **Recursos:** idéntico o menor: mismos 25 solicitudes por lote, mismos ritmos y presupuesto; ninguna solicitud extra a las fuentes. Con la opción A, una lectura adicional por ciclo.
- **Seguridad:** el orden es metadato de planificación, no autoridad: no cambia la elegibilidad, ni da permisos al verificador, ni publica. Hay que conservar: principal del verificador separado y restringido, dominios explícitos, DNS fijado, tamaño y tiempo acotados, caducidad de 24 h, hash de observación, y que `unavailable`/contradicción sigan siendo revisión. Riesgos nuevos a cubrir con pruebas: estado manipulado o corrupto (falla cerrado), inanición de fuentes (reparto por turnos), reintentos sin tope (límite de intentos) y determinismo.
- **Pruebas necesarias:** unitarias de `selectBatch` (prioridades, round-robin, topes, determinismo, estado inválido), `independent-batch.test.mjs` existente sin regresiones, y un ensayo offline con los pares de R1/R2.

## 6. Calendario recomendado

**No cambiarlo ahora; evaluarlo en una prueba separada después del cierre del modo sombra (19-12).** Razones: (1) cambiar el orden altera qué se verifica y **rompe la comparabilidad R1/R2** y los controles diarios del período; (2) mañana D5 debe medirse **de forma aislada**; mezclar dos cambios haría imposible atribuir efectos. Secuencia sugerida: D5 aislada (15-12) → cierre del modo sombra (19-12) → implementación local con pruebas → ensayo en staging (autorización aparte, con su propio informe y sin sustituir la línea base R1/R2) → decisión para producción.

## 7. Por qué Comedy Pass, PuntoTicket y Ticketplus no generan evidencia asociada

- **[C]** Sí generan **observaciones** (R2: Comedy Pass 126, PuntoTicket 10, Ticketplus 8) y se persisten, pero la asociación a candidata devuelve `review_required` en las 144.
- **[C] Causa:** `radarrisas_resolve_source_observation_v1` (migración `202612010009`) devuelve `review_required` cuando `source_record_id` es nulo. En estas tres fuentes **`source_record_id` es nulo en todas las observaciones** (Club San Miguel, Ticketéalo y Palermo lo tienen siempre), porque `lib/structured-evidence.mjs` solo registra el ID de producto de **Comedy Pass y Ticketplus cuando `RADARRISAS_SOURCE_ID_TRANSITION=true` (D5)**, y R1/R2 se despacharon sin D5 por diseño. Sin par candidata–observación no hay verificación ni evidencia para el evaluador.
- **[C] PuntoTicket** no está en el conjunto de fuentes con ID de producto (`productIdSources` = Comedy Pass y Ticketplus): ni con D5 obtendría `source_record_id`.
- **Componentes que faltan:**
  1. Comedy Pass y Ticketplus: la activación D5 (extractores `wooCommercePrimaryProductId` y `jsonLdProductId` ya existen), con la transición de identidad de las candidatas existentes. Mañana se medirá su efecto aislado; **no se activa aquí**.
  2. PuntoTicket: un identificador de registro específico de la fuente (investigar si la ficha expone uno verificable; sin etiquetas fijas del proveedor, productos relacionados ni la URL sola), su extractor y su prueba, y decidir si necesita la misma transición; si no existe, queda con identidad débil y revisión manual, **sin inventar ID**.
  3. Verificación independiente por fuente: confirmar que el verificador cubre las tres fuentes (están en `VERIFIABLE_SOURCES`) y probarlo con fixtures; hoy es teórico porque nunca llegan pares.
  4. Aparte: 6 observaciones de Ticketéalo quedan `unmatched` (tienen ID, pero no coincide ninguna candidata pendiente con ese ID, fecha y hora): conviene diagnosticarlas, no es un fallo de ID.

## 8. Decisiones del propietario y plan de implementación (2026-12-15)

Solo documentación: **no se modifica código, no se hace push, no se aplican migraciones, no se activa D5 ni Cloudflare.** No se alteran los ciclos oficiales del modo sombra (R1/R2 y los controles diarios) ni su metodología.

### 8.1 Dirección técnica adoptada

1. Límites sin cambio: **25 verificaciones por lote y 10 por fuente** (`DEFAULTS`/`LIMITS` intactos).
2. Prioridad: nunca verificadas → evidencia modificada → verificaciones vencidas → reintentos controlados.
3. Distribución equitativa entre fuentes (rondas por turnos y cupo mínimo por fuente con pares pendientes).
4. **Estado persistente y consultable en Supabase** para la solución definitiva de producción (opción A). El estado en archivo (opción B) solo sirve como apoyo de pruebas locales.
5. **No se modifican las reglas de elegibilidad** ni la autoridad de publicación: el orden es planificación, no permiso.

### 8.2 Plan de implementación por fases (paralelo, sin tocar el modo sombra)

| Fase | Cuándo | Qué | Entorno / autorización |
|---|---|---|---|
| F0 | 15-12 | Decisiones y plan documentados (este documento y `STATUS.md`). | Sin código. |
| F1 | 15–19-12, en paralelo | Diseño detallado y **pruebas solo locales y aisladas**: rama y worktree separados, nunca empujada; los ciclos oficiales siguen ejecutando `codex/fase2-p0` (28c1320) sin cambios. | Local, sin red ni Supabase real. Antes de escribir código, confirmar con el propietario que se abre el trabajo local. |
| F2 | 19-12 (cierre del modo sombra) | Evaluación de cierre del modo sombra y de D5 sin mezclar con la optimización. | — |
| F3 | tras el 19-12 | Borrador de migración (estado de verificación consultable) en `supabase/drafts/`, solo staging/local; ensayo aislado en base local. | Autorización explícita para staging; no se asume aplicable a producción. |
| F4 | tras F3 | Prueba separada en staging (despacho propio, informe propio, sin sustituir la línea base R1/R2). | Autorización explícita, `staging-verifier`. |
| F5 | 20–23-12 si F4 es favorable | Decisión documentada sobre producción: migración incremental no destructiva, `supabase/production-migrations.json`, respaldo previo, `check-production-promotion`. | Autorización explícita; sin `db push`. |

Fecha tentativa de lanzamiento: **28-12-2026**, condicionada a los resultados de validación (la optimización del lote no es requisito de lanzamiento si F4/F5 no están listas: se mantendría el lote actual y la revisión manual).

### 8.3 Diseño técnico (a validar en F1)

- **Estado en Supabase:** consulta de solo lectura para el principal del verificador que devuelva, por candidata/función, la última verificación (`result`, `checked_at`, `expires_at`, `observation_hash`, `verifier_version`), el número de intentos `unavailable` consecutivos y el último intento. Escritura solo por las RPC de verificación ya existentes (sin nuevas rutas de escritura del verificador). Clave: candidata y clave de función, **no** el `observationId` ni el `runId`.
- **Selección:** función pura y determinista `selectBatchPrioritized(pairs, state, now, options)`; mismos filtros previos que `selectBatch`; prioridades de §3; ronda por turnos entre fuentes; cupo mínimo por fuente; desempate por inicio de la función e identificador.
- **Compatibilidad:** si el estado falta o es inválido, **fallar cerrado al comportamiento actual** (`selectBatch`), registrándolo en el resumen.
- **Métricas nuevas en `summary.json`:** por fuente, pares vivos, nunca verificados, vencidos, reintentos, ciclos sin cobertura; `selectionPolicy` y versión de la política.

### 8.4 Diseño de pruebas (F1, solo locales)

1. **Estado corrupto:** JSON no válido, versión o esquema desconocido, fechas futuras o imposibles, `observation_hash` o clave ajenos, duplicados, tamaño excesivo, campos inesperados; debe caer a la política actual sin lanzar excepción ni ampliar privilegios.
2. **Equidad entre fuentes:** ninguna fuente con pares pendientes queda 0 verificaciones durante N ciclos mientras haya cupo; una fuente grande no desplaza a las pequeñas; el cupo mínimo se respeta; los topes 25/10 no se superan.
3. **Idempotencia y determinismo:** misma entrada → misma selección; reejecutar un ciclo ya completado no duplica verificaciones ni reabre `in_flight`; reanudación tras un fallo no reenvía una solicitud con salida desconocida.
4. **Reintentos limitados:** `unavailable` solo tras la espera; tope de intentos y espera creciente; un reintento no desplaza a una nunca verificada; contradicción o `mismatch` no se reintenta como éxito.
5. **Regresión:** `independent-batch.test.mjs` y `npm test` íntegros; el orden de la política actual se conserva bajo bandera/versión.
6. **Simulación de cobertura:** reutilizar `sim-batch.mjs` con pares de R1/R2 y con conjuntos que incluyan nuevas candidatas por ciclo.
7. **Seguridad:** sin permisos nuevos para el verificador salvo la lectura acotada; ningún camino de publicación; sin cambios en elegibilidad (las pruebas de paridad existentes deben seguir en verde).

### 8.5 Tareas pendientes añadidas

- [ ] **PuntoTicket:** investigar si la ficha expone un identificador **verificable por función** (sin etiquetas fijas del proveedor, productos relacionados ni solo la URL); si no existe, documentar identidad débil y revisión manual, sin inventar ID.
- [ ] **Ticketéalo:** diagnosticar las **6 observaciones con identificador que no se asocian** (`unmatched` en R2: ¿la candidata ya no está `pending`, difiere fecha/hora de origen, es otro ID?). Solo lectura.
- [ ] **Después de D5:** evaluar **cobertura y vigencia** de las verificaciones (porcentaje de candidatas futuras con par vinculado y verificación vigente, por fuente, antes/después).
- [ ] **Diseñar** las pruebas de §8.4 (corrupto, equidad, idempotencia, reintentos limitados).
