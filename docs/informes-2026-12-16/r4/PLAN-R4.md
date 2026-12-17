# R4 — plan exacto (PREPARADO, NO DESPACHADO). Staging `stckxqupsgcaifpwpshv`. Ejecución prevista: 16-12-2026 21:20 (Santiago) = 17-12 00:20Z

## Configuración (idéntica a R3b salvo que se indique)
Rama `codex/fase2-p0`; **commit remoto 542e148** (`git ls-remote origin codex/fase2-p0` → `542e148771e9…` [C, 16-12]); `write_enabled=true`; `shadow_mode=true`; `source_id_transition=true`; `c2_synthetic_run=false`; `trigger=manual`; slot vacío. No se integra `b9c31ed` ni otras ramas (el borrador de E1 vive en la base, no en el código remoto).
**Compatibilidad 542e148 ↔ E1 [C/I]:** (a) [C] el commit exacto 542e148 (R3b) se ejecutó localmente (`applySync` real vía `R3B_DIR`) contra la base con la sincronización + E0.2 en E0.1 y en los ensayos (37/37, 204/204): mismas RPC (`radarrisas_ingest_source_candidate_v2/v3`, `record/resolve_event_evidence`), clasificación `shared_url → same_source_record`, sin errores; (b) [C] el flujo solo invoca RPC y no consulta `schema_migrations`, columnas nuevas ni la tabla de sincronizaciones; (c) [C] los controles de seguridad existentes (`d5-activation-check.sh after`, `shadow-day.sh`) comparan decisiones, eventos, estados y campos editoriales, no columnas de identidad: no rechazan los cambios legítimos de E1; (d) [C] simulación sobre la restauración del respaldo (asociación real de la última ejecución + vínculo nuevo legítimo): `r4-compare.mjs` sin criterios de detención. Incompatibilidad técnica demostrada: ninguna.

## Antes (T-30 a T-0; ~20:50–21:15)
1. Propietario: confirmar sin flujos `[staging]` en curso/cola y que `git ls-remote origin codex/fase2-p0` = `542e148…`.
2. Claude (solo lectura, MCP): ejecutar `r4/r4-controls.sql` → guardar `r4/pre-r4.txt` y comparar con `baseline-pre-r4.txt` (tomado el 16-12 tras E1): deben ser idénticos salvo el reloj (identidad/elegibilidad se evalúan con `now()`). Si difieren por una escritura no explicada: NO despachar.
3. Propietario (opcional pero recomendado): `bash ~/RadarRisas-backups/staging/shadow/shadow-day.sh` (instantánea oficial previa; para la comparación con R1–R3b). El respaldo `d5-activation-before-20261216-122523` es la referencia de `after` (E1 no cambia los campos que esa comprobación compara).
4. El propietario aprueba los entornos de GitHub (`staging`, `staging-verifier`) cuando el flujo los solicite.

## Despacho (solo con autorización expresa del propietario, a las 21:20)
```bash
gh workflow run staging-discover-events.yml --repo SebaFloresFuentes/risas-rm --ref codex/fase2-p0 \
  -f write_enabled=true -f shadow_mode=true -f source_id_transition=true -f c2_synthetic_run=false -f trigger=manual
gh run list --repo SebaFloresFuentes/risas-rm --workflow staging-discover-events.yml --limit 1
```
Los trabajos `discover` y `shadow-verify` solo se ejecutan con el actor del propietario y sin programador externo.

## Después (T+ al terminar `discover` y `shadow-verify`)
1. `gh run view <id>`; descargar los artefactos `risas-rm-discovery-<n>` y `risas-rm-shadow-verifier-<n>-1` (14 días) a `~/RadarRisas-backups/staging/shadow/2026-12-17-r4/` (0700).
2. Claude (solo lectura): `r4-controls.sql` → `post-r4.txt`; `node docs/informes-2026-12-16/r4/r4-compare.mjs baseline-pre-r4.txt post-r4.txt`.
3. Propietario: `bash ~/RadarRisas-backups/staging/d5-scripts/d5-activation-check.sh after ~/RadarRisas-backups/staging/d5-activation-before-20261216-122523` y `bash ~/RadarRisas-backups/staging/shadow/shadow-day.sh <summary-lote.json>`.
4. Claude: extraer del artefacto de ingesta: retenciones preventivas y motivos (`ambiguous_legacy_candidates`), `inserted/existing/unmatched/review_required` del resolutor, errores; buscar en los registros de Postgres (MCP `query_logs`) `REVOCACION_BLOQUEADA`/`ASOCIACION_BLOQUEADA` (esperado 0 salvo intento humano); preparar informe 08 con la tabla R1/R2/R3/R3b/R4.

## Métricas (qué mide cada clave de `r4-controls.sql`)
Candidatas nuevas (`b_candidates_new_since_t0`), vínculos nuevos (`b_links_*`), identidades sincronizadas automáticamente por disparador (`b_syncs_new_since_t0_trigger`; esperado = vínculos nuevos de pendientes), observaciones asociadas/sin asociar (`c_*`; `unmatched` exacto en el artefacto), clasificaciones `source_record/ambiguous/unknown` (`d_*`, universo total y futuras), retenciones (artefacto), cobertura de verificaciones (`e_*`), elegibilidad HYBRID/EXTENDED sobre el universo y sobre funciones futuras (`f_*`), categorías de fecha confirmada/inferida/desconocida (`g_*`), duplicados (`h_*`), revocaciones bloqueadas (logs), decisiones/publicaciones/eventos/huellas (`a_*`, `i_*`). **Nota**: `f_*` es un proxy SQL (evaluador del servidor, `now()`), distinto del diario oficial `shadow-day.sh` (evaluador JS, solo candidatas reales): usar el oficial para comparar con R1–R3b y el proxy solo antes/después. Línea base proxy: elegibles 5 (HYBRID = EXTENDED), en revisión 184, bloqueadas 127; `source_record` 12 de 316.

## Criterios de aceptación
Motor `MANUAL|false|{}` sin cambio de revisión; 0 decisiones/publicaciones/eventos nuevos; 0 asociaciones cruzadas; 0 identidades duplicadas; 0 evidencias huérfanas; 0 identidades revocadas aceptadas; huellas de eventos y decididas (con y sin identidad), B.3 y guardias de E1 sin cambio; retenciones R3 (`1198088`, `1202948`) como «completada con advertencias» y sin candidata/vínculo/evidencia para ellas; todo vínculo nuevo de una pendiente sincronizado en la misma transacción (`b_active_links_pending_unsynced = 0`); ejecución compatible con R3b (éxito, salida 0, máx. 10 retenciones). Se compara con R1, R2, R3 y R3b; las 80 asociaciones y las 31 mejoras son **estimaciones**, no objetivos (R3b: 83 asociadas, 154 sin asociar).

## Criterios de detención (cualquiera detiene R4 y se informa; no se reintenta sin análisis)
1. Antes: preflight/controles distintos de la línea base sin explicación; flujos de staging en curso; HEAD remoto ≠ 542e148.
2. Durante: error de ingesta con salida ≠ 0 o más de 10 retenciones; retención con motivo distinto de `ambiguous_legacy_candidates`; fallo de `shadow-verify`; cualquier aviso de credenciales/OAuth.
3. Después (`r4-compare.mjs` sale 1 o `d5-activation-check.sh after` sale 1 o `shadow-day.sh` sale 1): motor distinto, decisiones/eventos nuevos, estados `approved/rejected` cambiados, huellas de eventos/decididas cambiadas, B.3 o guardias E1 alteradas, cualquier asociación cruzada, huérfana, identidad duplicada o revocada vigente, vínculos revocados, `h_dup_pending_performance` mayor que 15.
Acciones ante detención: no aprobar ni despachar nada más; `RADARRISAS_WRITE_ENABLED` de producción no se toca; reversión de E1 solo por decisión del propietario (`e1-rollback.sh`).
