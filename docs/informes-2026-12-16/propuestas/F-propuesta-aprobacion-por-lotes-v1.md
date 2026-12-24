# F — Propuesta mínima: aprobación por lotes y filtros para v1.0 (NO implementada)

17-12-2026. Etiquetas: **[C]** comprobado en el código/datos; **[P]** propuesta. Sin migraciones ni rediseño del panel.

## 1. Estado actual [C]
`app/admin/page.tsx` lista `event_candidates` de a 50 con filtros solo por estado y texto; cada ficha se aprueba una a una con `publishCandidate` (`app/admin/actions.ts`) → RPC `publish_event_candidate_reviewed_v1(p_candidate_id, p_duplicate_reviewed)`, con confirmación y validaciones en base de datos (campos obligatorios, duplicados confirmados, serialización). Los avisos de "posible coincidencia" se detectan por texto en `editorial_notes`; los datos faltantes ya se calculan en `CandidateEditor`.

## 2. Alcance mínimo [P]
1. **Filtros (parámetros de URL, solo SQL de lectura ya permitida por RLS):** fuente (`ticket_provider`), estado (ya existe), completitud (completa / falta X), posible coincidencia (nota `possible_match`/«posible coincidencia»), contradicciones/aviso de año (notas «verificar antes de publicar», «Revisión histórica requerida», `reused_url`), y «revisar primero / apto para lote».
2. **Columna "Falta":** lista corta (artista, espectáculo, hora, recinto, comuna, enlace) reutilizando el cálculo existente; fila en ámbar si falta algo.
3. **Selección múltiple** (casillas) **solo en el filtro «apto para lote»**; máximo 20 por envío.
4. **«Aprobar seleccionadas»:** una Server Action que, **por cada id y en serie**, llama la misma RPC `publish_event_candidate_reviewed_v1` con `p_duplicate_reviewed=false`. Sin atajos ni RPC nueva: todas las validaciones y el serializado de la base se conservan por ficha. Revalida las rutas una sola vez al final.
5. **Resultado individual:** tabla «aprobada / rechazada por la base (mensaje) / error» por ficha; un error no detiene el resto; las aprobadas son definitivas (no hay reversión masiva) y el resumen indica cuántas y cuáles quedaron pendientes.
6. **Exclusión de conflictos sin resolver** (control en servidor, no solo en pantalla): se rechaza del lote (y se informa) toda ficha con cualquiera de: datos obligatorios faltantes; nota de posible coincidencia; mismo artista+fecha+hora+recinto que otra ficha pendiente/aprobada; mismo `source_record_id` con otra fecha u hora; aviso de año inferido o de revisión histórica; fecha ya iniciada. Esas fichas solo pasan por la revisión individual existente (con `p_duplicate_reviewed` explícito).
7. **Confirmación:** lista de las N fichas (artista, fecha, hora, recinto) y casilla «las revisé» antes de enviar.

## 3. Qué NO incluye [P]
Sin migraciones, sin aprobación automática, sin cambiar el motor (MANUAL), sin rediseño, sin lote de rechazo/duplicado en v1.0 (opcional después), sin confiar en el cliente (el servidor recalcula la aptitud con una consulta de lectura).

## 4. Tamaño y riesgo [E]
Cambios acotados a `app/admin/page.tsx` y `app/admin/actions.ts` + un componente cliente pequeño; ~1 jornada con pruebas unitarias del criterio de aptitud (función pura, testeable sin base). Riesgo principal: un criterio de «apto» demasiado laxo; mitigación: lista de exclusión del punto 6 y revisión de una muestra antes de usarlo. Impacto esperado: solo mejora la carga de las **~19 fichas simples** de hoy (C1a) y las C1b tras revisión individual; **no reduce** las ~134 complejas, que dominan la carga.

## 5. Carga inicial vs. recurrente [E; a calibrar con E2]
- **Inicial (una vez):** 172 futuras reales a 18-12 (C1a 19, C1b 35, C2 82, C3 15, C4 5, C5 16). Rechazar/archivar por lotes lo no publicable (p. ej. C2/C3) podría ser tan valioso como aprobar; eso es una decisión aparte.
- **Recurrente:** 10–13 incorporaciones/día en staging (incluye pruebas y respaldos; sin dato de régimen estable) × tiempos reales que mida E2. Con los supuestos previos (≈ 27–36 min/día) se excede el objetivo de 15 min/día; el lote solo ayuda en la fracción simple (≈ 11 % de hoy).
- **Palanca mayor (no propuesta aquí, decisión suya):** reducir la entrada de fichas sin artista o con duplicado probable en la ingesta (las C2/C3 son 97 de 172) en vez de acelerar su aprobación.
