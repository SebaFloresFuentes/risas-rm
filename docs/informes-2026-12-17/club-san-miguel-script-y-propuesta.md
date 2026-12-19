# Club San Miguel — análisis del script de la página y propuesta técnica (SOLO PROPUESTA; nada implementado)

17-12-2026 17:31 UTC. Cierra la investigación de diagnóstico. Evidencia: `~/RadarRisas-backups/staging/club-san-miguel-diagnostico/app.js` (0600) y `cap3-ledger.json`. Sin ejecutar JavaScript (análisis estático de texto). Motor `MANUAL|false|{}`. Sin cambios de código, escrituras, push ni despliegues.

## Petición [C]
**1 GET de 1 autorizado** a `https://elclubsanmiguel.com/shows/app.js?v=20261217.4`: HTTP 200, `Content-Type: application/x-javascript`, 32 774 B (32 765 caracteres), DNS 144 ms, primer byte 194 ms, total 259 ms, servidor `hcdn`, sin redirección, sin `Retry-After`, sin reintentos. Un segundo intento con el mismo guion fue rechazado por el libro de presupuesto (0 peticiones).

## Hallazgos del análisis estático [C]
| Comprobación solicitada | Resultado |
|---|---|
| URL exacta de la API | **Presente:** `const API_URL = "https://linktree-premium-production.up.railway.app/api";` (1 vez) |
| Ruta `/shows` | **Presente:** `` `${API_URL}/shows` `` (2 veces, una en la carga de la cartelera) — son exactamente los dos marcadores que exige hoy el verificador, ahora en el script y no en el HTML |
| La cartelera oficial consume esa API | **Sí, de forma directa:** `cargarCartelera` hace `obtenerListaShows(`${API_URL}/shows`, 10000)` (`fetch` con `AbortSignal.timeout`), filtra por `activo`, usa `fechaHoraISO`, `urlDestino`, `titulo`, y pinta la lista por meses |
Hechos adicionales:
- La página también pide `./ticketealo.php` en paralelo (`Promise.allSettled`) y **combina** ambas listas (`combinarCartelera`): la cartelera visible es API de Club San Miguel + datos de Ticketealo. El verificador compara solo la API; esto ya era así y no cambia el alcance de lo que se verifica (conviene dejarlo documentado).
- Otras llamadas a la misma API: `/apariencia`, `/banner` y `POST /shows/<id>/click`; ninguna relevante.
- El nombre del script cambia con una versión diaria (`?v=20261217.4`): la referencia debe leerse del HTML, no fijarse.
**Conclusión:** la causa del tercer problema queda identificada [C]: la página se republicó hoy (`v=20261217.4`) moviendo la lógica a `app.js`, por lo que los marcadores salieron del HTML [la relación con el cambio de hoy es probable, no probada]. La causa raíz de los 4 tiempos agotados de las 17:09–17:11 UTC sigue **no determinada** y no se atribuye a ningún bloqueo de GitHub.

## Propuesta técnica (conserva todos los controles; para decidir, rama aparte, sin tocar Comedy Pass)
**1. Qué se acepta como «la cartelera oficial cita la API».** Cualquiera de:
 a. (actual) el HTML de `/shows/` contiene los dos marcadores exactos; **o**
 b. (nuevo) el HTML referencia **un único** `<script src>` del **mismo host exacto** `elclubsanmiguel.com` (ruta resuelta contra `https://elclubsanmiguel.com/shows/`, no contra la raíz: error cometido y corregido en la captura B), y ese script contiene **exactamente** `https://linktree-premium-production.up.railway.app/api` y `${API_URL}/shows`.
 Se mantiene: el host de la API fijo, el conjunto de marcadores exacto (sin expresiones flexibles), el comparador de la API intacto y el cierre `unavailable` ante cualquier fallo.
**2. Cambios de seguridad necesarios (con pruebas de rechazo):**
 - `allowedSourceUrl('Club San Miguel', …)`: admitir solo `https://elclubsanmiguel.com/shows/<nombre>.js?v=<versión>` con `<nombre>` = `app` y versión `^\d{8}(\.\d{1,3})?$`; rechazar cualquier otra ruta, consulta, host, puerto, credencial o fragmento.
 - `fetchOfficialSource`: hoy solo admite `text/html`, `application/json` y `application/ld+json`; el script llega como `application/x-javascript`. Admitir los tipos de JavaScript **solo** para esa ruta; límite de tamaño específico (≤ 128 KB; el real es 32 KB), **0 redirecciones**, tiempo de espera 10 s.
 - Extracción del `src` con el analizador HTML ya usado (cheerio), exactamente un script candidato; 0 o ≥ 2 → `unavailable`.
 - Sin ejecutar JavaScript: comparación de texto exacta.
**3. Reutilización de la descarga dentro de cada lote.** Hoy cada par corre en un proceso hijo y repetiría página (301 + 200) + script + API = 4 GET por par (16 para 4 pares de Club San Miguel, 40 para 10). Propuesta: **caché de lote en disco** (`independent-batch/<run>/club-san-miguel-cartelera.json`, 0600, bajo el mismo cerrojo y libro de peticiones): el primer par descarga página, script y API una vez (4 GET); los demás leen la caché sin peticiones. Guardar de cada descarga su hash SHA-256, la URL final y la hora; **válida solo dentro del mismo `runId` y ≤ 15 min**; caché ilegible, corrupta, de otra ejecución o caducada → se vuelve a descargar (y cuenta); lecturas con cerrojo para evitar carreras; los aciertos de caché **no** consumen presupuesto, las descargas sí (100 total / 40 por fuente, redirecciones incluidas, intervalo ≥ 3 s). Con ello 4–10 pares de Club San Miguel cuestan ≈ 4 GET por lote en vez de 16–40.
**4. Pruebas obligatorias:** script en otro host/ruta/consulta → rechazo; HTML sin `src` o con varios → `unavailable`; script sin un marcador o con otra URL de API → `unavailable`; tipo de contenido distinto al permitido → rechazo; script > límite → rechazo; redirección del script → rechazo; caché: acierto sin conexión, caducidad, `runId` distinto, corrupción, concurrencia (varios procesos, una sola descarga); presupuesto contado; `verified` imposible si falla cualquiera de los pasos; hash de versión del verificador actualizado; y regresión: el comportamiento actual con los marcadores en el HTML se conserva.
**5. Riesgos y límites [I].** La evidencia sigue siendo `same_provider` (el club apunta a su propia API); el script cambia a diario de versión y de contenido y podría volver a mover los marcadores (fallo cerrado, no inseguro); los tiempos agotados de las 17:09 podrían repetirse sin relación con este cambio; la cartelera visible incluye datos de Ticketealo que este verificador no cubre.
**6. Plazo y dependencia.** Rama aparte, ~1 jornada de implementación y pruebas más una validación local acotada (≤ 4 GET) antes de pedir push; **no bloquea ni se mezcla** con los ciclos de Comedy Pass (el siguiente ciclo puede despacharse sin ella: Club San Miguel quedaría `unavailable`).

## Estado de Club San Miguel
Hasta que se decida e implemente algo, **permanece `unavailable`** y ningún control se ha flexibilizado. Las verificaciones del ciclo 1 (4 `unavailable`) siguen siendo el último dato.
