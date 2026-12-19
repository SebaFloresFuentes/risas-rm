# Ciclo sombra 1 — paquete de revisión humana de los 5 `verified` de Comedy Pass

17-12-2026. Solo lectura; sin peticiones nuevas. Cada fila resume la evidencia ya guardada (`~/RadarRisas-backups/staging/fase2-ciclo1/artefacto-verifier/fe28a4f4-…/<observationId>.json`, 0700) y el estado actual de la candidata en staging (todas **pendientes**, nada publicado). Aclaración de alcance: `verified` por `store_api` significa **producto publicado, con venta abierta, de la misma función y coherente con la ficha, según la API del mismo proveedor (`same_provider`)**: no es segunda fuente, ni prueba de ubicación, ni de disponibilidad, ni del año (fecha inferida).

| # | Función (según la ficha) | Candidata | ID producto | Evento / hora | Recinto, comuna | Ficha oficial | Título de la API | Vigencia | Publicada | Origen de la geografía |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | TIROTALLAS | `8ebc3576-1716-4dac-864f-a36d004a850f` · Tirotallas / Stand-up comedy | 1205530 | 18-12-2026 20:00 | Happy People, Providencia (Rancagua 395) | https://comedypass.online/tienda/tirotallas-18-diciembre-2000-hrs-happy-people-santiago | «TIROTALLAS 18 DICIEMBRE 20:00 HRS. HAPPY PEOPLE – SANTIAGO» | `store_api` | 2026-07-02 | catálogo de recintos |
| 2 | Mr Feromonas | `79e7b195-ecb1-41d7-9f61-7e7fb11ae290` · Mr. Feromonas / Stand-up comedy | 1208764 | 17-12-2026 20:00 | La Cantera Restobeer, Ñuñoa (José Domingo Cañas 2936) | https://comedypass.online/tienda/odioso-que-vuelvan-los-90-mr-feromonas-17-de-diciembre-2000-hrs-la-cantera-restobeer-nunoa | «ODIOSO!!! QUE VUELVAN LOS 90» MR FEROMONAS 17 DE DICIEMBRE 20:00 HRS. LA CANTERA RESTOBEER – ÑUÑOA | `store_api` | 2026-07-01 | comuna explícita en la dirección |
| 3 | Beno Espinosa | `e911c236-25cb-44bb-970d-a3634c50df77` · **sin cómico ni show registrados** | 1208300 | 17-12-2026 22:00 | Comedy Restobar, Providencia (Seminario 614) | https://comedypass.online/tienda/beno-espinosa-17-de-diciembre-2200-hrs-comedy-restobar | «BENO ESPINOSA 17 DE DICIEMBRE 22:00 HRS. COMEDY RESTOBAR» | `store_api` | 2026-07-01 | catálogo de recintos |
| 4 | Paloma Elgueta | `ae5e009d-0eb5-421f-8fe2-2c5f2dff2659` · Paloma Elgueta / Stand-up comedy | 1188838 | 18-12-2026 22:00 | Comedy Restobar, Providencia (Seminario 614) | https://comedypass.online/tienda/paloma-elgueta-18-de-diciembre-2200-hrs-comedy-restobar | «PALOMA ELGUETA 18 DE DICIEMBRE 22:00 HRS. COMEDY RESTOBAR» | `store_api` | 2026-07-02 | catálogo de recintos |
| 5 | Maly Jorquiera | `7d089db8-9d9a-4c0b-86a5-a3c58a868788` · **sin cómico ni show registrados** | 1195806 | 17-12-2026 19:30 | Comedy Restobar, Providencia (Seminario 614) | https://comedypass.online/tienda/maly-jorquiera-17-de-diciembre-1930-hrs-comedy-restobar | «MALY JORQUIERA 17 DE DICIEMBRE 19:30 HRS. COMEDY RESTOBAR» | `store_api` | 2026-06-30 | catálogo de recintos |
Identificadores de verificación y observación (para trazabilidad): obs `b75c8207…`, `a0297fe0…`, `2b1a262b…`, `bac78fb8…`, `7773de7b…`; verificaciones `59192599…`, `cbba85cf…`, `7aefa4d6…`, `fd7bffbe…`, `973dd640…`.

## Lista de comprobación del revisor (por cada fila; abrir la ficha oficial en el navegador)
1. ¿La ficha existe, es pública y corresponde a la misma función (título, fecha, hora, recinto)?
2. ¿El producto sigue a la venta (botón de compra activo, sin «agotado»)? *(la API no confirma disponibilidad; esto es observación humana, no automática)*
3. ¿La fecha y hora coinciden con las de la candidata? ¿El año (2026) es razonable para la próxima ocurrencia?
4. ¿El recinto y la comuna coinciden con la ficha? (filas 1, 3, 4, 5: geografía por catálogo de recintos, **no** por la ficha)
5. ¿Es comedia/stand-up? ¿Se identifica el cómico y el show? (filas 3 y 5: **faltan** cómico y show en la candidata → no son identificables solo con esta evidencia)
6. Veredicto: `correcto` / `incorrecto` / `dudoso` + nota. Un solo `incorrecto` en estos 5 cuenta como falso positivo (criterio de promoción: 0).

## Observaciones del preparador
- Funciones de **hoy** (17-12): filas 2, 3 y 5 (20:00, 22:00 y 19:30); al ser las 14:30 aún no han empezado, pero el valor de la verificación caduca en 24 h y la función pasa pronto.
- Filas 3 y 5 no tienen cómico/show: la verificación de la API confirma la función comercial, no la identificación editorial; seguirán requiriendo revisión manual.
- Ningún `verified` de esta tanda autoriza publicar: motor MANUAL, sin autoridad de publicación.
