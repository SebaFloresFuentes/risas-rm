# RadarRisas v1.0.1 — candidato para evaluación

Rama `release/v1.0.1` (en GitHub), creada desde `main` (`05ecc42`). Sin PR, sin fusión, sin despliegue y sin cambios en producción.
Fecha: 24-12-2026; validado en staging el 25-12-2026.

## Cambios

| # | Mejora | Estado | Alcance y límites |
|---|---|---|---|
| 1 | Comedy Pass sin año | Hecho | Año inferido solo si el enlace final es el publicado, o si la ficha está en la cartelera de la ciudad. Un agotado inferido pide segunda comprobación. |
| 2 | PuntoTicket | Hecho | Estado por función (fecha y hora) y precio en enlaces cortos. |
| 3 | Agotados visibles | Hecho | Sello, imagen atenuada, precio tachado y botón deshabilitado. |
| 3b | Funciones canceladas | Hecho | Botón en `/admin/eventos`; sello, aviso, compra deshabilitada y `EventCancelled` en los datos estructurados. Reversible. La cancelación se marca a mano. |
| 4 | Editar publicadas | Probado en staging | `/admin/eventos`: editar, retirar, restaurar; historial y control de edición simultánea. Precio y disponibilidad editados a mano quedan protegidos de la automatización hasta liberarlos. |
| 5 | Aprobación masiva | Probado en staging | Hasta 25, con resultado por ficha y confirmación aparte para coincidencias o contradicciones. |
| 6 | Identificadores estructurados | Hecho, apagado | Columnas, relleno de históricas y disparador. La ingesta completa título e ID solo con `RADARRISAS_STRUCTURED_IDS=true`. |
| 7 | Duplicados | Mejora acotada | La publicación usa las columnas estructuradas y detecta comediante + recinto + fecha + hora. No hay un nuevo motor de coincidencias difusas. |
| 8 | Funciones de la RM sin procesar | Parcial | El recinto del catálogo verificado sitúa las que no traen dirección: 9 de las 39 sin región de la corrida del 24-12. Las otras 30 no están en el catálogo (en su mayoría, otras ciudades). |
| 9 | Fechas y horarios contradictorios | Hecho para Comedy Pass | Compara título y texto. En la corrida del 24-12 marca 4 (incluida Iván Arenas). No decide cuál es correcto. |
| 10 | Caricaturas | Sin cambios en la asignación | Ya era automática por nombre. Se agrega `scripts/report-caricatures.mjs`: 31 comediantes de la cartelera no tienen imagen. No se generaron imágenes. |
| 11 | Panel: rendimiento y búsqueda | Hecho | Corrige nombres con punto («Mr. Feromonas») y acentos, busca también por recinto, consultas en paralelo y 25 pendientes por página. |
| 12 | Publicación automática en sombra | Hecho, sin publicar | `/admin/sombra` y, opcionalmente, tras la ingesta con `RADARRISAS_SHADOW_PUBLISH=true`. Exige verificación independiente, así que hoy casi nada cumplirá la regla completa; el informe señala aparte las que solo fallan en eso. |

## Validación en staging (25-12, `stckxqupsgcaifpwpshv`)

El propietario hizo el respaldo, ensayó migración, reversión y reaplicación sobre una copia (huellas idénticas), aplicó la migración y creó 7 fichas sintéticas. Panel y web se probaron con la build del candidato servida en local contra staging, con sesión real de administrador.

| Prueba | Resultado |
|---|---|
| Migración y fichas | 7 columnas y 6 funciones nuevas, tablas con RLS, motor `MANUAL|false`, 7 fichas pendientes y registradas. |
| Permisos | Sin sesión: las 7 RPC administrativas y las 4 tablas internas responden 401. La lectura pública de funciones responde 200. |
| Aprobación masiva | Sin confirmación se rechaza; 7 seleccionadas: 5 publicadas y 2 retenidas como posible duplicado. La gemela exacta se rechaza aun marcada como revisada. 43 → 49 funciones. |
| Edición | Precio, hora y recinto: correcto, con historial. Identificadores conservados al editar un candidato. |
| Edición simultánea | El segundo cambio se rechaza. Probado con dos pestañas del mismo administrador (staging tiene uno). |
| Agotada, cancelada, retirar, restaurar | Correcto en panel, cartelera y ficha. Liberar campos a la verificación automática funciona. |
| Escritorio y móvil | A 375 px sin desplazamiento horizontal en portada, locales, fichas y panel. |
| Rendimiento | Panel entre 0,4 y 1,1 s por página (servidor local, base remota). |
| Ingesta consecutiva | Cerrojo del motor OK. Primera pasada: 15 candidatos nuevos. Segunda: 0 y sin duplicados. Comedy Pass quedó fuera por tiempo (ver límites). |
| Comercial | 19 de 22 aplicadas. Las 3 rechazadas son funciones sintéticas antiguas (`example.com`, sin ticketera). Un precio falso de $9.999 no reemplazó al fijado a mano. |

Defectos encontrados en staging y corregidos (`100f86b`):

- El lote perdía las casillas marcadas cuando el servidor mostraba un aviso.
- La ficha publicada perdía lo escrito ante una edición simultánea y no decía que había que recargar.
- El resumen decía «1 publicadas».

## Cuántas podrían publicarse automáticamente (25-12)

Regla vigente, por **decisión del propietario**: «Comediante en recinto» vale como título cuando la fuente oficial no da otro. Nada se publica; la sombra solo registra.

Comedy Pass, 146 fichas leídas hoy y pasadas por el verificador independiente:

- **78 verificadas.** 46 sin comuna confirmable, 9 con fecha u hora ambigua, 7 con contradicciones de recinto, texto de fecha u hora, 4 sin venta abierta, 2 fuera de cartelera.
- De las 78, 64 están pendientes en staging y **23 no tienen ningún otro bloqueo** (solo año inferido, verificación sin registrar o fecha de lectura antigua).
- Las otras 41 acumulan posible duplicado, coincidencia con el historial, campos faltantes o falta de comediante.
- 14 verificadas aún no están ingresadas en staging: **techo de 37**.
- Otras fuentes: 2 (una de PuntoTicket y una de Palermo) cumplen todo salvo la verificación.

La cifra es de staging, cuya cartelera está atrasada: en producción, con muchas ya publicadas, será menor. Una de las 23 tiene una hora antigua en la URL (Paola Molina 20-01: la URL dice 22:00; título y ficha, 19:30); conviene revisarla a mano.

## Límites conocidos

- `source_checked_at` solo se fija al crear el candidato; una nueva lectura no lo renueva. En la sombra, casi todo candidato con más de 24 h aparece como «fuente desactualizada». No publica nada de más (falla hacia lo seguro), pero hay que resolverlo antes de activar la publicación automática.
- Comedy Pass superó aquí el límite de 240 s del descubrimiento; la corrida de producción del 24-12 terminó el paso en unos 3 minutos. El margen es estrecho (no lo introduce v1.0.1).
- ID de producto: las 3 funciones reales que lo traían ya existían, así que su guardado durante la ingesta solo está probado en local.
- No se probaron: dos administradores distintos, los workflows de GitHub ni el verificador con su identidad de staging (se usó la misma lógica sin escribir).

## Validación previa en local (24-12)

Base Postgres 17 desechable con RLS y permisos reales, más `scripts/db/local-api.py`, que sustituye a Auth y PostgREST. Fuentes reales solo en lectura.

| Prueba | Resultado |
|---|---|
| 1 y 3. Editar publicadas, precio, fecha, hora, recinto | Correcto en navegador: historial, campos protegidos, liberación, rechazo de edición simultánea, retirar y restaurar. |
| 2. Aprobación masiva | Sin confirmación se rechaza; con 25 seleccionadas publica y explica cada bloqueo. Una segunda función el mismo día pide confirmación aparte. |
| 4 y 5. Agotadas y canceladas | Filtros, sello, botón deshabilitado y ficha pública correctos. |
| 6. Identificadores al editar | Se reescribieron las notas de un candidato; título original e ID de producto se conservaron. |
| 7. Ejecuciones consecutivas | Segunda corrida: 0 candidatos nuevos y 0 funciones duplicadas, también tras cambiar la fecha de publicadas. Un candidato editado generó 1 aviso de identidad para revisión, sin duplicarlo. |
| 8. Disponibilidad y precios | Ciclo completo sobre 89 funciones: 76 disponibles, 2 agotadas (Paloma Salas, Fuente Carrasco), 11 sin confirmar, 85 precios, 0 fallos. |
| 9. RM omitidas | Las recuperadas por catálogo de recintos entran como candidatas con comuna. |
| 10. Caricaturas | Se asignan solas en la cartelera. 31 comediantes sin imagen. |
| 11. Modo sombra | Registra, resume y muestra motivos. No publica. |
| 12. Volumen | 574 pendientes y 325 publicadas: páginas del panel en unos 200 ms (servidor y base locales); evaluación sombra 31 ms en la base. |
| 13. Móvil y escritorio | A 375 px sin desplazamiento horizontal en portada, locales, ficha y las tres páginas del panel. |
| 14. Migración y reversión | Aplicar, revertir, reaplicar y aplicar dos veces: huellas idénticas de candidatos y eventos. |

Defectos encontrados y corregidos en esta validación:

- No existía el estado «cancelada».
- La casilla de revisión no aparecía en fichas que la base después rechazaba como posible duplicado.
- El resultado del lote desaparecía y no decía con qué función chocaba.
- La búsqueda de publicadas distinguía acentos.
- La reversión perdía identificadores, campos fijados a mano, historial y cancelaciones (una cancelada habría vuelto a ofrecer compra). Ahora los guarda en `radarrisas_v101_backup_*`, oculta las canceladas y la migración los restaura al reaplicarse.

## Comprobaciones automáticas

- Node 24: 740/740, `tsc` sin errores, lint sin errores (15 advertencias), `next build` correcto contra staging.
- Node 22 (contenedor sin red, el de los workflows): 738 correctas, 2 omitidas, 0 fallos (antes de los tres arreglos de interfaz).
- `supabase/v1.0.1/tests.sql` correcto en Postgres 17 desechable.

## Antes de producción (requiere autorización)

- Condiciones de Q2 sin cambios.
- La migración está en `supabase/v1.0.1/`, fuera de `supabase/migrations/`, para no alterar las compuertas de v1.0. Al promover hay que incorporarla al inventario y al procedimiento de aplicación, con respaldo previo y ejecutar `check-production-promotion.mjs`.
- Aplicar la base **antes** de desplegar el código. Sin ella, la web pública funciona y las páginas nuevas del panel muestran un aviso.
- Reversión: `supabase/rollback/202612240001_v101_rollback.sql`.
- Activar `RADARRISAS_STRUCTURED_IDS` y `RADARRISAS_SHADOW_PUBLISH` requiere pasarlas en el workflow de Discovery.

Las 7 funciones `QA v101` publicadas quedan en staging; no deben copiarse a producción.
