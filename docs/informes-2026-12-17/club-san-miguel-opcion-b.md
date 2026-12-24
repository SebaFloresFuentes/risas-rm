# Club San Miguel — opción B (HTML de /shows/ y script de la página), 2 GET autorizados

17-12-2026 17:28 UTC, local, solo lectura. Evidencia en `~/RadarRisas-backups/staging/club-san-miguel-diagnostico/` (0700): `shows.html` (HTML completo), `respuesta-404-ruta-incorrecta.html`, `cap2.mjs`, `cap2-ledger.json`. Sin cambios de código, escrituras, push ni despliegues. Motor `MANUAL|false|{}`. **Presupuesto: 2 de 2 GET usados; no hay más.**

## Peticiones [C]
| # | URL | HTTP | DNS / 1.er byte / total | Resultado |
|---|---|---|---|---|
| 1 | `https://elclubsanmiguel.com/shows/` | 200 `text/html`, 11 271 B | 151 / 193 / 198 ms | HTML guardado completo |
| 2 | `https://elclubsanmiguel.com/app.js?v=20261217.4` | **404** `text/html`, 2 970 B | 5 / 181 / 183 ms | **ruta equivocada (error mío)** |
Sin 429/403/5xx, sin `Retry-After`, sin reintentos; la segunda se hizo ≥ 3 s después de la primera (14 s).

## Error propio
La página referencia `<script src="./app.js?v=20261217.4" defer>`. Al estar en `/shows/`, la ruta relativa se resuelve a `https://elclubsanmiguel.com/shows/app.js?v=20261217.4`, no a `/app.js`. Pedí la segunda y recibí 404 (una página de error de 2 970 B, guardada aparte). Con el presupuesto agotado, **no se pidió la ruta correcta** y el script sigue sin examinar. No se amplió el presupuesto.

## Contenido del HTML actual [C]
- Una sola referencia de script propio: `./app.js?v=20261217.4` (el sufijo `v` coincide con la fecha de hoy: la página se publicó de nuevo hoy, 17-12; explica de forma plausible por qué desaparecieron los marcadores respecto a las 02:03 UTC [I: la causalidad no está probada]).
- Hojas de estilo y fuentes (Google Fonts); `styles.css?v=20261217.4`.
- `<link rel="preconnect">` y `<link rel="dns-prefetch">` hacia `https://linktree-premium-production.up.railway.app`: la página **sí menciona el host de la API**, pero solo como pista de red.
- **Ninguna** de las dos cadenas que exige el verificador (`https://linktree-premium-production.up.railway.app/api` y `${API_URL}/shows`) aparece en el HTML; no hay `fetch(`, ni `API_URL`, ni rutas `/api`. Las referencias a «shows» son texto/ruta de la propia página.
- Conclusión [C]: el HTML sirve la interfaz y carga su lógica desde `app.js`; los marcadores, si existen, están en ese script (no examinado) [I].

## Evaluación de la evidencia
| Pregunta | Estado |
|---|---|
| ¿Existe una alternativa confiable ya comprobada? | **No.** La pista `preconnect` es un indicio débil: no demuestra que la página consuma `/api/shows` ni que lo haga como cartelera oficial |
| ¿Se puede aceptar la API sin los marcadores? | No: se perdería la unión entre el club y un alojamiento de terceros |
| ¿Dónde estarían los marcadores? | Probablemente en `app.js` [I, no verificado] |
**Decisión aplicada: no hay evidencia suficiente → Club San Miguel permanece en `unavailable`.** No se flexibiliza ni elimina ningún control.

## Propuesta técnica (solo para valorar; nada implementado)
1. **Captura de cierre, 1 GET:** `https://elclubsanmiguel.com/shows/app.js?v=20261217.4` (ruta correcta), guardando el script y comprobando si contiene la URL de la API y la ruta `/shows`. Requiere autorización nueva (presupuesto independiente de 1 GET).
2. **Si el script los contiene:** ampliar la comprobación (rama aparte): tras la página, resolver los `script src` del **mismo host exacto** (máx. 1–2), exigir los marcadores en la página **o** en esos scripts, mantener el resto de controles. Implicaciones a resolver antes: la lista cerrada rechaza hoy consultas (`?v=`); habría que admitir exactamente el patrón `?v=<versión>` para scripts de ese host (cambio de seguridad que requiere pruebas de rechazo); +1–2 GET por par dentro de los topes 100/40; `?v=` cambia a diario, por lo que la caché del lote debe compartirlo para no multiplicar peticiones; la versión del verificador (hash) cambia.
3. **Si no los contiene:** mantener `unavailable` y, como decisión aparte, evaluar otra señal de identidad (opción C) o dar de baja la verificación independiente de esta fuente.
En todos los casos: sin tocar Comedy Pass, sin retrasar sus ciclos.
