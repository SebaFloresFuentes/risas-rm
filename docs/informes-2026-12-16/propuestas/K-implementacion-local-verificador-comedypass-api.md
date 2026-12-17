# K — Implementación local del verificador de Comedy Pass con la API pública (SIN commit)

17-12-2026. Worktree `~/Desktop/risas-rm-cpapi`, rama `local/cp-api-verifier` (desde `c30bfe4`). El checkout principal no se tocó (sus 22 entradas intactas). **Sin commit, push, despachos, migraciones ni escrituras remotas.**

## Cambios (4 archivos modificados, 2 nuevos)
- `scripts/lib/independent-source-fetch.mjs`: `allowedSourceUrl` admite **solo** `https://comedypass.online/wp-json/wc/store/v1/products?include=<1–20 IDs numéricos>&per_page=<1–20>`; cualquier otra ruta bajo `/wp-json`, `/wp-admin`, `/wp-login` o `xmlrpc`, otros parámetros, `http`, puerto, credenciales, `#`, rutas de producto único o mayúsculas se rechazan; la ruta no existe para las demás fuentes.
- `scripts/lib/comedypass-store-api.mjs` (nuevo): constructor de URL (IDs únicos, ≤ 20), analizador estricto (arreglo; solo IDs pedidos; sin duplicados; campos mínimos) y `evaluateComedyPassApi` → `open | closed | contradiction | unavailable`.
- `scripts/lib/independent-source-verifier.mjs`: `loadComedyPassApi` (≤ 2 GET por observación: el producto y, si es agrupado, sus opciones; `maxBytes` 512 000, `maxRedirects` 0, solo `application/json`, cualquier fallo = hueco técnico), la vigencia pasa a `listing OR api` y el orden de lectura es **API primero y cartelera solo si la API no decide**; `verifyComedyPassListedPerformance` gana un 5.º parámetro opcional (sin él se comporta igual que antes).
- `scripts/verify-independent-{source,batch}-staging.mjs`: el módulo nuevo entra en el hash de versión del verificador.
- `scripts/tests/comedypass-store-api.test.mjs` (nuevo, 14 pruebas).

## Condiciones del propietario
| Condición | Cómo se cumple |
|---|---|
| Lista cerrada de dominio, ruta y parámetros | `allowedSourceUrl` + 18 URLs rechazadas en pruebas |
| Redirecciones, tamaño, tiempos, peticiones | `maxRedirects: 0`, 512 KB, tiempo de espera de la lectura existente (10 s), ≤ 2 GET de API por par; intervalo de 3 s y topes del lote sin cambios |
| ID de origen = ID de la API = slug = permalink canónico = `postid` + botón de compra (D5) | sin ID → `source_identifier_not_confirmed`; conflicto → `mismatch` |
| Guardia histórica, canonical, caducidad 24 h, `publicationAuthority:false` | sin cambios (pruebas de regresión) |
| `same_provider`, no evidencia independiente para E2 | resultado con `independence: same_provider` y marca en el extracto; el evaluador exige fuentes distintas |
| Categorías y stock no confirman ubicación ni vigencia | las categorías no se leen; el stock solo puede **cerrar** (agotado/no comprable → `product_not_on_sale`), nunca confirma disponibilidad; geografía sigue por catálogo/comuna explícita |
| Agrupados: la opción corresponde a la función | las opciones deben estar en `grouped_products` **de ese producto**, todas presentes y de tipo simple, sin otra fecha en su nombre (`variant_function_conflict`); al menos una con venta abierta |
| `listing OR api` nunca ignora contradicciones | identidad, título, fecha/hora/descripción o cierre de venta prevalecen sobre la cartelera; la ausencia en una página paginada no es contradicción |
| `unknown` sin evidencia suficiente | la API ausente, incompleta o no decidida deja `unavailable`; nunca escribe disponibilidad |

## Resultados [C]
- `npm test` **450/450** (436 + 14 nuevas; `workflow-separation` 28/28), `npm run lint` limpio, `npx tsc --noEmit` 0 errores, `npm run build` OK (variables de entorno ficticias; no se leyó ningún `.env*`). Sin cambios de workflows ⇒ sin `actionlint`.
- **3 GET públicos** de comprobación (con `include`): una ficha agrupada con sus 2 opciones (200, JSON, 17,5 KB), un ID inexistente junto a uno real (devuelve solo el real) y la ruta de producto único (200; **no** se permite en el verificador). Sin redirecciones; encabezado `application/json`.
- **Simulación con la función real** sobre las 146 fichas (HTML sintético a partir de la API; sin guardia histórica ni `canonical` reales):
| Nivel | Antes (cartelera pág. 1) | Después (`listing OR api`) |
|---|---|---|
| **Cobertura potencial** (verificarían) | 12 | **87 (60 %)**: 75 por API + 12 por cartelera |
| Bloqueos restantes | — | geografía no confirmada 39 (casi todo fuera de la RM), título sin «HRS» 10, sin ID de origen 3, recinto 2, descripción 3, agotado 2 |
| **Verificaciones exitosas** por lote | ≤ 10 | **≤ 10 por fuente** (tope vigente; 6 de los mismos 10 del lote B) |
| **Disponibilidad confirmada** | 0 | **0** (ninguna ficha tiene año explícito; el stock no se publica como disponibilidad) |
| **Elegibilidad** | sin cambio | **sin cambio**: la evaluación exige que la **observación** traiga `active_upcoming_listing` (afirmación del extractor, solo 15/146 la tienen; `…_informational_evaluator.sql`, línea 40/98); la verificación nueva no la sustituye. Mejorarla exigiría cambiar el extractor o el evaluador (decisión aparte) |
- **Lote B (10)**: 1 → **6** verificarían: los 5 `not_in_active_city_listing` pasan (API, venta abierta); siguen no disponibles 3 `partial_date_or_time_ambiguous` (títulos sin «HRS») y 1 `geography_unconfirmed`.
## Pendiente para validar de verdad
Una verificación real en staging (despacho autorizado + `staging-verifier`) para comprobar guardia histórica y `canonical` sobre HTML real; nada de eso se ejecutó. CATEG-01 4a sigue pendiente de esa validación.
