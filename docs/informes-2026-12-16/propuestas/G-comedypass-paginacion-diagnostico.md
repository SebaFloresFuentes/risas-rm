# G — Comedy Pass: paginación de la cartelera de Santiago (diagnóstico; sin cambios de código)

17-12-2026 ~03:00Z. **8 GET públicos** a `comedypass.online` (1 a `/santiago/`; 1 a `/wp-json/wc/store/v1/products?per_page=1`; 1 a `/products/categories`; 3 de `products?per_page=100&page=1..3`; 3 s entre peticiones, UA identificado, sin cookies ni POST). Cruce solo local con el artefacto de R4. Nada se escribió ni se renovó.

## Hallazgos [C]
1. **Mecanismo:** `/santiago/` es una grilla Elementor «Essential Addons» con botón **«MOSTRAR MÁS SHOWS»** (carga por AJAX, **POST** a `admin-ajax.php`; no lo ejercí porque autorizó solo GET): 15 productos por página, **28 en total, 2 páginas**. No hay `rel=next` ni URL `/page/2`. El verificador actual lee solo la página 1 (15 de 28).
2. **Catálogo completo vía API pública (GET):** WooCommerce Store API (`/wp-json/wc/store/v1/products`): **251 productos** (207 simples, 44 agrupados), 3 páginas de 100; categoría `santiago` = **28** (27 con stock), `comedy-restobar` = 68, `regiones` = 48 entre las 146 descubiertas.
3. **De las 146 fichas descubiertas:** pág. 1 de `/santiago/`: 15; categoría `santiago` completa (pág. 1 + 2): **28**; `santiago ∪ comedy-restobar`: **96**; solo `regiones`: 48; **sin stock según la API: 6** (5 de las 131 ausentes de la pág. 1).
4. **Los 131 ausentes de la pág. 1:** 13 aparecen en la pág. 2 de la cartelera (categoría `santiago`); 67 + 3 están en categorías de recinto/artista (la gran mayoría `comedy-restobar`, Providencia) que **no figuran en `/santiago/` por diseño del sitio**; 46 + 2 son `regiones` (incluye comunas de la RM como Melipilla o Peñaflor, a evaluar por comuna); **sin stock: 5 de 131**. **Ninguno puede declararse inactivo por no estar en la pág. 1**: 126 de 131 están en stock en la API.
5. **Lote B (10 no disponibles):** los 5 `not_in_active_city_listing` son 3 `comedy-restobar` simples, 1 `comedy-restobar` agrupado y 1 `regiones` agrupado; **todos con stock y 4 comprables; ninguno está en la categoría `santiago`**. Paginar `/santiago/` **no habría arreglado ninguno de los 5**. Los otros 5 fallos son de reglas de título (3), comuna (1) y uno verificado.
6. **¿Falsos negativos de disponibilidad?** No en el sentido de escribir `sold_out`: el resultado es `unavailable` de la verificación (sin evidencia), que por regla mantiene `unknown` y no sobrescribe estados confirmados. Sí hay **falsos negativos de verificación**: productos reales y vigentes sin posibilidad de verificarse por usar una página que no es el catálogo.

## Conclusión [I]
El límite de una petición no es la causa principal; lo es el **criterio**: «aparece en la cartelera de Santiago» no equivale a «está vigente en la RM». Techo actual ≈ 10 % (15/146); con paginación completa ≈ 19 % (28/146); con la API pública y categorías `santiago`+`comedy-restobar` ≈ 66 % (96/146), y más si se evalúa comuna.

## Alternativa mínima [P] (no implementada; cambio aparte, con autorización)
- **A (mínima):** mantener `/santiago/` pero exigir también la 2.ª página → +13 fichas (≈ 19 %). Requiere POST AJAX (frágil, nonce); **no recomendada**.
- **B (recomendada):** reemplazar la prueba de «listado» por la **Store API pública** del mismo origen: 1 petición al producto (`products?slug=<slug>`) por par o 3 de catálogo por lote (caché por lote), exigir producto existente, `is_in_stock`, categoría de la RM (`santiago` o recinto conocido) y coherencia título/URL; el resto de reglas (fecha única, hora, comuna) no cambia. Habría que añadir el endpoint a la lista explícita de dominios/APIs del verificador (decisión de seguridad suya).
- **Impacto operativo de B:** +1 a +3 GET por lote (≈ 0,6–1,6 MB, ≈ +9 s con intervalo de 3 s); dentro de los límites actuales (25 pares, 10 por fuente, 15 min, 3 s). No cambia el máximo por fuente.
- **No hacer:** tratar «no en pág. 1» como inactivo; ampliar `VERIFIABLE_SOURCES`; cambiar extractores.
- **CATEG-01 4a sigue pendiente** hasta su decisión sobre A/B.
