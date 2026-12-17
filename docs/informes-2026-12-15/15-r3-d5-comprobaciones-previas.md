# R3 con D5 — comprobaciones previas (preparado; NO despachado)

Fecha y hora acordadas: **2026-12-15, 21:20 hora de Santiago (2026-12-16 00:20Z)**. Hoy 11:52 Santiago al redactar. El despacho espera su autorización explícita inmediatamente antes. Complementa `10-lista-previa-r3-d5.md` (indicadores).

## Comprobado hoy [C] (solo lectura, local/GitHub)
- `origin/codex/fase2-p0` = `28c1320` (el commit con el que corrieron R1 y R2). Contiene D5 (`source_id_transition`, doble condición: entrada + `shadow_mode` + `write_enabled` + sin C.2 + sin programador externo + actor `49701603`), entorno `staging` y `staging-verifier`, destino fijado a `stckxqupsgcaifpwpshv`.
- Sin ejecuciones en curso; las últimas de staging: R2 `49430871857` (15-12) y R1 `49187783901` (14-12), ambas `success`.
- Variables del repositorio: solo `RADARRISAS_WRITE_ENABLED=true`; `RADARRISAS_EXTERNAL_WRITE_ENABLED` ausente; Worker sin cron.
- Docker activo; scripts de D5 presentes en `~/RadarRisas-backups/staging/d5-scripts/`; `last-activation-before` aún no existe (se crea con `before`).
- **F1 aislada:** `local/f1-batch-prioritization` (`a4abee4`) y `local/fix-recentrun` no están empujadas ni integradas; R3 corre en GitHub con `28c1320`, sin ninguna de ellas. La política del lote es la actual (repite ~88 %): no mezclar su efecto con D5.

## Por hacer antes del despacho
| Hora (Santiago) | Quién | Acción |
|---|---|---|
| ~20:30 | Claude | Repetir las comprobaciones de arriba (ejecuciones en curso, variables, `origin/codex/fase2-p0`, Docker) y confirmar que no hay respaldo/ensayo en marcha |
| ~20:45 | **Propietario** (script de BD de staging, lectura) | `bash ~/RadarRisas-backups/staging/d5-scripts/d5-activation-check.sh before` — motor `MANUAL|false|{}`, allowlist 0, guardas B.3, retención 013, RPC admin rechazadas a `anon`, 0 IDs en >1 candidata; `pg_dump` completo con restauración aislada; estado de referencia. Se detiene ante cualquier fallo |
| ~21:10 | Claude | Revisar la salida (sin pegar secretos) y la línea base: candidatas por estado, vínculos por fuente, decisiones 29 / publicadas 12 |
| 21:15–21:20 | **Propietario** | Autorización explícita de R3 con los parámetros de abajo |
| 21:20 | Claude/Propietario | Despacho (solo con su autorización) |
| tras el despacho | **Propietario** | Aprobar el entorno `staging-verifier` cuando se pida; Claude lo avisa |
| ~21:56–22:15 | Propietario + Claude | `d5-activation-check.sh after "$(cat …/last-activation-before)"`, `shadow-day.sh summary.json`, `ticketealo-day1-check.mjs`, informe R3 vs R1/R2 |

## Parámetros (a confirmar con su autorización)
Rama `codex/fase2-p0`; `write_enabled=true`, `shadow_mode=true`, **`source_id_transition=true`**, `c2_synthetic_run=false`, `trigger=manual`. Solo staging. Sin push, sin producción, sin migraciones, sin Cloudflare.

## Paradas (cualquiera detiene D5)
Cambian decisiones automáticas, huella editorial de `events` o de candidatas decididas; cambia el número de aprobadas/rechazadas/duplicadas; crecen los grupos de funciones pendientes duplicadas; un ID de origen vinculado a dos candidatas; motor ≠ `MANUAL|false|{}`; allowlist > 0.

## Indicadores
Los de `10-lista-previa-r3-d5.md` §E, más: (a) vínculos de identidad por fuente (CP ≈ 57, T+ ≈ 7); (b) `identity_review_required` (esperado 1); (c) Ticketéalo sin `primary_performance_not_unique`; (d) observaciones con `source_record_id` por fuente; (e) cobertura del lote (con el sesgo conocido de la política actual).

## Reversión
No volver a usar `source_id_transition`; vínculo erróneo: `radarrisas_admin_revoke_identity_link_v1` por el propietario; último recurso: restaurar el respaldo del paso `before` (decisión aparte).
