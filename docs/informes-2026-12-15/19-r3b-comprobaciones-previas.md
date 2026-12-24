# R3b — push realizado y comprobaciones previas (NO despachado)

## Push [C] (2026-12-16 01:52Z)
- `28c1320..542e148771e921b9268a5aecbb5c4804d8831d88` → `codex/fase2-p0`, fast-forward (el commit descendía directamente de `28c1320`; 1 commit; sin force). Remoto verificado: `542e148771e921b9268a5aecbb5c4804d8831d88`.
- Condiciones previas verificadas: remoto en `28c1320`; diff de 11 archivos (+872/−147) solo R3b, pruebas y documentación; tolerancia con `RADARRISAS_SHADOW_MODE` + D5 + staging + escritura + solo candidatas + sin C.2, no activable en producción (pruebas); suite 410/410, `tsc` 0 (tras `next typegen`), `build` 0 (fuentes simuladas, Supabase ficticio local), `actionlint` con 4 avisos SC2337 preexistentes; sin ejecuciones concurrentes; sin secretos en el diff.
- **Efectos del push [C]:** solo se disparó `[staging] Descubrimiento de eventos` por el `push` de registro (run `49696531871`): **todos los jobs `skipped`** (sin pasos, secretos ni escrituras). `verify-source-staging.yml` no se disparó (su `push` solo mira su propio archivo). Los workflows de producción solo tienen `schedule`/`workflow_dispatch` y corren desde `main`, que **no cambió** (`30adf46`). Vercel: `vercel.json` desactiva los despliegues de `codex/fase2-p0` (`git.deploymentEnabled=false`) y la lista de despliegues de esa rama está **vacía**: sin despliegue de producción ni de vista previa. Sin migraciones.
- Aislamiento: F1 `a4abee4` y `recentRun` `e027e54` siguen solo locales (sin ramas remotas); Cloudflare sin ejecuciones; variables del repositorio sin cambios (`RADARRISAS_WRITE_ENABLED=true`; `EXTERNAL_WRITE` ausente).
- **Aviso:** el `codex/fase2-p0` **local** (`929c61f`, un commit de documentación que nunca se empujó) y el remoto (`542e148`) quedaron **divergidos** (1 y 1). No se empujó ni se reconcilió; hará falta una integración con su autorización (sin riesgo para R3b, que corre desde el remoto).

## Línea base de staging previa a R3b [C] (leída hoy, solo lectura; igual a la de `after` de R3)
Motor `MANUAL|false|{}`, allowlist 0, B.3 `O`/`O`, decisiones 29/12, aprobadas/pendientes/rechazadas 37/316/3, vínculos 90 (Comedy Pass 83, Ticketplus 7), 43 eventos, 859 observaciones, huellas de `events` (`98c9c5b1…`) y decididas (`8287e609…`) = las de R3.

## Para despachar R3b
1. **Propietario:** `bash ~/RadarRisas-backups/staging/d5-scripts/d5-activation-check.sh before` (respaldo completo, restauración aislada y estado previo; el script ya espera `hold013|false`).
2. **Claude, justo antes:** commit remoto = `542e148…`, sin ejecuciones concurrentes, variables y línea base de arriba sin cambios.
3. **Autorización explícita inmediata** y despacho de **R3b**: `codex/fase2-p0`, `write_enabled=true`, `shadow_mode=true`, `source_id_transition=true`, `c2_synthetic_run=false`, `trigger=manual`; aprobación de `staging-verifier` por el propietario.
4. **Esperado:** ingesta con 173 procesados y las 2 retenidas (Exageraldo y Mr. Feromonas, 15-01-2027) → «completada con advertencias» (salida 0, `::warning::`); 0 vínculos y candidatas nuevas (salvo descubrimientos genuinos); pasos de observaciones y `shadow-verify` ejecutados por primera vez; observaciones de las 2 retenidas con estado `retained_identity`; decisiones 29/12; huellas editoriales iguales; D5 sin paradas.
5. **Paradas:** cambian decisiones, huellas, aprobadas/rechazadas; ID de origen en >1 candidata; salida 1, 2 o 3 del paso de ingesta (se investiga antes de nada más); más de 10 retenciones o motivos distintos de `ambiguous_legacy_candidates`.
6. **Después:** `after`, `shadow-day.sh`, comparación R1/R2/R3/R3b (D5, nuevas detecciones, sesgo del lote).

Los 4 avisos SC2337 (paso de Healthchecks) quedan como mejora independiente: no se corrigen ahora.
