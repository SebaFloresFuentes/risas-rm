# Clasificación de resultados de la ingesta (R3b)

Solo staging, **modo sombra** (`RADARRISAS_SHADOW_MODE=true`, fijado únicamente por el paso de ingesta en modo sombra) y D5, con escritura habilitada, solo candidatas y sin C.2. Fuera de ese modo el comportamiento y la forma del informe son los de antes (toda retención es un error; una violación no detiene el bucle; salida 1); producción no cambia. Las paradas por violación, motivo desconocido o exceso de retenciones también existen solo en el modo nuevo.

| Clase | Qué es | Efecto |
|---|---|---|
| processed | La RPC completó (existente, vinculada, insertada) | continúa |
| retained | `identity_review_required` con motivo **devuelto por la RPC** y en la lista blanca | no escribe nada; queda en `retained[]` con motivo, origen, ID, fecha y hora; la ejecución termina «completada con advertencias» (salida 0, `::warning::` y resumen) |
| error | fallo técnico, `conflict`, `conflict_review`, `history_review_required`, motivo ausente | salida 1; el resto de registros continúa |
| violation | HTTP 401/403, código PG `42501` (guardas) o `55000` (bloqueo de emergencia), o mensaje de no autorización/rol/destino | detiene de inmediato; salida 2. `22023` (parámetro inválido) y `23505` son errores técnicos: las guardas de seguridad levantan `42501`; un `22023` termina en salida 1 y bloquea los pasos posteriores |

Paradas adicionales: retención con motivo desconocido, vacío o ausente → salida 3 (se detiene de inmediato; nunca se deduce el motivo); más de 10 retenciones (techo `RADARRISAS_MAX_IDENTITY_RETENTIONS`, que solo puede bajarse) → salida 1.

Lista blanca (coincide con `202612070002`, comprobada por una prueba): `ambiguous_legacy_candidates`, `different_source_identity`, `provider_mismatch`, `partial_legacy_match`, `candidate_already_linked`, `revoked_link`.

`supabase-sync-result.json` se escribe siempre (también tras una parada) con `outcome`, `retained`, `violations` y `halted`. Los pasos de observaciones y `shadow-verify` conservan su condición normal (solo tras éxito); los artefactos se guardan con `always()`.

**Observaciones:** una retenida no tiene candidata, así que el resolutor de la base responde `unmatched`; además `associate-evidence-staging.mjs` omite explícitamente las observaciones cuya clave `origin|performance` esté en `retained[]` (estado `retained_identity`).

**Hueco de trazabilidad conocido (no se corrige aquí):** los 51 vínculos creados en R3 tienen `run_id` nulo (la v2 lo toma del candidato y el plan no lo envía). No se modifican vínculos históricos ni se amplía esta corrección; la trazabilidad por ejecución de los vínculos nuevos requiere un cambio aparte.
