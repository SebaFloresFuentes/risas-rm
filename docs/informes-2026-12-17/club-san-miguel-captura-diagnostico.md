# Club San Miguel — captura de diagnóstico (17-12-2026 17:23 UTC, solo lectura, 3 GET)

Complementa `club-san-miguel-diagnostico-4-fallos.md`. Captura local (no GitHub), `capture.mjs` y `captura.json` en `~/RadarRisas-backups/staging/club-san-miguel-diagnostico/` (0700). Destinos validados con la lista cerrada del verificador; sin reintentos; sin código modificado, sin escrituras, sin push. Motor `MANUAL|false|{}`.

## Consumo [C]
3 GET efectivos de 3 (redirección incluida), separados ≥ 3 s (17:23:31.0, :34.4, :37.4), sin 429/403/5xx, sin `Retry-After`, sin parada.

## Hechos [C]
| # | URL | HTTP | DNS | TCP | TLS | 1.er byte | Total | Notas |
|---|---|---|---|---|---|---|---|---|
| 1 | `https://elclubsanmiguel.com/shows` | **301** → `/shows/` | 155 ms | 69 ms | 132 ms (TLS 1.3) | 194 ms | 196 ms | servidor `hcdn`, 795 B; IPv4 públicas 91.108.127.146 y 89.116.213.157 |
| 2 | `https://elclubsanmiguel.com/shows/` | **200** `text/html` | 4 ms | (conexión reutilizada) | — | 62 ms | 71 ms | 11 240 B; **ninguno de los dos marcadores presente** |
| 3 | `https://linktree-premium-production.up.railway.app/api/shows` | **200** `application/json` | 131 ms | 63 ms | 131 ms | 921 ms | 941 ms | 18 493 B; arreglo de **30** elementos, 30 con `activo: true` |
Marcadores que exige el verificador en la página: `https://linktree-premium-production.up.railway.app/api` → **ausente**; `${API_URL}/shows` → **ausente**.

## Qué se comprueba y qué no
1. **La página y la API responden con rapidez desde este equipo** (< 1 s cada una). Esto **no** confirma ni descarta que los ejecutores de GitHub fueran bloqueados o limitados a las 17:09–17:11 UTC: lo único que prueba es que el sitio no estaba caído de forma general a las 17:23 UTC [C]. No se da por establecido ningún bloqueo específico a los ejecutores [I → sin evidencia].
2. **Hallazgo nuevo e independiente de la causa del tiempo agotado [C]:** con la respuesta actual de la página, el verificador **fallaría igualmente** con `API no confirmada por cartelera oficial` (`source_unavailable_or_invalid`), porque el HTML ya no contiene los marcadores. Esta madrugada (02:03 UTC) los mismos pares sí verificaron, de modo que el HTML contenía los marcadores entonces [C por el resultado `verified`]: o el sitio cambió entre las 02:03 y las 17:23 UTC, o sirve contenido distinto según el cliente o la caché [I]; **la fecha y la naturaleza del cambio no son determinables** con estas capturas. (El cuerpo de la página no se guardó en el disco: no se puede inspeccionar dónde están ahora los marcadores sin otra petición.)
3. **Redirección:** `/shows` ahora redirige 301 a `/shows/` [C]. El verificador sigue hasta 2 redirecciones, por lo que cada par consumiría 2 GET y no 1; los 4 fallos del ciclo 1 consumieron 1 GET cada uno y se cerraron a ~10 s, lo que concuerda con un tiempo agotado en la **primera** petición, anterior a la redirección. Si la redirección es nueva o no, no se puede decir.
4. La API está sana y es la que usa `discover` (30 registros, todos activos), coherente con las 27 observaciones de hoy.

## Revisión del diagnóstico anterior
| Hipótesis | Estado ahora |
|---|---|
| Disponibilidad de la página (tiempo agotado a las 17:09–17:11) | Sigue siendo la causa de **esos** 4 cierres [C: 4 × ~10,2 s con 1 GET]; la causa del retraso (sitio, ruta de red o ejecutor) **no** se pudo reproducir: hoy responde en < 0,2 s. Causa raíz: no determinada |
| Cambio de estructura del sitio | **Antes descartada como causa de los 4 fallos; sigue sin causarlos, pero aparece como un segundo problema latente real** (marcadores ausentes hoy) [C] |
| Redirecciones/URLs | Hay una redirección 301 `/shows` → `/shows/` [C]; no explica los 4 cierres |
| Extracción, reglas, datos incompletos | Sin cambios (descartadas) |
Consecuencia: aunque el sitio fuera fiable, **el próximo ciclo también dejaría a Club San Miguel en `unavailable`** mientras el HTML no contenga los marcadores. Fallo seguro (no hay `verified` sin evidencia).

## Implicaciones de tocar la comprobación de la página (evaluar antes de cualquier cambio; nada modificado)
- Función de la comprobación: ata la API de un alojamiento de terceros (`railway.app`) a la página oficial del recinto; sin ella, la API se aceptaría sin demostrar que el club la usa. **Eliminarla o debilitarla reduciría la independencia de la evidencia y no se recomienda.**
- Opciones posibles, en orden de menor riesgo: (A) no cambiar nada y aceptar `unavailable` hasta que cambie la página (sin coste, sin verificaciones de Club San Miguel); (B) tras una captura adicional autorizada (≤ 2 GET, guardando el HTML) localizar dónde están los marcadores ahora (p. ej. un script propio de la página) y, si es el mismo dominio y se puede validar con la lista cerrada, **ampliar** la comprobación para buscarlos también ahí (más peticiones: +1–2 GET por par, que cuentan en el presupuesto de 100/40); (C) rediseñar la señal de identidad de esta fuente (decisión mayor, con pruebas y paridad). En todos los casos: rama aparte, pruebas, sin tocar Comedy Pass.
- Recomendación: **(A) por ahora**, y proponer (B) solo si el propietario valora tener Club San Miguel verificable antes de los siguientes ciclos.
