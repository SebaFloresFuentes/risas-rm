# Lista de comprobaciones previas a R3 con D5 (solo staging; NO despachado)

R3 = tercer ciclo del modo sombra, el primero con `source_id_transition=true`. Staging `stckxqupsgcaifpwpshv`. Cada paso remoto con autorización específica del propietario.

## A. Antes del despacho
1. [ ] Autorización específica y escrita de R3 con D5 (parámetros abajo).
2. [ ] Ningún R3 despachado antes; sin ejecuciones de staging en curso (`gh run list --workflow staging-discover-events.yml`).
3. [ ] Rama `codex/fase2-p0`; el remoto está en `28c1320` (contiene D5 y el verificador de Ticketéalo); los commits locales posteriores no se empujan y no afectan R3. `git diff 28c1320 origin/codex/fase2-p0` vacío.
4. [ ] Producción intacta: `RADARRISAS_WRITE_ENABLED=true` y sin otras variables; `RADARRISAS_EXTERNAL_WRITE_ENABLED` ausente; Worker sin cron.
5. [ ] `bash ~/RadarRisas-backups/staging/d5-scripts/d5-activation-check.sh before`: motor `MANUAL|false|{}`, allowlist 0, guardas B.3 habilitadas, retención de 013, RPC administrativas rechazadas para `anon`, 0 IDs de origen vinculados a >1 candidata; respaldo `pg_dump` 0700 con sha256 y restauración aislada con huella idéntica. Docker activo.
6. [ ] Hora: el propietario fija la ventana (referencia 21:20 Santiago); fuera de los minutos :13/:17/:41 UTC no es necesario (staging), pero no solapar con respaldo ni ensayo de Cloudflare.
7. [ ] Línea base D5 anotada (candidatas por estado, vínculos por fuente, grupos duplicados, decisiones 29 / publicadas 12).

## B. Parámetros del despacho (staging-discover-events)
`write_enabled=true`, `shadow_mode=true`, **`source_id_transition=true`**, `c2_synthetic_run=false`, `trigger=manual`; actor propietario (`49701603`). Anotar ID de ejecución, hora y commit. Aprobación `staging-verifier` por el propietario.

## C. Después (solo lectura)
`d5-activation-check.sh after "$(cat …/last-activation-before)"` y `shadow-day.sh summary.json`; `ticketealo-day1-check.mjs`; informe comparativo `compare.mjs`.

## D. Paradas inmediatas
Cambian las decisiones automáticas o la huella editorial de `events`/candidatas decididas; cambia el número de aprobadas/rechazadas/duplicadas; crecen los grupos de funciones pendientes duplicadas; un ID de origen vinculado a dos candidatas; motor ≠ `MANUAL|false|{}`; allowlist > 0.

## E. Indicadores a comparar (R1 → R2 → R3)
| Indicador | R1 | R2 | R3 (D5) |
|---|---|---|---|
| Sync (leídas/errores/candidatas nuevas) | 162/0/62 | 167/0/10 | |
| Pendientes reales | 269 | 279 | |
| Pares verificables / seleccionados / verified / mismatch / unavailable | 25 verified | 74 pares, 25 verified | |
| Omitidas: pasadas / `source_limit` / `batch_limit` | 3 / 11 / 38 | 1 / 10 / 38 | |
| Solape de verificadas con el ciclo previo | — | 22/25 (88 %) | |
| Nuevas por fuente | CP 24, CSM 20, Pal 14, Tk 4, T+ 0, PT 0 | CP 7, Pal 3 | |
| HYBRID = EXTENDED: publicaría / revisión / bloqueadas | 2 / 161 / 106 | 1 de 171 futuras (0,58 %) | |
| Duplicados: `possible_match` / `shared_url` / `review_required` | 34 / 8 / 20 | 8 / 0 / 2 | |
| Observaciones sin `source_record_id` (CP, PT, T+) | 144 | 144 | **esperado ↓ (CP y T+ con ID)** |
| Resultados de asociación: `existing` / `inserted` / `review_required` / `unmatched` | | 74 asoc. / 144 / 6 | |
| Ticketéalo, 5 fichas día 0 | 3 verified, 2 no reevaluadas | igual | igual o mejor |
| Motor / allowlist / decisiones / publicadas | MANUAL, off, 0, 29, 12 | igual | **igual (obligatorio)** |

Indicadores nuevos de D5: vínculos de identidad creados por fuente (CP ≈ 57, T+ ≈ 7); `identity_review_required` (esperado 1: Chiqui Aguayo 17-12); candidatas sin ID (≈ 6 CP); IDs ligados a dos candidatas (esperado 0); duplicados de función con fecha (esperado 0); Ticketéalo sin `primary_performance_not_unique`.

## F. Criterio de éxito de R3
Ningún falso positivo de identidad, ninguna función fechada duplicada, ninguna paradas D, decisiones y publicadas idénticas a la línea base. Confusores: la política actual del lote repite el 88 % de las verificadas; la comparación de cobertura R2→R3 debe leerse con ese sesgo (F1 aún no está integrada).

## G. Reversión
No volver a usar `source_id_transition`; vínculo erróneo: `radarrisas_admin_revoke_identity_link_v1` por el propietario; último recurso: restaurar el respaldo del paso A5 (decisión aparte). El código queda inactivo sin la bandera.
