# D5: activación controlada de la identidad por función en staging (preparada, NO activada)

Objetivo: que Comedy Pass y Ticketplus lleguen al verificador independiente
con una identidad de origen respaldada por la propia fuente. Requiere
autorización expresa del propietario antes de cualquier despacho con
`source_id_transition=true`.

## Qué existe ya en staging [C, STATUS]

- **Migración D5 `202612070002`** aplicada (49 migraciones en su momento),
  con la RPC `radarrisas_ingest_source_candidate_v2`.
- **Transición del 2026-12-07:** 39 candidatas vinculadas a su identidad de
  origen y 1 ambigua, quedada en revisión.
  - Idempotente.
  - Sin cambios en candidatas ni publicaciones.

**No hace falta ninguna migración nueva:** la activación cambia solo el
código del pipeline y una entrada del workflow de staging.

## Cambios locales (sin push) [C]

| Pieza | Archivo | Salvaguarda |
|---|---|---|
| Entrada `source_id_transition` (falsa por defecto) | `.github/workflows/staging-discover-events.yml` | Solo con `shadow_mode`, `write_enabled`, sin C.2 ni programador, actor y relanzador = propietario; ausente en producción (prueba) |
| ID de producto como `source_record_id` | `scripts/lib/structured-evidence.mjs` | Solo con la bandera; formato `[A-Za-z0-9-]{1,64}`; PuntoTicket excluido |
| Reconfirmación independiente | `scripts/lib/independent-source-verifier.mjs` | El ID se recalcula sobre la ficha descargada; si no coincide, `source_identifier_not_confirmed` |
| Guardas del extractor | `scripts/lib/source-product-id.mjs` | Comedy Pass: producto principal simple, sin variantes. Ticketplus: un solo `Product` de la propia URL y una sola función |
| Plan de ingesta | `scripts/lib/source-identity-transition.mjs` (existente) | Clave heredada: reconoce la candidata existente en lugar de duplicarla |

Pruebas: `d5-product-identity.test.mjs` (2), `source-product-id.test.mjs`
(producto variable) y `workflow-evidence-wiring.test.mjs` (activación única).

## Evidencia real (ejecución `47953589061`) [C]

- **Comedy Pass:** 90 de 99 fichas tienen ID de producto.
  - 4 fichas reales comprobadas son productos simples, una función fechada
    cada uno.
  - Las 9 restantes seguirían sin identidad, en revisión.
- **Ticketplus:** 9 de 9 fichas tienen ID.
- **IDs compartidos entre funciones distintas:** ninguno.
- **Cobertura esperada:**
  - **Antes:** ningún par verificable de Comedy Pass ni de Ticketplus.
  - **Después:** hasta 99 observaciones con identidad. El límite real lo
    imponen la verificación (cartelera `/santiago/` para fechas sin año) y
    el reparto del lote: 25 por ejecución y 10 por fuente.

## Ensayo aislado sobre datos reales (2026-12-08, 02:55Z) [C]

`scripts/dev/rehearse-d5-local.mjs`, en Docker sin red:

- **Datos de entrada:**
  - la copia de staging exportada el 2026-12-08 (después del día 0),
    restaurada y comprobada por huella; la exportación se hizo antes de que
    se restringiera el token de la CLI, y el ensayo no usa ninguna
    credencial;
  - las candidatas normalizadas reales de la ejecución del 2026-12-08 00:29Z.
- **Plan:** mismo `transitionAction` que `plan-supabase-sync` con la
  bandera. La aplicación reproduce la rama de origen de
  `apply-supabase-sync`, con la misma puerta `classifySourceBeforeIngest`,
  las mismas RPC, el rol `radarrisas_automation` y el principal real de la
  copia.

| Resultado | Comedy Pass | Ticketplus |
|---|---|---|
| Candidatas en el lote | 64 | 7 |
| Sin ID válido (siguen como hoy, en revisión) | 6 | 0 |
| Acciones D5 (clave e ID únicos) | 58 (22 incompletas) | 7 |
| `existing_candidate`: reconoce la candidata heredada | 57 | 7 |
| `identity_review_required` | 1 | 0 |
| Candidatas nuevas o duplicadas | 0 | 0 |

- **Vínculos de identidad:** 39 → 66. Hay 27 nuevos; el resto ya existía por
  la transición del 2026-12-07.
- **Datos intactos:**
  - `event_candidates` y `events` con huella de fila completa idéntica;
  - estados de las candidatas sin cambios (37 aprobadas, 3 rechazadas, 232
    pendientes);
  - ninguna histórica reactivada;
  - motor `MANUAL|false|{}`; decisiones 29.
- **Sin duplicados:**
  - 0 IDs de origen vinculados a más de una candidata;
  - los 4 grupos de pendientes con la misma función eran **previos y no
    cambian**. Son 3 pares entre fuentes (Palermo/Comedy Pass y
    Palermo/Ticketéalo) más 1 par sintético de QA, y esperan revisión
    editorial.
- **Conflicto histórico detectado:** Chiqui Aguayo, 17-12 19:30, Palermo
  Teatro Bar.
  - Es la misma función publicada por Palermo y por Comedy Pass.
  - D5 no la vincula: queda en `identity_review_required`.
  - En el pipeline real esto aparece como error «La RPC retuvo el
    registro», sin escritura. Es esperado.
- **Idempotencia:** la segunda aplicación no cambia ninguna tabla y devuelve
  la misma candidata en cada caso.
- **Reversión:** D5 solo añade filas a `event_candidate_identity_links`.
  - La copia se descarta.
  - La restauración desde la exportación reproduce el estado previo exacto
    (probado con `prod-copy`).
- **Candidatas que entrarían al verificador:** 64 con identidad de origen
  confirmada (57 de Comedy Pass y 7 de Ticketplus), frente a 0 pares
  verificables hoy.
  - Límite: 25 por ejecución y 10 por fuente.
  - Comedy Pass sin año explícito depende de la cartelera `/santiago/`.
  - Estimación [I]: hasta 10 de Comedy Pass y 7 de Ticketplus por
    ejecución.

## Impacto en el modo sombra

- La activación es un cambio material de entrada para Comedy Pass y
  Ticketplus.
- Se registran el commit y el `verifierVersion` del lote. Las métricas de
  esas dos fuentes se separan en antes y después.
- Esas dos fuentes necesitan **7 días propios de observación desde la
  activación**, aunque el período general termine el 2026-12-15.
- Las demás fuentes no cambian; sus resultados anteriores no se recalculan.
- Se esperan más `would-publish` informativos de esas fuentes. Siguen siendo
  simulación: el motor sigue `MANUAL`, apagado y sin fuentes.

## Procedimiento (cada paso con autorización expresa)

1. **Respaldo y restauración comprobada.** El propietario ejecuta el
   respaldo `0700` de staging con `d5-scripts/common.sh` (huella de tablas,
   campos editoriales, funciones y ACL). Después se restaura en PostgreSQL
   sin red y se exige huella idéntica.
2. **Ensayo aislado** (hecho el 2026-12-08 con `scripts/dev/rehearse-d5-local.mjs`; repetir sobre el respaldo del paso 1).
   Sobre la restauración:
   - **Primera aplicación.** Aplicar como `radarrisas_automation` las
     acciones v2 del plan generado con la bandera a partir de la cartelera
     del día.
   - **Segunda aplicación,** que debe devolver `existing_candidate` en
     todas: idempotencia.
   - **Comprobaciones sobre los datos:**
     - ninguna identidad de función fechada duplicada;
     - candidatas históricas sin reactivar;
     - campos editoriales con huella idéntica;
     - motor `MANUAL|false|{}`.
3. **Reversión comprobada.** Restaurar el respaldo y comparar las huellas.
   La transición no tiene RPC de reversión: solo crea vínculos e
   identidades nuevas y no modifica candidatas.
4. **Push de `codex/fase2-p0`** (autorización aparte). El remoto ejecuta
   `c769c19`, que no tiene la entrada `source_id_transition` ni la
   reconfirmación del verificador (`2ed3c3c`, solo local).
5. **Despacho de staging** con `source_id_transition=true` dentro del modo
   sombra, registrando la versión exacta (commit y `verifierVersion`) para
   separar los resultados anteriores y posteriores.
6. **Comparación de cobertura:** pares, seleccionados y verificados por
   fuente, antes y después; ningún falso positivo de identidad.

## Hallazgos de las otras fuentes [C]

- **Ticketéalo:** las 5 fichas `primary_performance_not_unique` del día 0
  **no tienen varias funciones**.
  - Cada ficha publica un único `Event` en JSON-LD, sin `url` ni
    `canonical`, así que el verificador encuentra cero coincidencias.
  - El ID de origen viene del calendario público (`/calendario`), no de la
    ficha.
  - **Corrección propuesta:** reconfirmar ID, fecha y hora contra el
    calendario, como con Club San Miguel, y separar «no encontrada» de «no
    única». No implementada.
- **PuntoTicket:** el HTML estático solo publica el código del espectáculo
  (`EventoId`, p. ej. `CCM014`), compartido por todas sus funciones. Las
  funciones (`EventoCalendarioId`) se cargan por un endpoint no documentado,
  que no se sondea.
  - Sin un ID por función verificable, sus candidatas siguen en revisión.
  - No se usa la URL ni el código del espectáculo como identidad de función.
