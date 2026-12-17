# Informe 21 — Comparación integral R1 / R2 / R3 / R3b (staging, modo sombra)

Fecha: 2026-12-16 (Santiago 15-12 noche). Fuentes: artefactos originales (solo lectura, intactos) en `~/RadarRisas-backups/staging/shadow/`, consultas de solo lectura a staging (`stckxqupsgcaifpwpshv`) y la instantánea oficial `shadow-day.sh` (`…/shadow/20261215-232519`, creada por el propietario, solo lectura). Etiquetas: **[C]** comprobado en esta sesión; **n/d** no recuperable (no es cero).

**Advertencia metodológica:** R3b parte del estado posterior a R3 (D5 ya aplicado: 90 vínculos, 12 candidatas nuevas) y **no es una repetición independiente desde la misma línea base**. R3 falló en la ingesta y no produjo observaciones ni verificación. R1/R2 corrieron sin D5.

## 1. Tabla comparativa

| Indicador | R1 | R2 | R3 | R3b |
|---|---|---|---|---|
| Run ID | 49187783901 | 49430871857 | 49682355140 | 49697994792 |
| Inicio (Santiago) | 13-12 21:51 | 14-12 21:38 | 15-12 21:20 | 15-12 23:02 |
| Commit | 28c1320 | 28c1320 | 28c1320 | 542e148 |
| Duración (incluye espera de aprobación) | 29 min 12 s | 10 min 04 s | 5 min 30 s | 9 min 02 s |
| Resultado | éxito | éxito | **fallo** (ingesta; retención = error) | éxito, «completada con advertencias» |
| D5 (`source_id_transition`) | no | no [C, log] | **sí** | **sí** |
| Registros planificados | 162 | 167 | 175 | 174 |
| Procesados / retenidos / errores | 162 / 0 / 0 | 167 / 0 / 0 | 173 / 2 / 2 (salida 1) | 172 / 2 / 0 |
| Candidatas nuevas del ciclo | 62 | 10 | 12 | 0 |
| Pendientes acumuladas (reales / total) | 269 / 294 | 279 / 304 | 291 / 316 | 291 / 316 |
| Pendientes reales con función futura | 163 | 171 | 177 (n/d exacto del evaluador; calculado por fecha) | 175 |
| Vínculos de identidad (total) | 39 | 39 | 90 | 90 |
| …por fuente | CP 32, T+ 7 | CP 32, T+ 7 | CP 83, T+ 7 | CP 83, T+ 7 |
| Observaciones registradas (ciclo / acumulado) | 215 / 635 | 224 / 859 | **0 / 859** (pasos omitidos) | 237 / 1096 |
| Observaciones asociadas (enlace de evidencia) | 77 | 74 | n/d (0; no corrió) | 83 |
| Sin asociación (`review_required` + `unmatched` + retenidas) | 138 (132+6) | 150 (144+6) | n/d | 154 (21+131+2) |
| Verificaciones independientes (ciclo) | 25 | 25 | **0** (omitida) | 25 (24 verificadas, 1 no disponible) |
| Cobertura del lote (seleccionadas / pares) | 25/77 = 32 % | 25/74 = 34 % | n/d | 25/83 = 30 % |
| Candidatas verificadas por 1.ª vez / repetidas | 25 / 0 | 3 / 22 | n/d | 4 / 21 |
| Verificadas acumuladas (distintas, histórico en BD) | 69 | 72 | 72 | 76 |
| Elegibles para publicación automática (HYBRID = EXTENDED) | 2 | 1 | n/d (sin instantánea; estado idéntico a R3b salvo reloj) | 1 |
| En revisión / bloqueadas | 161 / 106 | 170 / 108 | n/d | 174 / 116 |
| Grupos de posibles duplicados (pendientes, misma función) | 15 | 15 | 15 | 15 |
| Decisiones automáticas / publicaciones | 29 / 12 | 29 / 12 | 29 / 12 | 29 / 12 |
| Motor | MANUAL\|false\|{} | igual | igual | igual |
| Desviaciones de seguridad (`after`) | ninguna | ninguna | ninguna | ninguna (`d5-activation-after-20261215-231628`) |

Notas: «pendientes/futuras» de R1 y R2 coinciden con los diarios oficiales (269/163 y 279/171), lo que valida el recálculo por fecha de creación usado para R3/R3b. Elegibles: R1 Palermo `0718ab4a` (14-12) y `e796a08b` (16-12); R2 y R3b solo `e796a08b` (Palermo, 16-12 16:15, aún pendiente de decisión editorial, sin falsos positivos frente a decisiones: 0 decididas). Bloqueadas = función iniciada o finalizada, por lo que crecen con el tiempo, no por calidad. «Sin asociación» no es un defecto en sí: incluye observaciones de funciones sin candidata.

## 2. Evaluación específica de D5

**Cantidad vs calidad vs cobertura vs capacidad de publicación**
- *Cantidad de vínculos:* +51 (Comedy Pass 32→83), todos creados en R3; Ticketplus sin cambio (7). 0 IDs de origen duplicados en vínculos [C].
- *Calidad de identidad:* **no mejoró** de forma medible. De las 83 vinculadas de Comedy Pass, 51 nuevas: contexto de identidad `ambiguous` (40) y `unknown` (11); ninguna alcanzó `source_record`. Las 90 candidatas vinculadas tienen vacía la columna `source_record_id` [C].
- *Cobertura de verificación:* sin cambio atribuible a D5: 25/74→25/83 (30–34 %), limitada por el tope del lote. Comedy Pass solo se seleccionó 1 vez (no disponible).
- *Capacidad real de publicación:* sin cambio: 1 elegible (de 291) antes y después. Los 51 vínculos **no aumentaron la elegibilidad** (la identidad exigida es `source_record` o `corroborated`; solo 6 pendientes tienen `source_record`: 2 Club San Miguel y 4 Palermo, ninguna de Comedy Pass).

**Asociación de evidencias (Comedy Pass y Ticketplus)**
- R1/R2: Comedy Pass 112/126 observaciones `review_required` y Ticketplus 8/8 `review_required` (observaciones sin identidad de registro), **0 asociadas**.
- R3b: Comedy Pass 136 observaciones → 7 asociadas (las 7 candidatas nuevas de R3), 8 `review_required`, 2 retenidas, **119 `unmatched`**; Ticketplus 8 → 1 asociada (la candidata nueva), 1 `review_required`, 6 `unmatched`.
- Mejora real de 0 a 8 asociadas, pero **limitada a candidatas nuevas**. Causa [C, definición de `radarrisas_resolve_source_observation_v1`]: el resolutor empareja por las columnas `source_record_id`/`source_event_date`/`source_event_time` de la candidata pendiente, no por la tabla de vínculos; las candidatas heredadas vinculadas no tienen esas columnas. Las observaciones ahora llegan con identidad completa (por eso pasan de `review_required` a `unmatched`), pero no encuentran candidata. Un resolutor que use los vínculos o un rellenado de columnas sería un cambio de RPC/migración: **no se hizo ni se propone ahora**.

**Dos retenciones de R3 en R3b [C]**
- Gestionadas correctamente: motivo `ambiguous_legacy_candidates` registrado (Comedy Pass `1198088` y `1202948`, 15-01-2027), advertencia visible, salida 0, sin parada; límite 10 respetado.
- **Ninguna evadió las protecciones:** 0 candidatas con esos IDs de registro, 0 vínculos para las dos candidatas heredadas implicadas (`86b0f53a` Comedy Pass y `2ed477e1` Club San Miguel, mismo 15-01-2027 20:00, ambas `pending`), 0 enlaces de evidencia para sus 2 observaciones (las observaciones sí se registraron, como aserciones inmutables, y la asociación las marcó `retained_identity`). Decisión editorial sobre el posible duplicado Comedy Pass / Club San Miguel: pendiente.

**PuntoTicket**
- El extractor no aporta ID de registro: 12 observaciones, las 12 `review_required` en R1, R2 y R3b; 14 pendientes sin vínculo (identidad `unknown` 10 / `ambiguous` 4); 0 elegibles, 7 en revisión y 7 bloqueadas. Sin cobertura de verificación independiente (no aparece en ningún lote). D5 no puede ayudarle hasta que exista un identificador estable (informe 2).

**Política de priorización del lote**
- Tope fijo de 25 por lote, 10 por fuente, orden por hora de función: 30–34 % de cobertura y 84–100 % de repetidas (R2 88 %, R3b 84 %); solo 3–4 candidatas nuevas por ciclo, `batch_limit` omite 38/38/46 pares. Comedy Pass, Ticketplus y PuntoTicket quedan casi fuera del lote. El sesgo es estructural y afecta cobertura y verificación, no la seguridad; F1 (local, no integrada) lo corrige en simulación (informe 1, 3 fuentes únicamente, sin demostrar Comedy Pass).

## 3. Clasificación de los objetivos de D5

| Objetivo | Estado | Fundamento |
|---|---|---|
| Activación segura (sin decisiones, publicaciones, ediciones; fingerprints; B.3; RPC admin cerradas) | **Validado** | `before`/`after` limpios en R3 y R3b; decisiones 29/12; huellas idénticas |
| Idempotencia y ausencia de duplicados de identidad | **Validado** | 0 IDs duplicados; R3b 0 vínculos/candidatas nuevas; pruebas de idempotencia |
| Retención conservadora y clasificada de ambigüedades | **Validado** (staging, un caso) | R3b: 2 retenciones con motivo, sin eludir protecciones; falta más casuística |
| Creación de vínculos para candidatas existentes | **Parcialmente validado** | +51 CP; Ticketplus sin cambio; `run_id` nulo en vínculos (trazabilidad pendiente) |
| Asociación de evidencias | **Parcialmente validado** | 0→8 asociadas, solo candidatas nuevas; 119+6 `unmatched` por columnas vacías |
| Mejora de la calidad de identidad / elegibilidad | **No satisfactorio** (aún) | 0 candidatas de CP con `source_record`; elegibles 2→1→1 |
| Cobertura de verificación independiente | **Pendiente** | 30–34 %, sesgo del lote; F1 sin integrar; verificación de R3 no ocurrió |
| Fuentes sin ID (PuntoTicket) | **Pendiente** | extractor sin identificador |
| Tasa de falsos positivos | **Pendiente** | 0 decisiones editoriales sobre predicciones (1 elegible sin decidir); **no se declara tasa validada** |
| Ingesta en modo sombra con D5 sin falsos errores | **Validado** (staging) | R3b exit 0; R3 era un defecto del script, corregido |

## 4. Requisitos antes de recomendar la promoción a producción
1. Resolver o decidir el mecanismo de asociación para candidatas heredadas (resolutor por vínculos o rellenado de columnas), con migración incremental, validada primero en staging y aprobada.
2. Demostrar mejora medible de identidad/elegibilidad (candidatas de CP con `source_record`) o aceptar documentadamente que D5 solo previene duplicados.
3. Integrar y validar la priorización del lote (F1) o una política equivalente; cobertura y repetición medidas en ≥2 ciclos consecutivos tras el cambio.
4. Revisión editorial suficiente de las predicciones (muestra de 30 + elegibles) antes de cualquier cifra de falsos positivos.
5. Resolver los 2 posibles duplicados Comedy Pass/Club San Miguel y las 2 candidatas Palermo con ID de registro repetido; revisar los 15 grupos de duplicados.
6. Trazabilidad de vínculos (`run_id`), identificador para PuntoTicket, ciclo programado (F6) estable, `check-production-promotion.mjs` sin pendientes, y decisión propia sobre la divergencia de ramas (local `929c61f` vs remoto `542e148`) y los 4 avisos SC2337 (mejora independiente).
7. Respaldo de producción vigente antes de cualquier cambio y autorización expresa de cada paso; el motor permanece MANUAL, apagado y sin fuentes.

## 5. Límites de esta comparación
Un solo ciclo con D5 operativo y completo (R3b); muestras pequeñas; R3 sin observaciones/verificación (n/d, no cero); la elegibilidad de R3 se omitió por no haber instantánea; no hay evaluación editorial de falsos positivos. Todas las lecturas en staging fueron de solo lectura; no se escribió nada en staging ni en producción y los artefactos originales no se modificaron (la instantánea nueva es una carpeta nueva del propietario).
