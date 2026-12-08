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

## Procedimiento (cada paso con autorización expresa)

1. **Respaldo y restauración comprobada.** El propietario ejecuta el
   respaldo `0700` de staging con `d5-scripts/common.sh` (huella de tablas,
   campos editoriales, funciones y ACL). Después se restaura en PostgreSQL
   sin red y se exige huella idéntica.
2. **Ensayo aislado** (pendiente de escribir, sobre `rehearse-transition-local.sh`).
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
4. **Despacho de staging** con `source_id_transition=true` dentro del modo
   sombra, registrando la versión exacta (commit y `verifierVersion`) para
   separar los resultados anteriores y posteriores.
5. **Comparación de cobertura:** pares, seleccionados y verificados por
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
