# Fase 2a — validación local de los 6 pares pendientes de la Fase 0 (17-12-2026)

Arnés y evidencia (0700, fuera del repositorio): `~/RadarRisas-backups/staging/verificador-cp-api-fase0/fase2a/` (`run.mjs`, `out/requests.json`, `out/responses.json`, `out/meta.json`). Código evaluado: verificador de `origin/codex/fase2-p0` (`e319d9b`). Sin credenciales, sin contacto con staging ni producción, sin escrituras. Motor `MANUAL|false|{}`.

## Consumo [C]
- **16 GET efectivos de 20 autorizados** (incluye 5 redirecciones 301 y 1 respuesta 404); máximo 3 por par (respetado: 3/1/3/3/3/3); intervalo ≥ 3 s; 1,1 MB en total.
- Solo `comedypass.online` (fichas `/tienda/...`, `/wp-json/wc/store/v1/products?include=<id>&per_page=1`, `/santiago/`), validado con la lista cerrada del verificador; sin 429/403/5xx ni `Retry-After`; sin tiempos agotados; sin reintentos; sin ampliar presupuesto. Quedan 4 GET sin usar y **no se usarán** (esta fase queda cerrada).

## Comparación individual
| # | Categoría | Regla que debía verificarse | Resultado real | GET | Veredicto |
|---|---|---|---|---|---|
| 14 | api_grouped | agrupado verifica por API (padre + opciones) | `unavailable: active_listing_unavailable + store_api_unavailable`. La API del padre respondió (grouped, hijos 1220025/27/30, `is_purchasable=false` como corresponde a un padre); faltó la 2.ª lectura de API (opciones) | ficha 301+200 + API padre = 3 (tope por par) | **NO VALIDADO** (tope por par; sin forzar) |
| 15 | agotado_simple | producto agotado ⇒ `product_not_on_sale` | `unavailable: source_unavailable_or_invalid`: la ficha ya no existe (**HTTP 404**) | 1 | **NO VALIDADO** (ficha retirada/no reproducible) |
| 18 | fuera_rm_simple | API abierta no vence la geografía | `unavailable: geography_unconfirmed` (La Serena; API `venta abierta`, ID y slug coinciden) | 3 | **Validado** |
| 20 | fuera_rm_grouped | ídem, agrupado | `unavailable: geography_unconfirmed` (Viña del Mar; padre agrupado con hijos 1214858/76) | 3 (tope; la geografía se resolvió antes de leer las opciones) | **Validado** |
| 23 | ambiguo_simple | título sin «HRS» ⇒ fecha/hora ambigua | `unavailable: partial_date_or_time_ambiguous` (título «…22:30 GYROS BAR – PUNTA ARENAS», sin «HRS») | 3 | **Validado** |
| 26 | sin_id | sin ID de origen no se usa la API | `unavailable: not_in_active_city_listing + source_identifier_not_confirmed`; 0 lecturas de API | 3 (ficha 301+200 + cartelera) | **Validado** |

Todas las fichas con `canonical` coincidente; `datePublished` coherente (jul–ago 2026). Ningún `verified` nuevo ni contradictorio; ningún `mismatch`.

## Discrepancias
1. **Presupuesto lógico real por par = 4, no 3, para agrupados.** Con la redirección 301 de WordPress (`/tienda/slug` → `/tienda/slug/`), un agrupado necesita ficha (2 GET) + API padre + API opciones = **4 GET**; los simples, 3. Las estimaciones K/L (≤ 3 por par, ≤ 30 para 10 pares) contaban lecturas lógicas sin la redirección. Corrección para la Fase 2: Comedy Pass ≤ 10 pares × ≤ 4 = **≤ 40 GET** (≤ 100 en el peor caso del lote de 25).
2. **Pares 14 y 15 siguen sin validar**; en 14 la causa es el tope autorizado de 3 por par (el resultado cerrado `unavailable` es el comportamiento seguro, no una falla), en 15 la ficha retirada. 15 no es reproducible; se puede sustituir por una ficha agotada vigente solo con una nueva autorización y presupuesto.
3. La API de un producto agrupado devuelve `is_purchasable=false` en el padre (esperado); no debe interpretarse como `sold_out`.

## Conclusión
4 de 6 categorías validadas con respuestas reales (#18, #20, #23, #26). Cobertura Fase 0 + 2a: 28 de 30 pares; pendientes #14 (agrupado completo por API) y #15 (agotado real). Esta evidencia no autoriza el despacho de la Fase 2.
