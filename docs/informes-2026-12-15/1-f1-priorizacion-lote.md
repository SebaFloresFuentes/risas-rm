# Informe 1 — F1: priorización del lote (solo local)

Rama `local/f1-batch-prioritization`, worktree `../risas-rm-f1-batch` (base `929c61f`, sin commit, sin push). Los cambios existentes de `codex/fase2-p0` no se tocaron.

## Qué se hizo [C]
- `scripts/lib/batch-prioritization.mjs` (nuevo, funciones puras, sin red ni archivos ni Supabase). Reutiliza `selectBatch` para todos los filtros de seguridad y solo decide el orden.
- Orden: nunca verificadas → evidencia modificada o versión nueva del verificador → verificación vencida (>24 h) → reintento controlado (no disponible; espera 6 h, 12 h, 24 h, tope 48 h; máximo 4 intentos).
- Reparto por turnos entre fuentes dentro de cada nivel. Límites intactos: 25 por lote, 10 por fuente.
- Estado corrupto, opciones inválidas o historial ilegible: vuelve a la política actual (`policy: fallback_start_time`), sin excepción.
- `applyOutcomes` es pura e idempotente (por `verificationRunId`).
- No se modificó `independent-batch.mjs`, el ejecutor, los workflows ni las reglas de elegibilidad.

## Pruebas [C]
- `scripts/tests/batch-prioritization.test.mjs`: 16 pruebas (límites, orden por nivel, equidad, determinismo, filtros previos, 11 formas de estado corrupto, reintentos, idempotencia, reanudación, cobertura, ausencia de rutas de red/escritura).
- Suite completa en el worktree: 398/398 (con `node_modules` enlazado por symlink local, no versionado). ESLint sin avisos en los archivos nuevos.
- Simulación con los pares reales de R2 (74): política actual 25/73 → 25/58 sin avanzar; priorizada 25 → 47 → 60 → 65/65 (100% en el ciclo 4), luego usa el lote para renovar vencidas.

## Riesgos y límites
- La simulación usa solo 3 fuentes (los pares de R2); no demuestra el reparto con Comedy Pass/Ticketplus/PuntoTicket, que hoy no se asocian (sin `source_record_id`).
- `runBatch` no devuelve `verificationRunId` en sus resultados; para conectar el historial hará falta un cambio aditivo (F3).
- El historial persistente en Supabase (RPC de lectura + migración) sigue sin diseñar en código; solo F3.
- No integrado en el ejecutor: ningún ciclo oficial cambia.

## Decisiones pendientes
- ¿Autoriza un commit local en la rama (sin push) para preservar el trabajo?
