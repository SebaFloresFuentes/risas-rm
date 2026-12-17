# Informe 01 (2026-12-16) — Diagnóstico de la asociación de evidencias D5

Solo lectura. Sin cambios de código, commits, push, migraciones, despachos ni escrituras en staging o producción. Las consultas a staging (`stckxqupsgcaifpwpshv`) fueron de solo lectura (`begin read only`/`select`); la simulación es local (`scratchpad`, no se versiona). Etiquetas: **[C]** comprobado hoy; **[I]** inferido/deducido de código o documentos; **n/d** no recuperable.

## 0. Estado general (11:23 Santiago) [C]
- **Ramas:** `codex/fase2-p0` local `929c61f` (un commit de documentación) frente al remoto `542e148` (R3b): **divergencia 1/1 sin resolver** (ordenado). `main` local `4f86624` (desactualizada) y remota `30adf46`. Locales aisladas, sin ramas remotas: R3b `542e148`, F1 `a4abee4`, `recentRun` `e027e54`.
- **Sin confirmar** en el checkout principal: 19 entradas (las del 15-12 más informes/STATUS; incluye archivos que no creé y no se tocan: analítica, `docs/d5-activacion-staging.md`, `modo-sombra-7-dias.md`, `shadow-mode-report.mjs`, `package.json`, `.claude/`, etc.). Worktrees R3b/F1/recentRun: 0 cambios.
- **Ejecuciones de la noche:** solo las tres programadas de producción desde `main` (`30adf46`), todas en éxito: `17 12 * * *` (05:53Z), `13 * * * *` (05:54Z), `41 */3 * * *` (06:07Z); ningún despacho manual desde R3b. **F6 sigue abierto:** entre el 15-12 12:13Z y el 16-12 05:53Z no hubo ejecuciones programadas (≈17,7 h), por lo que la regularidad del cron de GitHub sigue sin garantía.
- **Cloudflare:** `RADARRISAS_EXTERNAL_WRITE_ENABLED` ausente (la única variable del repositorio es `RADARRISAS_WRITE_ENABLED=true`); ninguna ejecución originada por el programador externo. **Incidentes nuevos:** ninguno observado; incidente OAuth sigue abierto por decisión del propietario. Producción no se consultó.

## 1. Arquitectura de identidad [C: migraciones y definiciones vivas en staging]
**Dos representaciones de «la identidad de origen» de una candidata**
1. **Columnas en `event_candidates`** (`202611270004`, `…0012`): `source_namespace`, `source_record_id` (par con CHECK: ambos o ninguno), `source_event_date/time` (CHECK: solo con namespace); índice único parcial `(source_namespace, source_record_id, event_date, event_time)`. Las llenan las candidatas **nuevas** (ingesta v1) y las 177 hoy con columnas: Palermo 60, Club San Miguel 46, Ticketplus 25, Ticketealo 24, Comedy Pass **7**, QA 12.
2. **Vínculos D5** (`event_candidate_identity_links`, `202612070002`): tabla de solo inserción con `candidate_id`, `source_namespace`, `source_record_id`, `source_event_date/time`, `legacy_key`, `matched_by='legacy_key_and_url'`, `run_id`, revocación auditada (trigger de inmutabilidad; índices únicos por identidad y por (candidata, fuente); RLS solo lectura administrativa). Diseño explícito: **«las candidatas no se modifican»**. Staging: 90 vínculos activos (CP 83, T+ 7), 0 revocados, 90 productos distintos, todos sobre candidatas `pending`, sin evento publicado, y **la fecha/hora del vínculo = la de la candidata en los 90** [C].

**Quién consulta qué [C: `pg_get_functiondef` de las 18 funciones que mencionan identidad]**
- Consultan los **vínculos**: solo `radarrisas_ingest_source_candidate_v2` (resuelve «identidad ya conocida» y vincula heredadas) y `radarrisas_admin_revoke_identity_link_v1`. **Nada más.**
- Consultan las **columnas** (e ignoran los vínculos): `radarrisas_resolve_source_observation_v1`, `radarrisas_link_source_observation_v1`, `private.radarrisas_evaluation_context_v1` (identidad e historial), `radarrisas_publish_verified_candidate_v1`, `radarrisas_publish_bound_verification_v1`, `radarrisas_classify_candidate_history_v3`, `radarrisas_ingest_source_candidate_v1`, `radarrisas_queue_weak_identity_v1`, `radarrisas_create_candidate_from_identity_review_v1`, `radarrisas_record_source_verification_v1`, `radarrisas_record_event_evidence_v1`, `radarrisas_get_verification_observation_v1`, `radarrisas_suggest_candidate_enrichment_v1`, `radarrisas_guard_legacy_candidate_url_v1`, guardas B.3 (solo inventario sintético).
- JS: `evidence-assessment.compareObservation`, `candidate-enrichment`, el evaluador informativo y `independent-batch.buildPairs` (parte de los enlaces de evidencia). Consecuencia para el punto 6: **16 funciones del motor no consultan los vínculos**, incluidos los dos caminos de publicación.

## 2. Resolutor de observaciones [C: definición viva]
`radarrisas_resolve_source_observation_v1(run, observación)`: exige rol de automatización (y no verificador); toma el cerrojo advisory y `lock table event_candidates in share mode`; lee la observación del `run`.
1. Si falta `source_record_id`, fecha/hora normalizadas, `performance_key` o `date_status ∈ {unknown, ambiguous, contradictory}` → **`review_required`**.
2. Cuenta candidatas **`pending`** con `ticket_provider = o.source` **y `source_record_id`, `source_event_date`, `source_event_time` iguales** (columnas de la candidata). 0 → **`unmatched`**; >1 → `ambiguous`; 1 → delega en `radarrisas_link_source_observation_v1`, que repite la comprobación de unicidad con las columnas e inserta el enlace `same_source_record` (idempotente).
Nunca consulta `event_candidate_identity_links`.

## 3. Por qué los 51 vínculos nuevos no mejoraron la identidad [C]
La identidad que cuenta para el motor (`evaluation_context`) es `source_record` solo si **(a)** existe una **verificación independiente** vinculada por enlace de evidencia `same_source_record`, **(b)** `o.source_record_id = c.source_record_id` con la **columna** de la candidata y fecha/hora iguales, y **(c)** ninguna heurística de ambigüedad la sobrescribe (se evalúa después y gana). Con los vínculos:
- (b) falla siempre: las 83+7 candidatas vinculadas tienen `source_record_id` nulo.
- (a) falla: sin asociación no hay enlace, y Comedy Pass casi no entra al lote (1 de 25 en R3b; no disponible).
- (c): de las 80 candidatas asociables por vínculo, **49 ya están `ambiguous`**: 44 por la nota editorial «posible duplicado/coincidencia» (la lleva la propia detección: 75 `possibleMatches` de Comedy Pass en R3b), 5 por la heurística de misma hora/día/artista/URL; 1 está en el pasado. Quedan 31 `unknown` (26 CP, 5 T+).
Contexto actual (291 pendientes reales): 6 con `source_record` (2 CSM, 4 Palermo), ninguna de CP/T+.

## 4. Por qué 119 (CP) + 6 (T+) quedaron `unmatched` [C]
Las observaciones R3b traen identidad completa (el extractor D5 emite `source_record_id`; en R1/R2 sin D5 CP/T+ no lo traían y todas salían `review_required`). El resolutor las busca por columnas y no las encuentra. Reparto exacto de las 125 (excluidas las 2 retenidas, que no se asocian por diseño):
| | CP | T+ | Total |
|---|---|---|---|
| **Con vínculo único** (asociables por A o B) | 75 | 5 | **80** |
| Sin candidata: observación de una función que **nunca se ingresó como candidata** (30 CP + 1 T+ sin ninguna pendiente del proveedor en esa fecha/hora; 14 CP con otra pendiente misma fecha/hora pero distinta URL/producto) | 44 | 1 | **45** |
Los 80 corresponden a 80 candidatas distintas (relación 1:1; 0 candidatas con varias observaciones; 0 observaciones con varias candidatas). Las 45 no son un defecto del resolutor.

## 5. Simulación local de solo lectura (instantánea oficial `shadow/20261215-232519` + artefactos R3b)
Proxy de «asociar por vínculo»: proveedor + URL normalizada + fecha + hora (es el criterio con el que se crearon los vínculos); **reproduce exactamente** las cifras de la base (80 asociables, 45 sin candidata, 2 retenidas, 9 incompletas; 49/26/5 por identidad). Evaluador informativo HYBRID real con identidad forzada a `source_record` cuando el contexto no es `ambiguous`:
| Escenario | Resultado sobre las 80 |
|---|---|
| S1 asociación sin verificación | 0 cambian de clasificación (el motor solo ve la observación a través de una verificación) |
| S2 + verificación independiente | 0 elegibles (79 en revisión, 1 bloqueada) |
| S3 + año explícito verificado (cota superior) | **0 elegibles**; falla `categoria_comedia` en 80/80 |
| S4 = S3 + categoría confirmada (hipótesis: requeriría mejorar el extractor; hoy CP aporta `unknown` y T+ `inferred`) | **20 elegibles** (todas CP con identidad `unknown`); T+ 0 (recinto 4, contradicción 1); 49 ambiguas siguen en revisión |
- Bloqueos que no son de identidad (S3, 31 candidatas con identidad resoluble): categoría 31/31; recinto no identificado 8; contradicciones 2; ubicación RM 1; identidad editorial 1.
- **Resultado:** corregir la asociación mejora la trazabilidad (hasta +80 enlaces de evidencia y pares verificables) pero **no aumenta hoy la elegibilidad automática**; el techo con todo lo demás cumplido es ≈20 candidatas (≈7 % de 291), condicionado a verificación independiente de cada una, evidencia de categoría y resolución de las 49 ambigüedades. **No** se asume que asociar implique publicar.
- **Limitaciones de la simulación:** la verificación se modela como éxito (cota superior); `payload_hash`/vigencia simulados; el proxy por URL puede diferir de los vínculos reales en casos límite (validado: 80/80 coinciden en cantidad e identidad).

## 6. Alternativas
| Criterio | **A** Resolutor consulta vínculos | **B** Completar columnas (backfill) | **C** Capa común de identidad | **D** B + sincronización por disparador |
|---|---|---|---|---|
| Qué hace | cambia solo `resolve_*` (y `link_*`) | `update` de `source_*` en 90 candidatas desde el vínculo activo | función `private.candidate_identity_v1(c)` = columnas ∪ vínculo; cambiar los 16 consumidores | B + `AFTER INSERT` en vínculos que rellena columnas si están nulas |
| Seguridad | falla cerrada pero **inconsistente**: asocia y luego `publish_*` y `evaluation_context` siguen sin ver la identidad | las 16 funciones funcionan sin tocarlas; los guardas B.3 y de URL no cambian | la mejor a largo plazo; superficie de cambio máxima | como B; el disparador es SECURITY DEFINER mínimo |
| Duplicados | igual | el índice único parcial protege; 0 colisiones hoy [C]; tras B la v1 clasifica «otra función del mismo producto» como `possible_match` (solo 1 caso hoy) | depende de cada consumidor | igual que B |
| Ambigüedad | no cambia las 49 | no cambia las 49 (nota editorial / heurística) | no cambia | no cambia |
| Compatibilidad existentes | alta | alta (fechas iguales en 90/90) | media (16 funciones, migración grande) | alta |
| Idempotencia | sí | sí (solo donde la columna es nula) | sí | sí |
| Trazabilidad | los vínculos siguen siendo la fuente | requiere tabla de respaldo previa del estado (nulo) y marca de backfill para revertir con exactitud | alta | alta |
| Complejidad | baja, pero requiere además tocar `link_*`, `evaluation_context`, `publish_*` | **baja** (1 `update` + comprobaciones) | alta | baja-media |
| Producción | ninguna hoy: **producción no tiene D5, ni evidencias ni motor** (6 migraciones aplicadas) [C: production-migrations.json]; el consolidado `202612080001` sí incluiría la migración | ídem (se añadiría al consolidado) | ídem | ídem |
| Reversión | trivial (restaurar función) | exacta si se registra el estado previo; vía migración compensatoria | difícil (muchas funciones (16)) | media |
| Compat. R3b/F1 | sí; F1 necesario (pares ↑) | sí; las retenidas siguen retenidas (`different_source_identity` más estricto tras B); F1 necesario | sí | sí |
**Evaluación:** A **no es suficiente ni consistente** (deja `evaluation_context` y la publicación en columnas nulas). C es correcta pero desproporcionada para el plazo (28-12). **B/D** es la corrección mínima coherente: convierte el vínculo (ya revisado y de solo inserción) en la identidad que ven las 16 funciones, sin tocar RPC ni publicación. **D** evita que cada vínculo futuro de `linked_now` vuelva a dejar columnas vacías (no se modifica la v2). Contraindicación de B a vigilar: contradice el principio original «no se modifican candidatas»; se acota a columnas de identidad (no editoriales) con registro de reversión. 

## 7. Recomendación
1. **D (backfill de las columnas de identidad desde vínculos activos + disparador de sincronización), solo en staging, con migración incremental no destructiva**, precedida de comprobaciones previas fail-closed y tabla de respaldo para reversión. No modificar RPC v2, evaluador ni publicación.
2. **No esperar un salto de elegibilidad**: planificar en paralelo las dependencias reales: (i) evidencia de categoría de Comedy Pass/Ticketplus en el extractor (hoy `unknown`/`inferred`), (ii) integrar F1 (los pares pasarán de 83 a ≈163 y la cobertura caería a ≈15 % con la política actual), (iii) resolver editorialmente los 44 «posible duplicado» de CP y los 2 retenidos CP/CSM.
3. Documentar la decisión y reflejarla en el consolidado de producción solo cuando se decida promover D5 (hoy fuera de producción).

## 8. Plan por etapas (cada una requiere autorización; ninguna iniciada)
| Etapa | Contenido | Pruebas / criterios de aceptación |
|---|---|---|
| E0 Diseño y borrador local | `supabase/drafts/` (solo staging): `event_candidate_identity_backfills` (candidate_id, valores previos, link_id, run) + migración: backfill idempotente (`where source_record_id is null` y vínculo activo, no revocado, candidata `pending`, fechas iguales, sin colisión) + disparador `AFTER INSERT` en vínculos (solo si columnas nulas; si ya hay otras distintas → error `42501`) | PostgreSQL aislado (el arnés existente usa Docker; **hoy el demonio no está activo**: requiere iniciarlo): tablas vacías/90 vínculos sintéticos; 2.ª ejecución = 0 filas; colisión del índice → aborta sin cambios; vínculo revocado/otra fuente/estado no pendiente → no toca; reversión devuelve exactamente el estado previo; v2 `linked_now` posterior deja columnas coherentes; resolutor asocia 1:1; suite y `workflow-separation` verdes |
| E1 Comprobaciones previas en staging (solo lectura) | respaldo (`d5-activation-check.sh before`), huellas editoriales, 0 colisiones, 0 fechas distintas, 90 vínculos, 0 revocados | criterios reproducidos de este informe |
| E2 Aplicación en staging (autorizada) | aplicar la migración en `stckxqupsgcaifpwpshv` con `--project-ref`; nunca `db push` | 90 candidatas con columnas = vínculo; 0 cambios en campos editoriales/decisiones/estado (huellas idénticas); 29/12; B.3 y motor intactos; `after` sin desviaciones |
| E3 Ciclo sombra (R4) | despacho autorizado (D5, modo sombra, R3b) | asociadas ≈80 (CP 75, T+ 5) + 8 ya asociadas; `unmatched` ≈45 (sin candidata); 2 `retained_identity`; 0 enlaces para retenidas; 0 duplicados; grupos duplicados ≤15; identidad `source_record` solo tras verificación |
| E4 Cobertura y categoría | integrar F1 (autorizado); evidencia de categoría en el extractor sin ampliar competencias de fuentes | verificación de CP/T+ ≥ umbral acordado; 0 cambios de competencias; evaluador con paridad |
| E5 Revisión editorial | 44 notas «posible duplicado», 2 retenidos, 15 grupos | decisiones registradas; sin falsos positivos antes de cualquier cifra |
| E6 Producción | solo si se decide promover D5/evidencias; añadir al consolidado y ensayar con respaldo | `check-production-promotion.mjs` sin pendientes; ensayo en copia; autorización expresa |
**Reversión (E2):** migración compensatoria que restaura nulo solo en las filas del respaldo; el vínculo permanece como fuente.

## 9. Pendiente de decisión del propietario
Aprobar E0 (borrador y validación local; requiere iniciar Docker Desktop) o elegir otra alternativa; decidir si el techo de ≈20 elegibles justifica la prioridad frente a categoría/F1 para el 28-12; la divergencia de ramas y la integración a `main` siguen sin tocar.
