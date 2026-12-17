# Informe 08 (16/17-12-2026) — R4: resultados, análisis y vía para completar su validación

**Estado de R4: NO VALIDADA.** Ejecución [49937563816](https://github.com/SebaFloresFuentes/risas-rm/actions/runs/49937563816) (despachada 21:03 Santiago, rama `codex/fase2-p0`, commit remoto 542e148, `write_enabled=true`, `shadow_mode=true`, `source_id_transition=true`, `c2_synthetic_run=false`, `trigger=manual`, solo staging). Sin reintentos, fusiones, borrados, migraciones, commits, push ni despachos adicionales; no se modificó código ni datos. Todos los criterios de detención se conservan; las tareas dependientes de R4 siguen **bloqueadas**.
Etiquetas: **[C]** comprobado en esta sesión; **[I]** inferido/por verificar.

## 1. Resultado resumido
- [C] Conclusión del flujo: `failure`, solo por el paso «Señalar cobertura incompleta» (Ticketplus `incomplete`). La ingesta terminó `ok_with_warnings`: 174 planificados, 172 completados, 2 retenciones preventivas (Comedy Pass 1198088 y 1202948, `ambiguous_legacy_candidates`, igual que R3/R3b), 0 errores, 0 violaciones.
- [C] `shadow-verify` y `verify-associated` quedaron **omitidos**: 0 verificaciones nuevas, sin aprobación de `staging-verifier`.
- [C] `d5-activation-check.sh after` → código 1 únicamente por `dup_pending_performance` 15 → 17; decisiones, eventos, campos editoriales y estados sin cambio; vínculos por fuente sin diferencias (evidencia `d5-activation-after-20261216-215957`).
- [C] `r4-compare.mjs` → DETENER (1 criterio: duplicados 15 → 17); resto sin desviaciones. `shadow-day.sh` (evidencia `shadow/20261216-220019`) → exit 0, motor `MANUAL|false|{}`, sin decisiones automáticas nuevas.

## 2. Comparación completa antes y después (cálculo SQL complementario, `r4/pre-r4.txt` → `r4/post-r4.txt`; separado del oficial)
| Control | Antes (21:00) | Después | Lectura |
|---|---|---|---|
| Motor / decisiones / eventos | MANUAL\|false\|{} rev54 / 29 (12 publ.) / 43 | igual | sin cambio |
| Candidatas | aprobadas 37, pendientes 316, rechazadas 3 | 37, **329**, 3 | +13 nuevas pendientes |
| Candidatas con identidad | 267 | 279 | +12 (la 13.ª, PuntoTicket, sin id de registro) |
| Vínculos de identidad (activos/revocados) | 90 / 0 | 90 / 0 | 0 nuevos |
| Sincronizaciones | backfill 90/90 | igual; 0 por disparador | sin vínculos nuevos que sincronizar; `b_active_links_pending_unsynced` 0 |
| Observaciones totales / de la corrida | 1096 / 237 | 1335 / 239 | +239 |
| Observaciones de la corrida asociadas / sin asociar | 83 / 154 | **160 / 79** | ver §7 |
| Enlaces de evidencia `same_source_record` | 377 | 537 | +160; 0 cruzados, 0 huérfanos |
| Clasificación identidad (pendientes, todas) | ambiguous 213, source_record 12, unknown 91 | 223, 12, 94 | sin mejora |
| Clasificación identidad (pendientes futuras) | 133 / 7 / 58 | 139 / **6** / 58 | −1: una función comenzó hoy |
| Verificaciones (total / verificadas / vigentes) | 130 / 124 / 24 | igual | 0 nuevas |
| Elegibilidad proxy SQL HYBRID=EXTENDED (todas) | elegibles 5, revisión 180, bloqueadas 131 | 5 / 191 / 133 | reloj + 13 candidatas |
| Elegibilidad proxy (futuras) | 5 / 178 / 15 | 5 / 187 / 11 | |
| Fechas de la corrida | confirmadas 101, inferidas 136 (R3b) | 93 / 146 | |
| Grupos duplicados pendientes | 15 | **17** | criterio de detención (§6) |
| Identidades duplicadas / dup. id en vínculos activos | 0 / 0 | 0 / 0 | |
| Revocadas vigentes / vínculos revocados con sincronización | 0 / 0 | 0 / 0 | |
| Huellas eventos, decididas (con y sin identidad), vínculos inmutables | `98c9c5b1…`, `364833ad…`, `8287e609…`, `50189a2c…` | idénticas | editorial intacto |
| B.3 (md5 de ambas funciones) / disparadores E1 / lista blanca | `257ed138…`+`7a07c77b…` / 4 `O` / 0 | idénticos | protecciones activas |

**Comparación oficial (`shadow-day.sh`, solo candidatas reales únicas; excluye 21 sintéticas y 4 indeterminadas) frente a R1–R3b**
| | R1 (13-12) | R2 (14-12) | R3 | R3b (15-12) | **R4 (16-12 22:00)** |
|---|---|---|---|---|---|
| Resultado del flujo | éxito | éxito | fallo (retención = error) | éxito con advertencias | **fallo de cobertura; ingesta con advertencias** |
| Pendientes reales | 269 | 279 | — (sin instantánea oficial) | 291 | **304** |
| HYBRID/EXTENDED: elegibles / revisión / bloqueadas | 2 / 161 / 106 | 1 / 170 / 108 | n/d | 1 / 174 / 116 | **0 / 180 / 124** |
| Verificaciones del lote (pares / seleccionadas / verificadas) | 77 / 25 / 25 | 74 / 25 / 25 | 0 | 83 / 25 / 24 | **sin lote** |
| Falsos positivos vs. decisiones | 0 | 0 | — | 0 | 0 |
| Candidatas nuevas | 62 | 10 | 12 | 0 | **13** |
| Vínculos de identidad | 39 | 39 | 90 | 90 | 90 |
| Observaciones asociadas / sin asociar | 77 / 138 | 74 / 150 | n/d | 83 / 154 | **160 / 79** |
| Duplicados (grupos) | 15 | 15 | 15 | 15 | **17** |
| Decisiones / publicadas | 29 / 12 | 29 / 12 | 29 / 12 | 29 / 12 | 29 / 12 |
- [C] Elegible oficial 1 → 0: la única elegible real de R3b era una función de Palermo del 16-12 16:15 que ya comenzó (ahora `funcion_iniciada_o_finalizada`); es un efecto del reloj, no una regresión ni una pérdida. Las otras «elegibles» del diario (Ticketplus 10-01-2027) son sintéticas excluidas.
- Nota de método: el diario oficial usa el evaluador JS sobre candidatas reales; el proxy SQL usa el evaluador del servidor sobre todas las pendientes. No se mezclan.

## 3. Causa exacta del error de Ticketplus
- [C] Artefacto `ticketplus-discovered.json`: `linksFound 8`, eventos extraídos 6, `failures` = 1: `https://ticketplus.cl/events/paloma-salas-pte-alto-ruta-78-13-de-noviembre-20-00-hrs`, motivo `no_json_ld`. El extractor (`scripts/discover-ticketplus.mjs`, línea 162) descarta toda ficha sin JSON-LD de tipo Event y la registra como fallo; `assessDiscovery` (`scripts/lib/discovery-health.mjs`) convierte cualquier fallo en estado `incomplete`. En R1, R2 y R3b: `linksFound 8`, total 8, 0 fallos.
- [C] **Verificación posterior (16-12, ~22:30, una consulta GET a la ficha; no es reintento del flujo):** la ficha responde HTTP 200, su título es «PALOMA SALAS / PTE ALTO / RUTA 78 / 16 DE DICIEMBRE / 20:00 HRS», y su JSON-LD contiene solo `Product`/`Offer` (sin `Event`). La candidata `b609a9c5` es del 16-12 20:00 y R3b (15-12) sí extrajo esa ficha con `Event`. Otras tres fichas pasadas de Ticketplus (03, 04 y 14 de diciembre) también responden 200 con solo `Product`. Es coherente con que Ticketplus retira el `Event` de las fichas de funciones ya realizadas, pero **no es una prueba**: ver la propuesta D. Nota: la ficha seguía en el listado de la categoría a las 21:04 (`linksFound 8`).
- [C] Discrepancia no explicada con los artefactos: 8 enlaces − 1 fallo = 7, pero se extrajeron 6 eventos (un enlace aportó 0 eventos o hubo deduplicación). No afecta a la conclusión.
- Efecto: las candidatas de Ticketplus ya existentes no se actualizaron en esta corrida con esa ficha; el estado comercial confirmado previo no se sobrescribe (norma de `unknown`).

## 4. Por qué la cobertura incompleta de una fuente impidió `shadow-verify` en todas
- [C] El paso final del trabajo `discover` «Señalar cobertura incompleta» (`if: always()`) hace `exit 1` si **cualquier** fuente del manifiesto está en `error`, `incomplete` o `empty_unverified`. Corre después de «Guardar resultados» (los artefactos sí se subieron), por eso el trabajo termina `failure` aunque la ingesta fue correcta.
- [C] `shadow-verify` (y `verify-associated`) declaran `needs: discover` con una condición `if:` sin función de estado; GitHub aplica `success()` implícito, de modo que un `discover` fallido los **omite** completos. La compuerta es de nivel de trabajo, no de fuente: una fuente `incomplete` (6 de 6 con fallo) bloqueó la verificación de Comedy Pass, Palermo, Club San Miguel, Ticketealo y PuntoTicket.
- Es coherente con el diseño fail-closed original (cobertura incompleta ⇒ no se avanza), pero demasiado grueso: la cobertura incompleta afecta a la **ausencia** de eventos de esa fuente, no a la validez de las observaciones ya extraídas de las demás.

## 5. ¿Sería seguro aislar los fallos por fuente sin debilitar los controles de cobertura?
Sí, con condiciones (propuesta, **no implementada**; requeriría código, pruebas, autorización y ramas — ver §9):
1. Mantener intacto el paso que marca la ejecución como fallida/advertida y el estado `incomplete` en monitoreo, Healthchecks y `automation-health`; nada de «tolerar» la fuente.
2. Permitir que `shadow-verify` corra con `if: always() && needs.discover.result != 'cancelled'` **solo si** existe el manifiesto firmado de la corrida y con un filtro previo que seleccione únicamente pares cuyas fuentes estén en `success`; las fuentes `incomplete`/`error`/`empty_unverified` se excluyen explícitamente y quedan listadas en el resumen del lote.
3. La verificación sigue sin llamar RPC de publicación, con el motor MANUAL, principal verificador separado, observaciones inmutables ligadas por hash y vigencia de 24 h.
4. Una verificación parcial no puede usarse como cobertura completa: el diario debe marcar «lote parcial» y las métricas de cobertura de verificación se calculan sobre las fuentes incluidas.
5. Pruebas necesarias: fuente `incomplete` excluida; todas `error` ⇒ lote vacío y fallo; manifiesto ausente ⇒ no corre; `workflow-separation.test.mjs` verde; verificación de que ningún trabajo de producción cambia.
Riesgos: una fuente `incomplete` puede tener observaciones con datos parciales (por eso excluirla en bloque en la primera versión); `always()` mal usado ejecutaría sobre artefactos ausentes.

## 6–7. Los tres grupos de duplicados (consulta de solo lectura)
**Altoyoyo — 25-02-2027 22:00, Club San Miguel (2 candidatas)**
- Comedy Pass (id 76d300f7, creada 13-12, registro 1218627, 1 vínculo activo) y Club San Miguel (id 73085643, **nueva** 16-12 21:07, registro 6b2317949e43781603906b53, 0 vínculos, 1 evidencia). Ambas apuntan a la misma ficha `comedypass.online/tienda/altoyoyo-25-febrero-…`; mismo recinto, comuna San Miguel, hora y fecha.
- [C] Son registros de fuente distintos para una misma función; la política exige advertencia editorial, no fusión. **Detección correcta.** Sin defecto de identidad: la identidad por registro mantuvo ambos ids separados.

**Chiqui Aguayo — 01-04-2027 19:30, Palermo Teatro Bar (3 candidatas)**
- Comedy Pass 1215459 (creada 07-12), Palermo `fu61…` (13-12) y Palermo `yngp…` (**nueva**, 16-12 21:07). Las dos de Palermo comparten URL `comedypass.online/chiqui-aguayo`.
- [C] **Corrección posterior (16-12, 22:30):** el feed de Palermo traía el registro `yngp…` con fecha **04-01-2027** en R1, R2 y R3b y con **01-04-2027** en R4 (el registro `fu61…` ya estaba en 01-04-2027). Es decir, Palermo cambió de fecha un registro existente, que ahora coincide con otro registro de la misma función. Como la identidad incluye la fecha, se creó la candidata `0bfc7327` y la de 04-01-2027 (`86cfe42e`, mismo id de registro) quedó pendiente y probablemente obsoleta. Esto resuelve el punto abierto anterior (no era un fallo de R3b).
- Clasificación: **duplicado detectado correctamente** (Palermo con dos registros para 01-04-2027 + Comedy Pass); la sincronización D5 se comportó según el diseño (registro y función son identidades separadas); queda como limitación operativa que una fuente con registros de fecha/hora mutables deja candidatas obsoletas pendientes (también `rb8ik…` Don Carter 20:00 → 22:00).

**Franco Escamilla — 04-06-2027 20:00, Teatro Caupolicán (2 candidatas PuntoTicket)**
- `a5647a85` (15-12, URL `/evento/franco-escamilla-teatro-caupolican-junio-2027`) y `f5332ffd` (**nueva**, 16-12, URL `/franco-escamila-el-juicio-final`, slug con error ortográfico). Ambas con `source_namespace`, `source_record_id` y fechas de identidad **nulos**.
- [C] El feed de PuntoTicket entrega como `sourceId` la etiqueta fija `puntoticket` (regla del repositorio: no tratar una etiqueta fija como ID de evento). En R3b el feed traía la URL antigua; en R4, la nueva: la fuente cambió la URL del mismo show. Sin ID de registro verificado, la identidad cae al respaldo por URL, por lo que un cambio de URL crea una candidata nueva. La candidata antigua queda sin respaldo en el feed actual.
- Clasificación: **detección correcta**, pero revela una **limitación conocida** del mecanismo (fuentes sin ID de registro): no es un defecto de D5 ni de la sincronización E1; mejora posible solo con un identificador estable de PuntoTicket (extractores: fuera de alcance).

**Síntesis:** 2 grupos nuevos (Altoyoyo, Franco) y 1 existente que ganó un miembro (Chiqui). Ningún caso muestra fusión indebida, identidad cruzada ni revocada. Los tres son multifuente/duplicidad de fuente que el sistema marca para revisión editorial, que es lo diseñado. Ninguna acción automática de fusión o borrado. Además, de las 13 candidatas nuevas, el resolutor clasificó 7 `possible_match`, 5 `review_required` y 1 `shared_url`: revisión editorial pendiente (no se aprueba nada).

## 8. Por qué `source_record` no mejoró
- [C] En el evaluador (`private.radarrisas_evaluation_context_v1`) la identidad `source_record` exige que la **última verificación** vinculada por evidencia `same_source_record` exista y que su observación coincida en proveedor, id de registro, fecha y hora con la candidata. La tabla de verificaciones solo crece con `shadow-verify`; R4 no añadió ninguna (130 antes y después). Los 160 enlaces nuevos tienen evidencia pero no verificación, por lo que la clasificación no puede subir.
- [C] La asociación sí mejoró de forma real y atribuible a E1: observaciones asociadas 83 → 160; clasificación del resolutor `same_source_record` 81 → 152 y `shared_url` 80 → 1. No son las 80 «asociables» ni las 31 «mejoras» estimadas (no se fuerzan): se asociaron 160 y las mejoras de identidad requieren verificación posterior.
- [C] Sin asociar quedan 79: 60 `unmatched` (Comedy Pass 53, Ticketealo 6, Palermo 1), 17 `review_required` (PuntoTicket 11, Comedy Pass 6) y 2 `retained_identity`.
- [I] De las 24 candidatas pendientes con verificación vigente, solo 12 cumplen la igualdad estricta de registro/fecha/hora (resto `ambiguous`/`unknown`); no se desglosó candidata por candidata.
- [C/atención] Las 24 verificaciones vigentes expiran el 16-12 entre 23:10:29 y 23:11:40 (Santiago). La identidad no depende de la vigencia, pero `verified_explicit_year` y la elegibilidad sí: mañana la elegibilidad por año verificado caerá sin un lote nuevo.

## 9. Recomendación para completar la validación sin repetir toda la ingesta
1. **No repetir R4 completa ahora.** La ingesta es idempotente, pero Ticketplus volvería a fallar por la misma ficha, y D5 ordena «no volver a usar `source_id_transition`» mientras haya paradas sin resolver. Una R5 solo tendría sentido tras revisar duplicados y comprobar la ficha de Ticketplus.
2. **Revisión editorial previa (sin automatizar):** los 3 grupos y las 13 candidatas nuevas; documentar el reconocimiento de las advertencias. Si se decide aceptar los 17 grupos como línea base explicada, hacerlo por decisión documentada del propietario, **sin** relajar el criterio `dup ≤ base` para futuras ejecuciones.
3. **Verificación (lo que falta para validar R4):** las observaciones de la corrida (`run_id 7a439825-461e-4428-b36e-17556c837778`) ya están persistidas y los artefactos `risas-rm-discovery-22` se conservan 14 días (hasta ~30-12). Vía preferida: un cambio **separado y autorizado** en el flujo —(a) aislamiento por fuente del §5 o (b) entrada `verify_only` con `run_number`— con pruebas, y despachar solo `shadow-verify` contra esa corrida. Requisitos: modificar `staging-discover-events.yml` (excepción documentada en CLAUDE.md, mantener `workflow-separation.test.mjs`), push a `codex/fase2-p0` y resolver antes la divergencia local/remota de la rama (**no tocada**). Los verificadores necesitan los secretos del entorno `staging-verifier` (solo GitHub): no se puede ejecutar localmente.
4. **Alternativa sin cambio de código:** esperar a que Ticketplus retire la ficha de Paloma Salas (función ya realizada) y ejecutar la próxima corrida normal manual, que completaría cobertura y verificación; condiciona R5 a las condiciones de §2 y a la decisión sobre `source_id_transition`.
5. Mientras tanto R4 permanece **no validada** con estos pendientes: verificación independiente (0), revisión editorial de duplicados, decisión sobre la línea base de duplicados y confirmación de la ficha de Ticketplus.

## 10. Criterios de aceptación de R4 — evaluación
| Criterio | Resultado |
|---|---|
| Motor MANUAL/off/sin fuentes | ✔ |
| Sin decisiones ni publicaciones nuevas | ✔ (29/12) |
| Sin asociaciones cruzadas / huérfanas | ✔ (0/0) |
| Sin identidades duplicadas / revocadas vigentes | ✔ (0/0) |
| Sin cambios editoriales no autorizados (huellas) | ✔ |
| Retenciones R3 protegidas | ✔ (2, mismos registros, sin candidata/vínculo) |
| Vínculos nuevos sincronizados transaccionalmente | ✔ (n/a: 0 vínculos nuevos; 0 sin sincronizar) |
| Compatibilidad con R3b (salida 0, ≤ 10 retenciones) | ✔ la ingesta; ✘ el flujo (cobertura) |
| Duplicados ≤ línea base (15) | ✘ 17 (criterio de detención) |
| Verificación independiente del lote | ✘ no ejecutada |
**R4: no validada.**

## 11. Hechos de seguridad
No se leyeron secretos; no se usó producción; no se escribió en staging salvo la propia ejecución autorizada; archivos de evidencia 0700 en `~/RadarRisas-backups/staging/` fuera de Git.
