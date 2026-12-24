# Hallazgos (solo registro; sin tarea de desarrollo): funciones que cambian de fecha u hora conservando su id de origen

Casos: **Chiqui Aguayo** (Palermo `yngp…`) y **Don Carter** (Palermo `rb8ik…`). Revisión de solo lectura del 16-12-2026: artefactos de R1, R2, R3b y R4, definiciones en staging de `radarrisas_ingest_source_candidate_v2` y `radarrisas_classify_candidate_history_v3`, y consulta de duplicados por id de registro. Etiquetas: **[C]** comprobado; **[I]** inferido o no verificado.

## 1. Qué cambió en la fuente [C]
| Registro | R1 – R3b | R4 | Cambio en la URL de origen |
|---|---|---|---|
| Palermo `yngp…` (Chiqui Aguayo) | 04-01-2027 19:30 | **01-04-2027 19:30** | `…chiqui-aguayo-04-01-2027-1930` → `…-01-04-2027-1930-palermo-teatro-bar` |
| Palermo `rb8ik…` (Don Carter) | 19-12-2026 **20:00** | 19-12-2026 **22:00** | `…-2026-2000-…` → `…-2026-2200-…` |
- En ambos casos el **id de registro se conserva** y la URL de origen cambia de forma coherente con el nuevo dato: parece una **edición/corrección en la fuente**, no dos funciones distintas. [I] En Chiqui, «04-01» ↔ «01-04» sugiere confusión día/mes; en R4 el registro `yngp…` pasó a coincidir con el otro registro `fu61…`, que ya estaba en 01-04-2027 19:30. La intención real de Palermo solo se aclara en la fuente.

## 2. Cómo lo trata hoy el mecanismo [C]
1. **Identidad = (namespace, id de registro, fecha de origen, hora de origen).** La v2 busca la identidad exacta; con otra fecha u hora no hay coincidencia, no hay candidata heredada que enlazar y cae en la ingesta v1: se **inserta una candidata nueva**.
2. La función de historial v3, con el mismo (namespace, id) y fecha/hora distintas, devuelve **`possible_match`** (existe un registro con ese id): es decir, el mecanismo **sí contempla** «mismo registro, otra fecha/hora» y lo marca como posible coincidencia, sin fusionar ni mover la función (coherente con la regla «horas distintas = funciones distintas; nunca fusionar automáticamente»). R4 los clasificó así (`0bfc7327` y `c69e8ca5` → `possible_match`).
3. La candidata anterior (`86cfe42e`, `8d4e8cbd`) **no se toca**: sigue pendiente, con el mismo id de registro, sin marca de reemplazada.

## 3. Brechas observadas (registro, no se propone corregir ahora)
- **G1. Sin relación explícita entre versiones.** Nada vincula la candidata nueva con la anterior ni marca la anterior como «reemplazada/obsoleta»; quien revisa debe descubrirlo (la señal `possible_match` vive en el resultado de la ejecución, no en una relación persistente). [C] por el código revisado; [I] que el panel de administración no la muestre (no se inspeccionó el código del panel).
- **G2. El detector de duplicados no los ve.** `dup_pending_performance` agrupa por artista + fecha + hora + recinto: el caso Don Carter (20:00 vs 22:00) **no** cuenta como grupo; el caso Chiqui sí, pero por el otro registro (`fu61…`), no por el id compartido. [C]
- **G3. La publicación no mira el id de registro.** `radarrisas_publish_candidate_internal_v1` revisa duplicados por fecha del evento publicado y no usa `source_record_id` (texto revisado: no aparece). Un id compartido con otra fecha no activa ninguna alerta propia. [C] sobre el texto; [I] sobre el efecto completo (la guarda de duplicados confirmados y el reconocimiento editorial de posibles coincidencias descritos en AGENTS no se auditaron aquí).
- **G4. Eventos ya publicados.** Si una función **publicada** cambiara de fecha/hora en la fuente conservando su id, el mecanismo crearía una candidata pendiente (como arriba) pero el evento publicado no se marcaría ni se actualizaría. [I] derivado de la lectura; hoy no hay caso real: las 29 decisiones y 43 eventos no cambiaron.
- **G5. Registros múltiples con el mismo id y distintas fechas** ya existían (cuatro pares pendientes a 16-12: `cpodu…` 20:00/22:30, `wbz8…` 16:15/19:15 en la misma fecha, `rb8ik…`, `yngp…`, y un id de Ticketplus con 10-12-2026 y 13-01-2027). Puede haber más sin detectar con esta consulta (solo pendientes con id).
- **G6. URL reutilizada por Ticketplus** para otra fecha (ficha «10 de diciembre» hoy es del 13 de enero): refuerza que ni la URL ni el slug identifican la función.

## 4. Conclusión provisional (sujeta a su revisión editorial)
Para **cambios de fecha/hora con el mismo id**, el mecanismo es **conservador y consistente con las reglas** (separa registro y función, no fusiona, deja `possible_match`), pero **no ofrece un tratamiento de ciclo de vida** (obsoleta/reemplazada, aviso sobre publicadas, relación entre versiones). Eso explica por qué R4 dejó dos candidatas pendientes para cada caso. No es un defecto de la sincronización E1 ni de D5; es una **brecha de diseño** a decidir editorialmente. Opciones de decisión, sin abrir desarrollo: (a) tratarlo como proceso editorial (rechazar/archivar la versión obsoleta tras verificar en la fuente); (b) documentarlo como riesgo conocido para el lanzamiento; (c) evaluarlo más adelante, fuera del camino crítico de R4.

## 5. Qué conviene verificar en la fuente al revisar las fichas
Chiqui: ¿existe en Palermo una función el 04-01-2027 (y fue sustituida) o fue una errata? ¿`fu61…` y `yngp…` son entradas distintas el 01-04-2027? Don Carter: ¿19-12-2026 a las 20:00, a las 22:00 o hay dos funciones? Estos puntos están marcados en las fichas del revisor (A).
