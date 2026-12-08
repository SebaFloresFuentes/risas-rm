# Modo sombra: período de observación de 7 días (preparado, no iniciado)

Objetivo: medir con datos reales de staging qué habría hecho la publicación
automática (HYBRID y EXTENDED), sin publicar nada, antes de decidir su
activación en producción. Estado del motor durante todo el período: MANUAL,
apagado y sin fuentes.

## Piezas [C local, 2026-12-07]

| Pieza | Archivo | Estado |
|---|---|---|
| Lote de verificación independiente | `scripts/verify-independent-batch-staging.mjs`, `scripts/lib/independent-batch.mjs` | 12 pruebas; sin ejecutar en remoto |
| Job `shadow-verify` y entrada `shadow_mode` | `.github/workflows/staging-discover-events.yml` | Sin push; requiere autorización |
| Instantánea y diario de predicciones | `scripts/shadow-mode-report.mjs`, `~/RadarRisas-backups/staging/shadow/shadow-day.sh` | Ensayado (194 pendientes, 0 publicables) |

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

## Preparación (cada paso con autorización expresa)

1. **Push** de `codex/fase2-p0` con el lote, el job y sus pruebas.
2. **Comprobar en staging:**
   - motor `MANUAL|false|{}`;
   - allowlist vacía;
   - `RADARRISAS_WRITE_ENABLED` de producción sin cambios.
3. **Primer despacho** de `staging-discover-events.yml` por el propietario,
   con `write_enabled=true` y `shadow_mode=true`. Esto levanta el bloqueo
   solo para registrar y asociar observaciones reales en staging; la
   ingesta de cartelera sigue en simulación.
4. **Revisar el resultado:**
   - el artefacto `risas-rm-shadow-verifier-*`: `summary.json` y una muestra
     de evidencias;
   - en staging: observaciones, candidatas `pending` nuevas y verificaciones
     registradas;
   - ninguna publicación ni decisión automática.

## Ciclo diario (días 1–7)

1. **Despacho diario** de `staging-discover-events.yml` con `write_enabled` y
   `shadow_mode`. Lo hace el propietario, o el programador externo cuando se
   autorice escribir en staging; hoy el bot solo ensaya.
2. **Conservar** `summary.json` del lote (`gh run download`) en
   `~/RadarRisas-backups/staging/shadow/<fecha>/`.
3. **Instantánea y diario:** `bash ~/RadarRisas-backups/staging/shadow/shadow-day.sh`.
   Comprueba el motor y deja `journal.json` con lo que HYBRID y EXTENDED
   habrían decidido.
4. **Decisión editorial normal** de las candidatas pendientes, en el panel y
   sin mirar las predicciones.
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
