# H — Diseño del verificador de Comedy Pass con la API pública de WooCommerce (NO implementado)

17-12-2026. **[C]** comprobado con datos locales y una simulación; **[P]** propuesta; **[I]** por validar. Simulación: `scratchpad/sim/sim.mjs` sobre las 146 fichas del artefacto de R4 y el catálogo de la API descargado ayer (sin peticiones nuevas).

## 1. Qué cambia y qué no
Hoy `verifyComedyPassListedPerformance` exige que la ficha aparezca en `/santiago/` (15 de 28 visibles, sin paginación). **Solo se reemplaza esa prueba de vigencia**; se conservan: ficha HTML (canonical, título único, un día/mes y una hora, descripción sin contradicciones, contexto de comedia, recinto en el título, geografía por catálogo o comuna explícita, guardia de página histórica, ID de producto D5), expiración de 24 h, hash de observación, principal separado, `publicationAuthority:false` y límites del lote.

## 2. Endpoints permitidos (lista cerrada, mismo origen `https://comedypass.online`, HTTPS, DNS público fijado, sin redirecciones a otro host)
1. `GET /tienda/<slug>/` — ficha (ya existe).
2. `GET /wp-json/wc/store/v1/products?include=<ids>&per_page=<n≤50>` — **una sola petición por lote** con los IDs de los pares seleccionados **y los de sus hijos** (productos agrupados); respuesta máx. 512 KB (típico: 40 productos ≈ 250 KB). [I] hay que comprobar con 1 GET autorizado que `include` funciona en este sitio; alternativa: `GET /products/<id>` por par (≤10 por lote).
Nada más: ni `/santiago/`, ni categorías, ni `admin-ajax.php`, ni POST. Parámetros de consulta en lista blanca. Cambiar `allowedSourceUrl` es un cambio de frontera de seguridad: pruebas de rechazo (otro host, otro path, otro método, redirección, tamaño, content-type) y decisión suya antes de implementarlo.

## 3. Reglas de verificación con la API
- **Identidad inequívoca:** `observation.source_record_id` (ID primario de WooCommerce) **debe** ser igual a `id` de la API, y `slug`/`permalink` iguales a la URL canónica. Sin ID de origen (6 de 146) → `unavailable: source_identifier_not_confirmed`; **nunca** identidad solo por slug.
- **Existencia y publicación:** el producto debe venir en la respuesta (la API solo entrega publicados) y no estar protegido por contraseña.
- **Título/fecha/hora:** el `name` de la API (decodificado) debe ser igual al `h1` de la ficha y a la observación; un único día/mes y una única hora (regla actual; el año sigue siendo inferido, nunca explícito).
- **Recinto y comuna:** solo del título/descripción y del catálogo de recintos verificados (regla actual). **Las categorías (`santiago`, `comedy-restobar`, `regiones`) no cuentan como ubicación**: p. ej. «Tirotallas · Happy People» está en `regiones` pero es Providencia, y 47 fichas de recintos fuera de la RM caen en `regiones`.
- **Vigente ≠ disponible:** *vigente* = producto publicado + venta abierta (simple: `is_in_stock` y `is_purchasable`; agrupado: ver abajo) + próxima ocurrencia + guardia histórica. *Disponibilidad* (`available/limited/sold_out/unknown`) **no se deriva**: sin año explícito queda `unknown` (0 de 146 tienen año). El stock se guarda solo como evidencia; un producto agotado no se declara `sold_out` ni se verifica como vigente → `unavailable: product_not_on_sale`.
- **Agrupados y variantes (44 de 146):** el padre no es comprable; sus hijos son tipos de entrada (p. ej. «GENERAL», «2 x $8000»). Se exige que **todos** los hijos vengan en la respuesta (`variants_incomplete` si falta alguno) y que al menos uno tenga venta abierta; ninguna variante crea precio mínimo ni fecha. Una función por producto: varias fechas/horas en el título → `partial_date_or_time_ambiguous` (sin cambio); «segunda función» es otro producto/ID.
- **Errores y límites:** HTTP ≠ 200, JSON inválido, lista incompleta, >512 KB, 429/5xx o tiempo agotado → `unavailable` (`source_unavailable`), 1 reintento con espera moderada, sin tocar el último estado confirmado. No hay paginación propia: el tope por lote (≤10 pares de Comedy Pass + hijos) cabe en una página (`per_page=50`); si la respuesta trae menos IDs que los pedidos → `variants_incomplete`/`product_not_found` por par.
- **Reutilización en el lote:** una respuesta API en caché para todos los pares (como hoy el listado) y la ficha HTML ya descargada; costo: **+1 GET por lote** (hoy el listado también es 1), sin cambio en el máximo de 10 por fuente ni en 3 s entre peticiones.
- **Independencia:** la API es el **mismo proveedor**. Se registra como `independence: same_provider`; no es segunda fuente ni corroboración E2 (el evaluador ya exige fuentes distintas). Sigue siendo evidencia de la propia fuente (E1 oficial), no más.
- **Compatibilidad:** mantener la prueba del listado como vía alternativa (`listing OR api`) evita regresiones si la API falla; si prefiere un único criterio, se retira el listado (decisión suya).

## 4. Simulación sobre las 146 fichas [C, con las salvedades del punto 5]
| Nivel | Resultado |
|---|---|
| **Cobertura potencial** (pasan identidad, título único, venta abierta y geografía RM) | **89 de 146 (61 %)** vs. 15 (10 %) con el listado |
| Bloqueos (no excluyentes) | comuna no confirmada 47 (casi todos recintos fuera de la RM: Viña, Antofagasta, Temuco…; exclusión correcta) · título sin «HRS» 10 (3 en la RM) · sin ID de origen 6 · recinto no está en el título 2 · descripción contradice la fecha 1 |
| **Venta abierta** | 140/146 (44 agrupados: todos con hijos completos; 1 potencialmente verificable queda agotada) |
| **Verificaciones exitosas** por lote | tope 10 por fuente (límite vigente), no 89 |
| **Disponibilidad confirmada** | **0**: ninguna ficha tiene año explícito → `unknown` |
| **Elegibilidad** (informativa) | hoy solo **3 de 82** candidatas de Comedy Pass pendientes tienen identidad `source_record`; 54 `ambiguous`, 25 `unknown`; la cota superior del beneficio es baja mientras no se resuelva identidad y artista [E] |

**Las 10 verificaciones del lote B (mismas fichas):**
| Resultado B | Motivo B | Con API (simulado) |
|---|---|---|
| no disponible ×5 | `not_in_active_city_listing` (3 Comedy Restobar simples, 1 agrupado, 1 agrupado «regiones» = Happy People, Providencia) | **5 pasan** (todas con ID, venta abierta, comuna Providencia) |
| no disponible ×3 | `partial_date_or_time_ambiguous` (títulos sin «HRS»: Villegas, Mauricio Palma ×2) | siguen no disponibles (regla de hora, otra causa) |
| no disponible ×1 | `geography_unconfirmed` (Alma Chilanga, sin comuna) | sigue |
| verificada ×1 | La Cantera (Ñuñoa) | sigue |
**Total: 1/10 → 6/10 [C potencial]**; no se renovó ni ejecutó ninguna verificación real.

## 5. Límites de la simulación
Usa el JSON de la API y el descubrimiento, **no** el HTML de las fichas: no simula la guardia de página histórica (fecha de publicación) ni el canonical; son controles que se mantienen y podrían bajar la cifra. La clasificación de comunas replica `resolveVenue` y el catálogo, no la ejecución real del verificador.

## 6. Opcional aparte (no incluido)
El 10 % restante de bloqueo por título «19:30 COMEDY RESTOBAR» sin «HRS» es una regla de hora, independiente de la API; su cambio afectaría el diseño de las 3 fichas RM y se decide por separado.

## 7. Plan si lo aprueba [P] (no se ejecuta ahora)
Implementación local con pruebas (rechazos de allowlist, identidad por ID, grupos, errores, tamaño, caché por lote, `same_provider`) ≈ 1 jornada; 1 GET de comprobación de `include`; validación en staging con un despacho autorizado (mismos topes y `staging-verifier`); sin producción (la promoción sigue bloqueada). No debe tocar extractores ni la política MANUAL del motor.
