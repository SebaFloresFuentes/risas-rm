# RadarRisas v1.0.1 — candidato para evaluación

Rama `release/v1.0.1` (en GitHub), creada desde `main` (`05ecc42`). Sin PR, sin fusión, sin despliegue y sin cambios en producción.
Fecha: 24-12-2026.

## Cambios

| # | Mejora | Estado | Alcance y límites |
|---|---|---|---|
| 1 | Comedy Pass sin año | Hecho | Año inferido solo si el enlace final es el publicado, o si la ficha está en la cartelera de la ciudad. Un agotado inferido pide segunda comprobación. |
| 2 | PuntoTicket | Hecho | Estado por función (fecha y hora) y precio en enlaces cortos. |
| 3 | Agotados visibles | Hecho | Sello, imagen atenuada, precio tachado y botón deshabilitado. |
| 3b | Funciones canceladas | Hecho | Botón en `/admin/eventos`; sello, aviso, compra deshabilitada y `EventCancelled` en los datos estructurados. Reversible. La cancelación se marca a mano. |
| 4 | Editar publicadas | Probado en local | `/admin/eventos`: editar, retirar, restaurar; historial y control de edición simultánea. Precio y disponibilidad editados a mano quedan protegidos de la automatización hasta liberarlos. |
| 5 | Aprobación masiva | Probado en local | Hasta 25, con resultado por ficha y confirmación aparte para coincidencias o contradicciones. |
| 6 | Identificadores estructurados | Hecho, apagado | Columnas, relleno de históricas y disparador. La ingesta completa título e ID solo con `RADARRISAS_STRUCTURED_IDS=true`. |
| 7 | Duplicados | Mejora acotada | La publicación usa las columnas estructuradas y detecta comediante + recinto + fecha + hora. No hay un nuevo motor de coincidencias difusas. |
| 8 | Funciones de la RM sin procesar | Parcial | El recinto del catálogo verificado sitúa las que no traen dirección: 9 de las 39 sin región de la corrida del 24-12. Las otras 30 no están en el catálogo (en su mayoría, otras ciudades). |
| 9 | Fechas y horarios contradictorios | Hecho para Comedy Pass | Compara título y texto. En la corrida del 24-12 marca 4 (incluida Iván Arenas). No decide cuál es correcto. |
| 10 | Caricaturas | Sin cambios en la asignación | Ya era automática por nombre. Se agrega `scripts/report-caricatures.mjs`: 31 comediantes de la cartelera no tienen imagen. No se generaron imágenes. |
| 11 | Panel: rendimiento y búsqueda | Hecho | Corrige nombres con punto («Mr. Feromonas») y acentos, busca también por recinto, consultas en paralelo y 25 pendientes por página. |
| 12 | Publicación automática en sombra | Hecho, sin publicar | `/admin/sombra` y, opcionalmente, tras la ingesta con `RADARRISAS_SHADOW_PUBLISH=true`. Exige verificación independiente, así que hoy casi nada cumplirá la regla completa; el informe señala aparte las que solo fallan en eso. |

## Validación integral (24-12, entorno local)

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

## Publicación automática: confianza con fuente oficial (evaluación, sin activar)

El verificador existente (lectura propia de la ticketera, sin usar el texto del candidato) se ejecutó sobre 91 candidatos Comedy Pass con año inferido:

- 78 verificados (ficha + API pública de la tienda con venta abierta).
- 4 sin venta abierta, 3 sin comuna confirmable, 2 fuera de cartelera y sin ID reconfirmado, 2 con recinto contradictorio, 1 con hora contradictoria, 1 con fecha u hora ambigua.

No hace falta una segunda fuente para esos 78. Lo que impide publicarlos con las reglas actuales:

- 4 solo tienen año inferido y falta de verificación registrada.
- 49 más solo agregan «show genérico» (la ticketera no da título de espectáculo, pero sí comediante).
- El resto suma posible duplicado (29, casi siempre una segunda función del mismo día), campos faltantes (17) o coincidencia con el historial (17).

Regla propuesta, que requiere decisión del propietario:

1. Verificación independiente `verified` de menos de 24 horas sobre la ficha oficial.
2. Comediante identificado; se admite título genérico.
3. Año por próxima ocurrencia solo con venta abierta hoy.
4. Recinto y comuna confirmados, sin contradicciones.
5. Sin posible duplicado; una segunda función del día se revisa a mano hasta probar que los ID de producto distintos bastan.
6. Cualquier fallo de la fuente deja la ficha en revisión.

Con esos puntos, hasta 53 de 99 candidatos de la muestra serían publicables; es un máximo, medido sin verificaciones persistidas. Antes de publicar de verdad faltan: verificador con principal propio en el entorno objetivo, pruebas transaccionales contra aprobación manual y apagado, y varios días de comparación en sombra. `/admin/sombra` muestra la lectura «ticketera oficial» sin cambiar ninguna decisión.

## Comprobaciones automáticas

- Node 24: 740/740. `tsc --noEmit` sin errores, lint sin errores (15 advertencias), `next build --webpack` correcto contra la API local.
- Node 22 (contenedor sin red, el de los workflows): 738 correctas, 2 omitidas, 0 fallos.
- `supabase/v1.0.1/tests.sql` correcto en Postgres 17 desechable.
- `check-production-promotion.mjs`: bloqueado, igual que `main`; la única diferencia son las 6 funciones nuevas, aún no aplicadas.

## No comprobado

- Auth y PostgREST reales: el sustituto local no prueba sesiones, renovación de tokens ni límites de Supabase.
- La migración no se ha aplicado en staging ni en producción.
- Los workflows no se modificaron ni se ejecutaron.
- Edición y lote con dos administradores a la vez desde navegadores distintos (cubierto solo en SQL).

## Siguiente paso: staging (lo ejecuta el propietario)

1. En el editor SQL de **staging** (`stckxqupsgcaifpwpshv`), pegar y ejecutar `supabase/v1.0.1/202612240001_v101_admin_and_identity.sql`. Es una sola transacción: si falla, no queda nada aplicado. No ejecutar `tests.sql` allí.
2. Levantar la rama contra staging e iniciar sesión como administrador.
3. Probar: editar una función y deshacer el cambio, retirar y restaurar, publicar un lote de 2, abrir el modo sombra.
4. Si algo falla: `supabase/rollback/202612240001_v101_rollback.sql`.

## Antes de producción (requiere autorización)

- La migración está en `supabase/v1.0.1/`, fuera de `supabase/migrations/`, para no alterar las compuertas de v1.0. Al promover hay que incorporarla al inventario y al procedimiento de aplicación, con respaldo previo.
- Aplicar la base **antes** de desplegar el código. Sin ella, la web pública funciona y las páginas nuevas del panel muestran un aviso.
- Activar las dos variables requiere pasarlas en el workflow de Discovery.
