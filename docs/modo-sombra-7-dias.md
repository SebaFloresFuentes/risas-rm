# Modo sombra: período de observación de 7 días (autorizado el 2026-12-08)

Objetivo: medir con datos reales de staging qué habría hecho la publicación
automática (HYBRID y EXTENDED), sin publicar nada, antes de decidir su
activación en producción. Estado del motor durante todo el período: MANUAL,
apagado y sin fuentes.

## Piezas [C local, 2026-12-07]

| Pieza | Archivo | Estado |
|---|---|---|
| Lote de verificación independiente | `scripts/verify-independent-batch-staging.mjs`, `scripts/lib/independent-batch.mjs` | 12 pruebas; sin ejecutar en remoto |
| Job `shadow-verify` y entrada `shadow_mode` | `.github/workflows/staging-discover-events.yml` | En `codex/fase2-p0` (push ed2aa3a) |
| Instantánea y diario de predicciones | `scripts/shadow-mode-report.mjs`, `~/RadarRisas-backups/staging/shadow/shadow-day.sh` | Ensayado (194 pendientes, 0 publicables) |
| Ingesta real de candidatas pendientes | paso «Ingestar candidatas reales pendientes (modo sombra)» del mismo workflow | En `codex/fase2-p0` (push ed2aa3a) |
| Métricas diarias, motivos por fuente y muestra editorial | `shadow-mode-report.mjs daily` y `sample`; `compare` acepta veredictos | 6 pruebas |
| Comedy Pass sin año | `verifyComedyPassListedPerformance` (cartelera `/santiago/`) | 5 pruebas y lectura real |

### Barreras durante el período [C]

- Motor `MANUAL|false|{}`; `shadow-day.sh` se detiene si cambia o si aparece
  cualquier decisión automática nueva respecto de la línea base del día 0.
- Guardas B.3 de staging: rechazan insertar eventos y aprobar candidatas
  fuera del inventario sintético. **Ninguna ficha real puede publicarse en
  staging**, ni automática ni manualmente.
- El job de verificación nunca llama a RPC de publicación.

### Ingesta real (nuevo)

Con `shadow_mode` y `write_enabled`, despachado por el propietario y sin C.2,
las funciones reales nuevas entran como candidatas **pendientes** por la
misma vía idempotente de producción (`RADARRISAS_CANDIDATES_ONLY=true`,
puertas de historial, revisión de identidad débil), antes de construir y
asociar las observaciones. No aplica observaciones comerciales ni modifica
eventos. Sin `shadow_mode` la ingesta sigue en simulación, como hasta ahora.

### Decisión editorial y comparación

Como B.3 impide aprobar en staging, el editor decide la **muestra** del día
(`sample.json`: todas las que algún modo publicaría y un reparto por fuente
y clasificación; 30 por defecto, determinista) rellenando `decision`
(`approved`, `rejected`, `duplicate` o `pending`) sin ver las predicciones,
con el mismo criterio que aplicaría en producción. Al día siguiente:
`node scripts/shadow-mode-report.mjs compare <journal> <sample con decisiones>`
da falsos positivos y negativos por modo y por fuente.

### Comedy Pass sin año explícito (decisión del propietario, 2026-12-07)

El verificador confirma existencia e identidad de la función anunciada; el
año lo calcula la regla permanente. Exige, con lecturas propias: ficha con
canónica y título únicos, un día/mes y una hora, descripción sin
contradicciones, contexto de comedia, recinto en el título, geografía por
catálogo o comuna explícita (Santiago solo es la ciudad), presencia de la
ficha con el mismo título en la cartelera `/santiago/` y que no sea una
página histórica (fecha de publicación coherente). No exige año, segunda
ticketera, día de la semana, horizonte, precio ni disponibilidad. Cada
verificación hace 2 solicitudes (ficha y cartelera) dentro de los límites
por fuente.

### Lote de verificación

- **Entrada:** solo los artefactos de una ejecución de descubrimiento
  (observaciones, observaciones persistidas y asociación). Deben ser
  completos, de la misma ejecución, coherentes por posición y fuente, y con
  una candidata por observación; cualquier discrepancia invalida el lote.
- **Selección segura y determinista:**
  - solo pares con candidata y fuentes con verificador oficial (Ticketplus,
    PuntoTicket, Comedy Pass, Club San Miguel, Ticketealo y Palermo);
  - solo funciones futuras con fecha y hora; se excluye una función que ya
    empezó hoy;
  - nunca la fixture sintética C.2;
  - vigencia de 24 h para resultados concluyentes, reintento de «no
    disponible» a las 6 h y nueva verificación si cambia la versión del
    verificador;
  - prioridad a las funciones más próximas.
- **Año inferido:** se selecciona igual que el explícito, sin horizonte,
  día de la semana ni corroboración; el estado de la fecha se registra para
  las métricas. El verificador confirma día, mes y hora con la fuente.
- **Límites:**
  - por lote, 25 por defecto y como máximo 50;
  - por fuente, 10 por defecto y como máximo 20;
  - presupuesto de 15 min (máximo 30), contando la espera de ritmo;
  - 3 s entre solicitudes a la misma fuente;
  - solicitudes ya acotadas por el verificador individual: DNS público
    fijado, 10 s, 1,5 MB y 2 redirecciones.
- **Concurrencia:**
  - un lote a la vez (lock del núcleo que sobrevive a SIGKILL);
  - entre ejecutores, cada par se reclama en la base
    (`radarrisas_claim_verification_v1`) antes de solicitar; un par ya
    reclamado nunca se reenvía.
- **Recuperación:** la intención (`in_flight`, con su `verificationRunId`)
  se persiste antes de cada solicitud con escritura.
  - Un error, un corte o una respuesta inválida dejan `outcome_unknown`.
  - La siguiente ejecución reconcilia en solo lectura
    (`radarrisas_reconcile_verification_v1`) y nunca reenvía.
- **Evidencia individual por función:**
  `data/independent-batch/<runId>/<observationId>.json`, con resultado,
  conflictos, atributos públicos de la fuente, host, identificadores y
  `publicationAuthority: false`.
- **Métricas** (`summary.json`):
  - cobertura: pares, seleccionados, completados, verificados, discrepancias,
    no disponibles, tasa de compleción y tasa de verificación;
  - motivos de exclusión;
  - desglose por fuente y por estado de la fecha;
  - entradas listas para la elegibilidad.

  La elegibilidad la decide después el evaluador compartido.
- **Nunca publica:** el ejecutor no llama a ningún RPC de publicación ni
  registra enlaces o evidencias del año. Rechaza el modo sintético y
  cualquier credencial que no sea del verificador.

## Autorización vigente (propietario, 2026-12-08)

**Autorizado, solo en staging (`stckxqupsgcaifpwpshv`) y durante 7 días
consecutivos**, mediante despachos del propietario de
`staging-discover-events.yml` con `write_enabled=true` y `shadow_mode=true`:

- descubrimiento de funciones reales;
- creación y actualización controlada de candidatas `pending` (paso de ingesta
  con `RADARRISAS_CANDIDATES_ONLY=true`: sin observaciones comerciales);
- registro de observaciones, verificaciones independientes por lotes y
  asociaciones;
- evaluación informativa del motor (HYBRID y EXTENDED) y métricas.

**No autorizado** (y bloqueado técnicamente donde se indica):

- publicación de eventos reales (motor `MANUAL|false|{}`; guardas B.3);
- aprobación automática o manual de candidatas reales (guardas B.3);
- archivado de eventos preexistentes (el workflow no llama a RPC de archivo);
- reactivación de funciones históricas (`history-gate` y
  `source-history-gate` las desvían a revisión);
- eliminación de datos;
- escrituras en producción (el workflow está fijado a staging);
- cambios remotos de D5 (`RADARRISAS_SOURCE_ID_TRANSITION` no se define en
  ningún workflow).

Si falla una protección, se detienen los despachos y se entrega el
diagnóstico. Los resultados no se corrigen retrospectivamente.

## Preparación (cada paso con autorización expresa)

1. **Push** de `codex/fase2-p0` con el lote, el job y sus pruebas.
2. **Comprobar en staging:**
   - motor `MANUAL|false|{}`;
   - allowlist vacía;
   - `RADARRISAS_WRITE_ENABLED` de producción sin cambios.
3. **Primer despacho** de `staging-discover-events.yml` por el propietario,
   con `write_enabled=true` y `shadow_mode=true`. Esto levanta el bloqueo
   para registrar candidatas pendientes, observaciones y asociaciones reales
   en staging; las observaciones comerciales siguen en simulación.
4. **Revisar el resultado:**
   - el artefacto `risas-rm-shadow-verifier-*`: `summary.json` y una muestra
     de evidencias;
   - en staging: observaciones, candidatas `pending` nuevas y verificaciones
     registradas;
   - ninguna publicación ni decisión automática.

## Calendario canónico (America/Santiago, UTC−3 en diciembre)

Referencia única de fechas del período. Las horas en UTC solo se indican
como equivalencia. Cada control se hace **no antes** de la hora indicada,
con el despacho del día ya terminado. El despacho del día 0 tardó unos
29 minutos, así que conviene lanzarlo hacia las 21:20.

| Control | Santiago | UTC |
|---|---|---|
| Día 0 (hecho) | lun 07-12 21:55:59 | 08-12 00:55:59Z |
| Día 1 | mar 08-12 21:56 | 09-12 00:56Z |
| Día 2 | mié 09-12 21:56 | 10-12 00:56Z |
| Día 3 | jue 10-12 21:56 | 11-12 00:56Z |
| Día 4 | vie 11-12 21:56 | 12-12 00:56Z |
| Día 5 | sáb 12-12 21:56 | 13-12 00:56Z |
| Día 6 | dom 13-12 21:56 | 14-12 00:56Z |
| **Día 7, cierre** | **lun 14-12 21:56** | **15-12 00:56Z** |

- El período va del **lunes 07-12 a las 21:56** al **lunes 14-12 a las
  21:56**, hora de Santiago: 7 intervalos de 24 h y 7 controles después del
  día 0.
- Las referencias anteriores a «día 0 (2026-12-08)» o «fin 15-12» usan la
  fecha UTC. En Santiago corresponden a la noche del día anterior.
- **Carpetas de evidencia:** se nombran por la fecha y hora local de
  Santiago, como hace `shadow-day.sh` (`date +%Y%m%d-%H%M%S` en un Mac con
  zona `America/Santiago`): por ejemplo, `20261207-215545` para el día 0.
  La carpeta del lote del día 0, `2026-12-08-day0`, quedó con la fecha UTC.
  No se renombra, para no romper las referencias. Los días siguientes usan
  `AAAAMMDD-dN` con la fecha de Santiago, por ejemplo `20261208-d1`.

## Ciclo diario (días 1–7)

1. **Despacho diario** de `staging-discover-events.yml` con `write_enabled` y
   `shadow_mode`. Lo hace el propietario, o el programador externo cuando se
   autorice escribir en staging; hoy el bot solo ensaya.
2. **Conservar** `summary.json` del lote (`gh run download`) en
   `~/RadarRisas-backups/staging/shadow/<AAAAMMDD-dN>/`, con la fecha de
   Santiago (ver «Calendario canónico»).
3. **Instantánea, diario y métricas:**
   `bash ~/RadarRisas-backups/staging/shadow/shadow-day.sh <summary.json>`.
   Comprueba el motor y la línea base de decisiones, y deja `journal.json`
   (HYBRID y EXTENDED), `daily.json` (elegibles, revisión, bloqueo, motivos
   por fuente y por estado de la fecha, resultados y errores del lote),
   `sample.json` y la comparación con el día anterior.
4. **Decisión editorial** de la muestra (`decision` en `sample.json`), sin
   mirar las predicciones.
   - Con el revisor HTML: «Exportar decisiones (JSON)» genera
     `sample-decisions-<huella>.json` (muestra + suplemento). El comparador
     lo acepta tal cual:

     ```bash
     node scripts/shadow-mode-report.mjs compare <journal-v2.json> <sample-decisions-….json>
     ```

     El archivo no se modifica. El comparador falla cerrado si la
     instantánea no coincide con la del diario, si hay decisiones
     contradictorias o si alguna decisión no es válida.
5. **Al día siguiente:**
   `node scripts/shadow-mode-report.mjs compare <diario de ayer> <instantánea de hoy>`.

## Criterios de aceptación del período

- **Cero falsos positivos** en el modo que se proponga activar: nada que el
  motor habría publicado fue rechazado ni marcado duplicado por el editor.
- **Cobertura del lote ≥ 90 %** de compleción en los seleccionados cada día,
  sin `outcome_unknown` sin reconciliar al cierre del período.
- **Cero contradicciones de fecha u hora sin detectar:** toda discrepancia de
  la fuente aparece como `mismatch` y queda en revisión.
- **Desglose del año inferido:** cuántas habría publicado cada modo y si
  alguna fue rechazada.

## Paradas inmediatas

- Cualquier publicación o decisión automática en staging durante el período.
- Un falso positivo de identidad o de función duplicada.
- Una verificación registrada con otra identidad o sobre una observación
  ajena a la ejecución.

En esos casos, dejar de usar `shadow_mode`, conservar los artefactos y abrir
una revisión. El motor sigue apagado.

## Lo que queda fuera de este período

- Sustitución de `013` y ajuste de HYBRID y EXTENDED en el motor SQL a la
  regla del año inferido (§6.2 de `docs/fase-validacion-publicacion-automatica.md`).
  El evaluador informativo ya aplica la regla; el motor sigue siendo más
  estricto.
- La consolidada productiva, cuya paridad sigue idéntica, y cualquier
  activación en producción.
