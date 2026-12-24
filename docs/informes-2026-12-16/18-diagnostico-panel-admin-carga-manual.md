# Informe 18 — Diagnóstico de solo lectura del panel de administración y carga manual (v1.0 semiautomático)

Fecha: 16-12-2026. **[C]** leído en el código de este repositorio · **[I]** informado · **[P]** estimación/propuesta mía (supuestos explícitos) · **[NV]** no verificable ahora.
Solo lectura: sin cambios de código, sin consultas a bases remotas, sin push, deploy, workflows ni Healthchecks. Se leyeron `app/admin/*`, `components/admin/*`, migraciones y `STATUS.md`.

## 1. Respuestas
| # | Pregunta | Respuesta | Evidencia |
|---|---|---|---|
| 1 | ¿Aprobación múltiple? | **No.** Cada candidata se aprueba una por una (`publishCandidate` recibe un `id`). Sin casillas ni «aprobar seleccionadas». | [C] `components/admin/PublishButton.tsx`, `app/admin/actions.ts` |
| 2 | ¿Filtro por confianza y verificación? | **No.** Solo estado (`pending/approved/rejected/duplicate`), búsqueda por comediante/espectáculo y paginación de **10** por página. No hay filtro ni columna de nivel de evidencia, verificación independiente, fuente ni completitud. | [C] `app/admin/page.tsx:257-310,388-400` |
| 3 | ¿Muestra por qué requiere revisión? | **Parcialmente.** Aviso ámbar si las notas editoriales contienen «posible duplicado/coincidencia»; lista de campos faltantes (solo dentro de «Editar información»); sección «Identidades por verificar» (máx. 50, con motivo). No muestra evidencias, conflictos (`category_conflict`, fecha, hora), resultado de la verificación independiente ni nivel E1–E4. | [C] `page.tsx:49-52,100-105,361-366,453-462` |
| 4 | ¿Identifica rápido duplicados? | **Limitado.** Estado «duplicate» manual, aviso por texto en notas y una casilla obligatoria «revisé la posible coincidencia» al publicar. La base **bloquea** duplicados confirmados (también en concurrencia) [I, AGENTS.md]; el panel no muestra con qué evento coincide ni permite compararlos lado a lado. | [C] `PublishButton.tsx:184-185`, `actions.ts` RPC `publish_event_candidate_reviewed_v1` |
| 5 | Carga manual | Ver §3. | [P] |
| 6 | ¿Suficiente para v1.0 semiautomático? | **Sí para cartelera ≤ ~100 y ≤ ~10 candidatas/día; no para 200–500 sin una mejora mínima de triaje.** Aprobar sigue siendo seguro (revisión humana + RPC con guardas); el límite es la productividad, no la seguridad. | §3–§4 |

Hallazgos adicionales:
- **Flujo por aprobación:** pulsar «Aprobar y publicar» → casilla «verifiqué» → casilla de duplicado (si procede) → enviar → `window.confirm`. Unas 5 acciones y, para verificar, abrir la fuente y la venta [C].
- **Brecha producción/código [I/NV]:** `supabase/production-migrations.json` no lista la v2 de archivado por hora (`202612070003`) ni el centro de control (`202612010007`); en producción el retiro automático usa el respaldo v1 heredado (`event_date < hoy`) [C, comentario de `archive-finished.mjs`] y la sección «Identidades por verificar» o `/admin/control` pueden no tener sus tablas hasta la promoción. El panel lo tolera con un mensaje, pero **debe comprobarse en la promoción** (`check-production-promotion.mjs`).
- El panel de producción hoy es chico: último recuento comprobado `events 28`, candidatas `approved 25 / pending 1` (08-12) [C, STATUS]; **el actual de producción [NV]** (no consultado).

## 2. Qué automatiza ya v1.0 (sin trabajo manual) [I salvo indicación]
Descubrimiento y extracción diarios; clasificación (CATEG-01 tras integrarse); detección de duplicados y de identidad débil; verificación comercial cada 3 h (y de próximas funciones); actualización de campos comerciales de eventos publicados **sin tocar campos editoriales**; retiro de funciones finalizadas; Healthchecks. El único paso manual es la **aprobación de candidatas nuevas** y la edición ocasional.

## 3. Carga manual: inventario acumulado vs. candidatas diarias [P]
Supuestos: ~2 min por candidata con el flujo actual (abrir fuente, comprobar, 5 acciones) y ~0,5 min cuando solo se marca una candidata «limpia» en un lote (con mejora); una función dura en cartelera ~30 días en promedio. Datos de staging como referencia de flujo [C, STATUS]: **primera ingesta 62 candidatas (R1), luego 10 (R2)**; pendientes acumuladas 279 [C].
| Cartelera activa | **Inventario inicial** (una vez) | **Nuevas por día** (estado estable ≈ N/30) | Trabajo diario hoy | Trabajo diario con triaje por lotes [P] |
|---|---|---|---|---|
| 100 | ~200 min (3,3 h; 10 páginas) | ~3–4 | ~7 min | ~2 min |
| 200 | ~400 min (6,7 h; 20 páginas) | ~7 | ~14 min | ~4 min |
| 500 | ~1000 min (16,7 h; 50 páginas) | ~17 | ~35 min | ~9 min |
- El **inventario inicial** es una carga única que puede repartirse en días (y parte llegará ya aprobada por la cartelera vigente). Lo que decide la sostenibilidad es la **carga diaria**, más los picos (nueva fuente, cambio de formato: 62 en un día).
- Con el flujo actual el costo diario es tolerable hasta ~200 funciones activas; a 500 supera con holgura 30 min/día y no escala con picos.
- **Criterio de aceptación propuesto:** carga editorial ≤ **30 min/día** en promedio semanal y ≤ **60 min** en el día pico, medida con el tiempo real del propietario durante el ensayo.

## 4. Carencias y propuesta mínima (no implementada; congelamiento vigente)
**Carencia crítica solo si la cartelera objetivo supera ~200 activas o si hay picos grandes:** no hay triaje (ni lotes ni motivos visibles).
**Propuesta mínima M1 [P]** (sin migraciones, sin tocar el motor ni la RPC de publicación):
1. **Mostrar motivos y evidencia** en la tarjeta (solo lectura): nivel por atributo, conflictos, estado de la verificación independiente y campos faltantes (datos que la base ya guarda).
2. **Filtro «lista para aprobar»** = completa + sin conflictos + sin coincidencia pendiente + verificada.
3. **Aprobación por lote** con casillas: una acción de servidor que recorre los `id` y llama, uno por uno, a la **misma** RPC `publish_event_candidate_reviewed_v1` (las mismas guardas, bloqueo de duplicados y transacción individual); resumen de aprobadas/rechazadas con motivo; nunca aprueba una con coincidencia sin su casilla.
Tamaño estimado [P]: cambios solo en `app/admin/*` y un componente; 1–2 días con pruebas. **Alternativa sin código:** el propietario revisa en el revisor HTML local (formato de las muestras) y exporta decisiones; aplicarlas de forma masiva sí exigiría una acción administrativa nueva, por lo que no sirve sola.
Recomendación: **no implementar M1 antes de R4 ni de la revisión editorial**; decidir tras medir con la cartelera real de producción cuántas candidatas diarias llegan (con una consulta de solo lectura autorizada). Si el volumen real es ≤ ~10/día, v1.0 sale **sin M1**.

## 5. Veredicto
Las funciones existentes son **suficientes y seguras** para el lanzamiento semiautomático con una cartelera pequeña/mediana; **no cumplen** el objetivo original de no revisar uno a uno cientos de espectáculos: eso depende de M1 o, mejor, de la publicación automática de v1.1 (criterios de abandono en el ROADMAP). Ninguna protección del motor se modifica.
