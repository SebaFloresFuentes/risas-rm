# Club San Miguel — diagnóstico de los 4 fallos del ciclo sombra 1 (solo lectura, sin nuevas peticiones)

17-12-2026. Investigación independiente: no bloquea los siguientes ciclos de Comedy Pass. Fuentes: artefacto `risas-rm-shadow-verifier-25-1` (evidencias, `requests.ledger`, `summary.json`), historial de verificaciones y observaciones en staging (consultas de lectura), registro de `discover` y código de `verifySourceObservation` (commit `7c7c6ca`). Sin peticiones externas, sin cambios de código.

## Hechos [C]
1. Los 4 pares (IDs de origen `…c843`, `…c844`, `…c845`, `…c84a`; funciones del 17, 18 y 19-12) dieron `unavailable: source_unavailable_or_invalid`, `fetchedHost=elclubsanmiguel.com`, `attributes` vacíos. No hay `mismatch` ni `verified`.
2. **Cada par consumió exactamente 1 GET** (4 en total, ledger a las 17:09:16, 17:10:00, 17:10:29 y 17:11:37 UTC): ninguno llegó al paso 2 (la API) ni siguió una redirección (una redirección habría sumado un 2.º GET).
3. **Tiempo de la petición hasta el cierre del par: 10 411, 10 146, 10 243 y 10 275 ms**, es decir el límite de 10 s de espera (`timeoutMs`) más una pequeña sobrecarga, en los cuatro casos.
4. Flujo del verificador para esta fuente: (a) GET de `https://elclubsanmiguel.com/shows`; (b) comprobar que el HTML cita la API; (c) GET de `…railway.app/api/shows`; (d) comparar. Cualquier excepción en (a)–(d) se reduce a `source_unavailable_or_invalid`.
5. Historial: Club San Miguel verificó correctamente (`verified`, vía la API) los días 1, 8, 14, 15 y 16 de diciembre y hoy a las 02:03 UTC (4 de 4, recuperación B, mismo código de verificación de esta fuente). Primer fallo: 17:09 UTC de hoy.
6. En el mismo ciclo, el descubrimiento (`discover`, 17:00–17:07 UTC) leyó **la API** de Club San Miguel con éxito: 30 registros, 27 observaciones, 0 errores. El host de la API respondía desde los ejecutores de GitHub minutos antes. `discover` no lee la página `/shows`.

## Diagnóstico por hipótesis
| Hipótesis | Veredicto | Razón |
|---|---|---|
| Disponibilidad de la fuente (página `/shows`) | **Causa más probable [I]** | 4 de 4 peticiones agotaron los 10 s sin respuesta, con un solo GET cada una |
| Redirecciones o URLs | Descartada [C] | 1 GET por par; una redirección habría consumido un 2.º GET; la URL es la misma de las verificaciones exitosas anteriores |
| Cambio de estructura del sitio | Descartada como causa de estos fallos [C] | el análisis del HTML no se ejecutó: el cierre ocurrió por tiempo, no por falta de marcadores. Un cambio de estructura daría fallo rápido (< 1 s) con 1 GET |
| Extracción de datos (`discover`) | Descartada [C] | la API se leyó bien y produjo 27 observaciones con ID |
| Reglas del verificador | Descartada como causa [C] | las reglas de comparación no llegaron a ejecutarse; el mismo código verificó 4/4 esta madrugada |
| Información incompleta de los espectáculos | Descartada [C] | las 4 observaciones tienen fecha confirmada, hora e ID de origen |
**Lo no determinable sin una petición nueva:** si el tiempo se agotó en la resolución DNS, en la conexión o en la respuesta del sitio (el verificador no distingue los tres: cada uno cuenta como `source_unavailable_or_invalid`), y si fue una caída transitoria de `elclubsanmiguel.com`, un bloqueo/limitación hacia los ejecutores de GitHub o lentitud sostenida. Que la página sea una aplicación de una sola página servida por un alojamiento aparte de la API es una observación de diseño [I].

## Observación de diseño (sin cambios propuestos todavía)
El verificador depende de la página HTML solo para confirmar que cita la API; los datos útiles vienen de la API, que `discover` consulta directamente. La página es por tanto un punto único de fallo con poco valor probatorio y, en este caso, la causa de 4 `unavailable`. El cierre seguro funcionó como diseñado (no se produjo `verified` sin evidencia).

## Propuesta de siguientes pasos (nada ejecutado; requieren autorización)
1. **Captura de diagnóstico, ≤ 3 GET** en local, ≥ 3 s, solo `elclubsanmiguel.com/shows` (y, si responde, la API `railway.app/api/shows`), registrando tiempos de DNS, conexión y primer byte, estado, redirecciones y presencia de los marcadores; sin reintentos si hay limitación. Distingue «sitio caído/lento» de «bloqueo a ejecutores».
2. Solo si 1 muestra la página sana y un fallo solo en GitHub: documentar y decidir (reintento acotado en un ciclo posterior, mediante una rama separada; o evaluar si la comprobación de marcadores aporta algo). **No** se cambia el código antes de ese diagnóstico.
3. Mientras tanto, Club San Miguel queda con 0 verificaciones vigentes nuevas del ciclo 1; los 4 pares seguirán siendo candidatos en el próximo lote (el estado `unavailable` se reintenta tras 6 h).
