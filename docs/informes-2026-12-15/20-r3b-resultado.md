# R3b — resultado (staging, modo sombra + D5)

Run `49697994792` (https://github.com/SebaFloresFuentes/risas-rm/actions/runs/49697994792), commit `542e148`, despacho 23:02 Santiago (02:02Z) con los parámetros de R3 (`write_enabled=true`, `shadow_mode=true`, `source_id_transition=true`, `c2_synthetic_run=false`, `trigger=manual`). **Los 4 jobs terminaron en éxito** (C.2 sintética `skipped`, como corresponde). `staging-verifier` aprobado por el propietario. Artefactos en `~/RadarRisas-backups/staging/shadow/2026-12-16-r3b/` (0700).

## Ingesta [C] (`supabase-sync-result.json`)
- `outcome: ok_with_warnings`, `maxRetentions: 10`, planificados 174, completados **172**, errores 0, **retenidos 2**, violaciones 0, sin parada.
- Retenidos: Comedy Pass `1198088` (Exageraldo) y `1202948` (Mr. Feromonas), ambos `ambiguous_legacy_candidates` (motivo igual al diagnosticado en R3).
- 172 y no 173: el plan tuvo 174 registros y no 175 (la cartelera cambió entre ejecuciones); no es un error.

## Observaciones [C]
- Primera vez que corren los pasos posteriores a la ingesta: 237 observaciones construidas, registradas y asociadas (`complete=true`, 0 errores): `inserted` 83, `unmatched` 131, `review_required` 21, **`retained_identity` 2** (las observaciones de las 2 retenidas se excluyeron de la asociación; `candidateId=null`).
- Base: observaciones 859 → **1096** (+237, todas de esta ejecución).

## Verificación independiente (`shadow-verify`) [C]
25 seleccionados de 83 pares, 25 completados, **24 verificados, 0 discrepancias, 1 no disponible**, tasa de completitud 100 %, verificada 96 %. Omitidos: 3 por función iniciada/pasada, 9 por límite por fuente, 46 por límite del lote. Es evidencia informativa; no autoriza publicar.

## Estado de staging tras R3b [C] (lectura de solo lectura, antes de `after`)
- Motor `MANUAL|false|{}`; decisiones **29/12** (sin cambios); aprobadas/pendientes/rechazadas **37/316/3** (sin cambios); vínculos **90/90** (0 nuevos); eventos 43; ninguna candidata nueva para las 2 retenidas (0).
- Candidatas con el mismo `source_record_id` repetido: 2 (Palermo `cpodupft…` y `wbz8gd38…`, ambas `pending`, funciones de horario distinto, creadas el 08/14-12 y 15-12, **antes de R3**): preexistentes, no producto de R3b; revisión editorial.
- Pendiente: `after` (huellas editoriales, 0 violaciones D5) y `shadow-day.sh`.

## Conclusión provisional
La clasificación funciona como se diseñó: las 2 retenciones preventivas son advertencias visibles y no detienen el ciclo, la asociación las excluye, los pasos posteriores y la verificación independiente se ejecutan y no cambió nada editorial en la base. R3 original se conserva como evidencia histórica.

## `after` independiente [C]
`d5-activation-check.sh after` (propietario, 23:16 Santiago) contra la evidencia `before` `d5-activation-before-20261215-225520`: **«D5 sin desviaciones de seguridad»**; pendientes 316 → 316. Evidencia: `~/RadarRisas-backups/staging/d5-activation-after-20261215-231628`.
