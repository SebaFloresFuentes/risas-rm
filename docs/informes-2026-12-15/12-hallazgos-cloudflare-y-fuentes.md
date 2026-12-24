# Informe 12 — Fuentes oficiales de Luis Slimming, aprobación del 26-11 y coexistencia Worker/cron

Todo en solo lectura. Páginas públicas de Ticketplus consultadas 1 vez cada una (robots.txt no las prohíbe); datos de aprobación de la restauración local aislada del respaldo de las 14:31Z. No se editó ni despublicó nada.

## A. Comparación con la fuente oficial (Ticketplus, 2026-12-15)
| | Distrito San Ignacio | Patio Bulnes |
|---|---|---|
| Título en la fuente | «Luis Slimming / Distrito San Ignacio / 13 de Enero / 20:30 hrs» | «Luis Slimming / Linderos / Patio Bulnes / 22 de Diciembre / 21:00 hrs» |
| `startDate` (fuente) | 2027-01-13T20:30-03:00 | 2026-12-22T21:00-03:00 |
| RadarRisas | 2027-01-13 20:30 ✔ | 2026-12-22 21:00 ✔ |
| Recinto / comuna (fuente) | Distrito San Ignacio, San Miguel (RM) | PATIO BULNES, Buin (RM) |
| RadarRisas | San Miguel ✔ | Buin ✔ |
| Comediante | Luis Slimming (en el título; sin `performer` en JSON-LD) | ídem |
| URL de compra | `…luis-slimming-distrito-san-ignacio-10-de-diciembre-20-30-hrs` (el slug conserva «10 de diciembre»; el contenido es 13 de enero) | `…luis-slimming-linderos-patio-bulnes-22-de-diciembre-22-00-hrs` (el slug dice «22-00»; el contenido dice 21:00) |
| Producto (`productID` JSON-LD) | `e11af9ff-1b07-4b8d-bcf2-b12cbb3a9d33` | `1f05798c-51c0-4303-ab1a-1a07d6253764` |
| Función | una sola por página; no hay ID de función aparte (el `eventId` interno es el slug) | ídem |
| Disponibilidad | `InStock`, 1 oferta, CLP 13.200 (RadarRisas: `available`, 13.200 ✔) | `InStock`, 1 oferta, CLP 16.500 (RadarRisas: `available`, 16.500 ✔) |
| Coincidencia | Sí | Sí |

Conclusión [C]: en ambos casos la **página** (título y `startDate`) coincide con RadarRisas; la discrepancia está solo en el **slug de la URL**, que el organizador no actualizó al cambiar de fecha/hora. Para Patio Bulnes, la evidencia de la página sustenta las 21:00 (la excepción de AGENTS.md suponía la hora de la URL como dudosa); para San Ignacio, el producto `e11af9ff…` comparte URL con la función archivada del 10-12, pero la fuente hoy publica solo la del 13-01. Limitación: no se pudo comparar con el `productID` de la función del 10-12 (la base no guarda `source_record_id` en este esquema), así que «misma ficha reutilizada» sigue siendo una inferencia. Recomendación (decisión suya): considerar levantada la excepción de Patio Bulnes por verificación independiente de la página; no cambiar nada hasta su indicación.

## B. Por qué Patio Bulnes figura aprobado el 26-11 [C/I]
- Candidata `860988f0…` creada por descubrimiento el 26-11 01:55:44Z con hora 21:00 (la de la página), `review_status = approved` a las 02:16:09Z, evento creado en el mismo instante; `editorial_notes` = título original de la fuente (21:00).
- Fue una de **9 aprobaciones en 85 segundos** (02:15:05–02:16:30Z), patrón de aprobación en lote; incluye también a Paloma Salas (`1b568272…`, aprobada 02:15:37Z; su URL dice «13-de-noviembre» y su fecha es 16-12: mismo patrón de URL desfasada).
- La excepción apareció en `AGENTS.md` en el commit `4f86624` (hora del commit 2026-11-25 23:06:37 -0300 = 26-11 **02:06:37Z**), **9 min 32 s antes** de la aprobación. No se determinó cuándo se empujó ese commit ni si el aprobador lo conocía; el commit no estaba en un push verificable en la sesión.
- No existe auditoría del actor de la aprobación: `admin_users` tiene 1 persona, pero la base no registra quién aprobó. **No se atribuye a ninguna persona.**
- Lectura: la excepción ya existía en el repositorio, pero cuando se aprobó el lote la base no tenía ningún bloqueo técnico; la regla era solo documental. Hallazgo para producción: no hay barrera en base de datos que impida aprobar una excepción documentada.

## C. `SCHEDULER_PAUSED` [C]
Implementado y desplegado. El Worker desplegado (código leído en Cloudflare) coincide con `origin/main` e incluye el interruptor; mi análisis previo usó `codex/fase2-p0`, con `scheduler/` desfasado (lo corregí en el informe 9). Mecanismo efectivo de pausa/rollback (de menos a más drástico):
1. `RADARRISAS_EXTERNAL_WRITE_ENABLED=false` o ausente: el bot solo ensaya, no escribe.
2. `SCHEDULER_PAUSED=true` en el Worker (variable en el panel de Cloudflare): no despacha; ping de éxito con `status:"paused"` (el check no alerta).
3. `crons = []` + `npx wrangler deploy` (o quitar los Cron Triggers en el panel).
4. `RADARRISAS_WRITE_ENABLED=false` (apaga también el cron de GitHub).
5. Suspender la instalación de la GitHub App.
Pendiente de verificar: cómo se define la variable sin redeploy (panel) y que no se borre en el próximo `wrangler deploy` (usar `keep_vars`/definirla de nuevo).

## D. Las cinco capas frente al cron de GitHub (código de `main` y Worker desplegado)
1. **`recentRun` (Worker):** salta si hay cualquier ejecución del mismo workflow en `main` dentro de `minGapMinutes` (360/20/25), sea `schedule`, manual o del bot → cubre el solape cron→Worker. **Hueco real:** también cuenta ejecuciones de `schedule` que `coordinate` omitió (`covered_by_external`) o que llegaron muy tarde. Un cron de GitHub retrasado que cae 20–25 min antes de la siguiente franja del Worker lo hace saltar (`skipped_recent_run`) aunque ese cron no ejecutó trabajo: la franja queda sin cubrir hasta el siguiente cron de GitHub (que ya sabemos que falla ~85 % de las veces). No hay duplicado, pero sí posible hueco.
2. **Franja en `run-name` y búsqueda antes del reintento:** cubre reintentos del Worker; no interviene con el cron.
3. **`coordinate` (`decideRun`):** en cron, con `externalPrimary` (solo si `RADARRISAS_EXTERNAL_WRITE_ENABLED=true`) omite si hay una ejecución externa válida y correcta dentro de `coverMinutes` (1200/90/50); sin esa variable el cron nunca se omite (modo ensayo): los dos corren, pero el del bot es de solo lectura. En el bot, valida franja (≤20 min, ≤2 min futura) y descarta duplicados por ID más bajo.
4. **Concurrencia:** en ensayo, el bot usa grupo por `run_id` (paralelo, solo lectura); con escritura externa comparte `risas-rm-commercial-verification` con el cron → serializa; GitHub conserva una pendiente por grupo y cancela las anteriores pendientes (la cancelada no cuenta como cobertura).
5. **Sin reintento de workflows fallidos** y re-ejecuciones solo del actor original (otro actor, incluido el bot, se detiene).
Evaluación: cubren duplicados y escrituras; el hueco de la capa 1 puede afectar la **cobertura** (no la integridad). Recomendación (sin implementar): que `recentRun` ignore ejecuciones `event=schedule` o las valide por título/horas de creación contra la franja, y medirlo durante el ensayo (criterio de éxito: franjas del bot ≥ 90 %).
Además, en ensayo el descubrimiento corre dos veces al día (bot 11:17Z solo lectura + cron 12:17Z con escritura): doble carga sobre las fuentes durante el ensayo.

## Decisiones pendientes (sin intervención en producción)
1. ¿Levantar la excepción de Patio Bulnes por la verificación de hoy, y revisar Paloma Salas contra su fuente (mismo patrón de URL desfasada; no consultada)?
2. ¿Autoriza diseñar localmente el ajuste de `recentRun` (rama aparte, con pruebas) antes del ensayo?
3. ¿Quiere un mecanismo en base de datos que bloquee aprobar candidatas con excepción documentada? (diseño local, sin migración).
