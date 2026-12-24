# R3: registros retenidos, diagnóstico del workflow y diseño de R3b (SOLO DISEÑO)

Sin cambios de código, commits, push, deploy, migraciones ni escrituras. Solo lecturas de staging y del artefacto de R3 (`~/RadarRisas-backups/staging/shadow/2026-12-16-r3/`). Etiquetas: [C] comprobado hoy; [D] derivado reproduciendo el predicado de la RPC.

## 1. Los dos registros retenidos
| | Registro A | Registro B |
|---|---|---|
| Comediante / espectáculo | Exageraldo / «Celebrando 10 Años De Comedia» | Mr. Feromonas / sin nombre de espectáculo («Chistes del Pi… stand up para parejas» en el título original) |
| Fecha, hora | 15-01-2027 20:00 | 15-01-2027 22:00 |
| Recinto, comuna | Club San Miguel, El Llano Subercaseaux 3597, San Miguel | Ídem |
| Origen / ID | Comedy Pass `1198088` | Comedy Pass `1202948` |
| URL oficial | comedypass.online/tienda/exageraldo-celebrando-10-anos-de-comedia-15-de-enero-2000-hrs-club-de-san-miguel | comedypass.online/tienda/chistes-del-pi-stand-up-para-parejas-mr-feromonas-15-de-enero-2200-hrs-club-de-san-miguel |
| Clave de función (`performance:v1`) | `1e8f0a5b…cf21b7` | `1665a3ee…abdf1ff6ec` |
| Candidatas existentes en conflicto | `86b0f53a` (Comedy Pass, 27-11, sin venue/show/ID, pendiente) y `2ed477e1` (provider «Club San Miguel», 14-12, ID `6b1c976e…`, pendiente) | `11a110eb` (CP, 27-11, sin ID, pendiente) y `0e97ca54` (Club San Miguel, 14-12, ID `6b1c9725…`, pendiente) |

**Motivo exacto [D]:** `ambiguous_legacy_candidates`. La RPC v2 busca candidatas heredadas por clave exacta (1 coincide: la CP del 27-11) y por URL+fecha+hora (2 coinciden: la CP y la de Club San Miguel, que usa la misma URL de Comedy Pass). La unión tiene 2 → retiene sin escribir (`cardinality(v_all) > 1`). El script solo guardó el estado («retuvo el registro: identity_review_required»), no el motivo; el motivo se deduce de reproducir las consultas de la RPC en solo lectura. Es el defecto de trazabilidad nº 1.

**¿Duplicado real?** Probable duplicado entre fuentes (mismo comediante, fecha, hora, recinto y URL en Comedy Pass y Club San Miguel), pero evidencia aún solo documental: no se confirma ni se fusiona (regla AGENTS: nunca fusión automática; URL compartida sola no prueba identidad). **Retención correcta según D5:** sí; la regla es conservadora y el resultado, esperado: ninguna candidata se vinculó, nada se escribió.

**¿Es el caso Chiqui Aguayo 17-12? No.** El registro de Chiqui Aguayo (17-12, Palermo 19:30) no se retuvo: la ficha de Comedy Pass no trae ID de origen → `existing_observation`; la Palermo, `existing_candidate`. Además hay dos candidatas Palermo para esa función (7deb8fab, 935cbc80) ya contadas en los 15 grupos duplicados. Los 2 retenidos de R3 son nuevos (no previstos).

## 2. Diagnóstico del workflow
- **Punto exacto [C]:** `scripts/apply-supabase-sync.mjs`, `execute()`, líneas 43‑46: si `result.status ∈ {conflict, conflict_review, history_review_required, identity_review_required}` lanza `Error('La RPC retuvo el registro: …')` (se pierde `result.reason`), que el `catch` guarda en `errors`; al final (`process.exitCode = 1` si `errors.length > 0`, línea 166‑168). El paso del workflow «Ingestar candidatas reales pendientes (modo sombra)» falla → pasos 15‑18 (construir/registrar/asociar observaciones) quedan **omitidos** (no llevan `always()`), y `shadow-verify` se omite (`needs: discover`).
- **Persistencia [C]:** el bucle continúa tras cada error; cada RPC es su propia transacción e idempotente. Los 173 completados: 71 `same_source_record` (existentes), 51 `linked_now`, 29 `linked`, 9 `existing_observation`, 1 `existing_review`, 12 `inserted` (6 `review_required`, 5 `possible_match`, 1 `reused_url`). Los 2 retenidos no escribieron nada. Huellas de `events` y candidatas decididas idénticas. **Sin inconsistencia de datos**; la inconsistencia real es operativa: no se registraron observaciones ni se verificó nada en R3 (ciclo incompleto).
- **Ticketplus sin vínculos nuevos [C]:** los vínculos solo se crean para candidatas *heredadas* sin identidad (`linked_now`). De las 39 candidatas Ticketplus, 7 tienen vínculo (los de la transición original) y 25 ya llevan el ID en columnas propias; la candidata nueva de R3 (`reused_url`, 13‑01‑2027) entró con identidad de origen directa, sin vínculo. No hay heredadas Ticketplus pendientes de vincular (no analicé las 7 restantes: aprobadas/históricas sin ID).
- **51 vínculos nuevos de Comedy Pass [C]:** todos `matched_by=legacy_key_and_url`, 0 duplicados de ID, 0 desajustes de fecha u hora respecto de la candidata, clave heredada = `discovery_key`, todas pendientes, ninguno de otro proveedor. Cumplen la regla de D5 (clave exacta **y** URL+fecha+hora coinciden en una única candidata). Observaciones: `run_id` es nulo en los 51 vínculos (trazabilidad por ejecución ausente); 48 CP pendientes siguen sin identidad (heredadas que la fuente ya no lista o sin ID).

## 3. Propuesta de corrección (no implementada)
Clasificar cada resultado del sync en cuatro clases excluyentes, con salida y artefacto propios:
1. **processed:** completado (incluye `existing_*`, `linked*`, `inserted`).
2. **retained (retención preventiva):** `identity_review_required` con motivo en una lista blanca (`ambiguous_legacy_candidates`, `different_source_identity`, `provider_mismatch`, `partial_legacy_match`, `candidate_already_linked`, `revoked_link`), más `history_review_required`/`conflict*` solo donde hoy ya se tratan como retención. Se registra `{key, reason, source_namespace, source_record_id, date, time, candidate_ids en conflicto}` en `supabase-sync-result.json` (`retained[]`) y en el resumen del job (solo conteos y motivos, sin datos personales). No escribe nada en la base (hoy tampoco).
3. **errors (técnicos):** excepciones, HTTP/red, formato inválido, motivo desconocido → `exitCode=1` como hoy.
4. **violations (seguridad):** `42501`, `22023` (identidad inválida), proyecto distinto, PT409, cualquier RPC rechazada por permisos → `exitCode=2` y parada inmediata del bucle.

Reglas de salida (en modo sombra + D5, activado por una variable que solo fija el workflow de staging; por defecto el comportamiento actual, es decir, producción no cambia):
- `exit 0` si solo hay processed + retained **y** `retained ≤ RADARRISAS_MAX_IDENTITY_RETENTIONS` (propuesta: 10, ~5 % del lote) **y** todas con motivo de la lista blanca; si no, `exit 1` («retención excesiva»: condición de parada de D5).
- Los pasos 15‑18 y `shadow-verify` se ejecutan cuando el paso termina en 0 (o con `if: steps.ingest.outputs.class != 'error'`): ninguna omisión por una retención.
- **Aislamiento de las retenidas:** no existe candidata a verificar ni publicar (no se escribió nada); la observación de ese ID resuelve `unmatched` (sin candidata pendiente vinculada) y nunca autoriza publicación. Se añade a `record-source-evidence-staging.mjs` una lectura opcional de `retained[]` para marcar esas observaciones como `identity_review_pending` (sin cambiar permisos del verificador).
- **Trazabilidad:** artefacto 14 días + `STATUS.md` + (propuesta separada) tabla append-only `identity_review_queue` por migración de borrador en `supabase/drafts/` (clave, motivo, candidatas, primera/última detección, resolución con evidencia y autor), integrable con el diseño de excepciones persistentes (informe 13). Hasta entonces, no se promete.
- No se toca B.3, el modo sombra, el motor (MANUAL), ni la RPC (la retención sigue siendo del servidor).

**Casos de prueba (Node, sin red, a añadir en `scripts/tests/apply-supabase-sync.test.mjs`):** (1) solo retained con motivo permitido → exit 0 y `retained[]` con motivo; (2) retención con motivo desconocido → exit 1; (3) excedido el máximo → exit 1; (4) error HTTP/500/red → exit 1 aunque haya retenciones; (5) `42501` → exit 2 y bucle detenido; (6) sin variable de modo sombra → `identity_review_required` sigue siendo exit 1 (paridad con hoy/producción); (7) `conflict`/`history_review_required` sin cambio; (8) los 173 procesados se persisten y el reintento es idempotente; (9) el resultado nunca incluye secretos; (10) prueba de workflow: los pasos 15‑18 y `shadow-verify` dependen del resultado clasificado, no de `always()`; (11) `workflow-separation.test.mjs` sigue pasando (ni cron ni disparadores nuevos); (12) la observación de un registro retenido no puede producir elegibilidad de publicación.

**¿Solo modo sombra o también el motor productivo?** Solo modo sombra/D5 ahora. La clasificación (retained/error/violation) conviene que sea la base del motor productivo, pero la tolerancia de salida debe decidirse con su propia validación: en el motor productivo toda retención debe seguir **bloqueando la publicación** y aparecer en la cola de revisión persistente; una retención no puede convertirse en éxito silencioso. Se decide al diseñar el motor definitivo.

**Alternativa de fondo (separada, requiere decisión y migración de borrador en staging):** refinar la RPC v2 para que una candidata que ya tiene identidad de otro origen (`source_namespace` no nulo) no cuente como heredada en la búsqueda por URL; así A y B se vincularían a su candidata CP del 27‑11 y las de Club San Miguel quedarían como posibles duplicados para revisión editorial. Cambia el semántico de D5: no se propone aplicarlo ahora; sin ese cambio, A y B permanecen retenidos (correcto y estable).

## 4. Procedimiento para R3b
R3 original se conserva como evidencia (`2026-12-16-r3/`, run 49682355140); ni se restaura staging ni se borran los 51 vínculos ni las 12 candidatas.
1. **Autorización de implementación** (pendiente): cambio mínimo en `apply-supabase-sync.mjs`, workflow de staging y pruebas; commit local en rama aparte. **El workflow corre desde la rama remota**: R3b exige un push a `codex/fase2-p0` (o rama equivalente) y cambia el commit esperado (≠ `28c1320`). Todo ello con autorización expresa, más validación mínima (`npm test`, lint, tsc, build, actionlint, `workflow-separation`) y `check-production-promotion`.
2. **Antes:** `d5-activation-check.sh before` (línea base = estado post‑R3: 37/316/3, 90 vínculos [CP 83, T+ 7], 29/12, 15 duplicados, huellas post‑R3, `hold013=false`), respaldo y restauración aislada; confirmar sin ejecuciones concurrentes, commit remoto esperado y variables.
3. **Despacho** (autorización inmediata): mismos parámetros que R3 (`source_id_transition=true`), identificado como **R3b**; aprobación de `staging-verifier`.
4. **Esperado:** ingesta 173 processed + 2 retained (A y B), exit 0; 0 vínculos nuevos (los 90 se resuelven como `linked`/`same_source_record`); pendientes +0 (salvo descubrimientos genuinos nuevos); observaciones registradas por primera vez; `shadow-verify` ejecuta el lote (con el sesgo de la política actual); decisiones 29/12; huellas editoriales iguales; paradas D5 sin cambios.
5. **Después:** `after`, `shadow-day.sh`, comparación R1/R2/R3/R3b separando efecto D5 (vínculos), nuevas detecciones y sesgo del lote; documentar los 2 retenidos y su resolución editorial pendiente (probable duplicado Comedy Pass ↔ Club San Miguel).
6. **Reversión:** no repetir `source_id_transition`; vínculo erróneo: `radarrisas_admin_revoke_identity_link_v1` por el propietario; restauración del respaldo `before` como último recurso (decisión aparte).

## 5. Pendiente de decisión
(a) Autorizar la implementación de la clasificación de resultados (§3) y el push necesario para R3b; (b) umbral máximo de retenciones (propuesta 10); (c) si se explora la refinación de la RPC v2 o se mantiene la retención de A/B hasta revisión editorial; (d) tabla persistente `identity_review_queue` (diseño aparte).
