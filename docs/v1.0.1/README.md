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
| 13 | Vigencia de candidatos | Probado en staging | `202612260001`: cada lectura se anota en `radarrisas_candidate_sightings`, sin escribir sobre el candidato. La sombra usa la lectura más reciente y retiene si la fuente cambió un dato material. Con `RADARRISAS_RECORD_SIGHTINGS=true`. |
| 14 | Comedy Pass a tiempo y recuperable | Probado en GitHub | Hasta 3 solicitudes, 300 ms entre inicios, presupuesto de 200 s, pendientes declarados y una recuperación. Frena ante un 429 y se detiene ante una restricción de acceso. **Activo al desplegar**, sin variable. |
| 15 | Fuentes confiables | Probado en staging | `202612260002`: catálogo único (`scripts/lib/trusted-sources.mjs` y su tabla). Para sumar una: código y migración nueva. `lacomedia.cl`, `comediaticket.cl` y `ticketpro.cl` admiten subdominios y exigen destino comprobado en las últimas 24 h. |
| 16 | Canceladas y agotadas | Probado en staging | Se lee `eventStatus` de Palermo. Una cancelada no entra como candidato nuevo y la sombra la retiene; una agotada también queda retenida. Las funciones publicadas solo generan un aviso. |
| 17 | Errores sintéticos aparte | Probado en staging | Dominios reservados (`example.com`) fuera de producción se cuentan en `syntheticFixtureFailures`. Cualquier otro fallo sigue en rojo. |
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

## Segunda ronda en staging (25-12, `8331db1`)

El propietario aplicó `202612260001` con respaldo, ensayo sobre copia y reversión (datos idénticos). Con su autorización, `codex/fase2-p0` avanzó a `8331db1` y se ejecutaron allí los workflows de staging.

| Prueba | Resultado |
|---|---|
| Subida a la rama de staging | No ejecutó ningún job. |
| Cerrojo del motor | [51813988001](https://github.com/SebaFloresFuentes/risas-rm/actions/runs/51813988001) correcto. |
| Descubrimiento en modo sombra | [51814077938](https://github.com/SebaFloresFuentes/risas-rm/actions/runs/51814077938) correcto de principio a fin. Comedy Pass: 146/146 en 48 s. |
| Verificador | Job aprobado por el propietario; exige rol e identificador exactos de la identidad técnica. 25 de 81 observaciones por lote: 15 verificadas, 10 no disponibles, 0 contradichas. |
| Ingesta consecutiva | [51815229502](https://github.com/SebaFloresFuentes/risas-rm/actions/runs/51815229502): candidatos 426 → 426, funciones 49, observaciones 174, lecturas 352, 0 identidades duplicadas. Su verificación se canceló: no hacía falta. |
| Vigencia | 0 candidatos modificados; las fichas vueltas a ver dejan de figurar como desactualizadas. 24 futuras que Discovery no volvió a encontrar siguen marcadas, como corresponde. |
| Verificación comercial | [51814597745](https://github.com/SebaFloresFuentes/risas-rm/actions/runs/51814597745) en rojo por 16 enlaces sintéticos `example.com` de staging. Sin escrituras. |
| Node 22 sin red | 745 correctas, 2 omitidas, 0 fallos. |

## Tercera ronda en staging (25-12, `96868be`, candidato congelado)

El propietario aplicó `202612260002` con respaldo, ensayo y reversión (datos idénticos).

| Prueba | Resultado |
|---|---|
| Descubrimiento en modo sombra y verificación | [51822430612](https://github.com/SebaFloresFuentes/risas-rm/actions/runs/51822430612) correcto con `f54e3b6`. Verificador: 25 de 81 observaciones; 15 verificadas, 10 no disponibles, 0 contradichas. |
| Ingestas consecutivas | [51824833579](https://github.com/SebaFloresFuentes/risas-rm/actions/runs/51824833579) (`f54e3b6`) y [51825707465](https://github.com/SebaFloresFuentes/risas-rm/actions/runs/51825707465) (`96868be`): ingesta correcta, verificación cancelada. |
| Duplicados | 426 candidatos y 49 funciones sin cambios; 0 identidades de fuente repetidas; 0 funciones publicadas repetidas. |
| Verificación comercial | [51826479358](https://github.com/SebaFloresFuentes/risas-rm/actions/runs/51826479358) en verde: 0 fallos reales, 16 sintéticos. |
| Motor | `MANUAL`, apagado. |
| Pruebas | 754 locales; Node 22 sin red sobre `f54e3b6`: 751, 2 omitidas, 0 fallos. |

`96868be` corrige que los estados de función se guardaban con la URL sin normalizar y registra por qué un destino queda sin comprobar.

## Modo sombra (25-12)

193 candidatos futuros pendientes en staging, sin fichas de prueba. Nada se publica.

- **2 aptos:** Mati Tamayo (30-12) y Maly Jorquiera (07-01), Palermo, venden en `comediaticket.cl`.
- **53 solo esperan verificación**; el lote de 25 por corrida no los alcanza.
- Otras retenciones (no excluyentes): sin verificar 177, posible duplicado 115, historial 103, año inferido 90, faltan datos 48, sin título 30, desactualizados 18, destino sin comprobar 18, ya publicada en ese horario 7, agotadas 4.

### Los 30 candidatos de las ticketeras nuevas

Ninguno queda ya retenido por enlace no oficial.

| Ticketera | Total | Aptos | Solo sin verificar | Destino sin comprobar | Posible duplicado o historial |
|---|---|---|---|---|---|
| `comediaticket.cl` | 12 | 2 | 6 | 0 | 3 |
| `lacomedia.cl` | 16 | 0 | 0 | 16 | 4 |
| `ticketpro.cl` | 2 | 0 | 0 | 2 | 1 |

### Palermo verificados

| Fecha | Comediante | Resultado |
|---|---|---|
| 26-12 | Juan Pablo López | Agotada (correcto según la sala) y destino sin comprobar |
| 28-12 | Juan Pablo López | Destino sin comprobar |
| 30-12 | Mati Tamayo | Apto |
| 07-01 | Maly Jorquiera | Apto |
| 07-01 | Mago Améstica | Destino sin comprobar |

## Límites conocidos

- **`lacomedia.cl` y `ticketpro.cl` responden HTTP 403 a las máquinas de GitHub** (desde otro equipo, 200 y sin salir de su dominio). La sombra retiene sus fichas. No se intenta esquivar el bloqueo; habría que pedir acceso a esas ticketeras o comprobar desde otro entorno autorizado.
- **Antes de activar publicación automática:** dos candidatos pendientes de la misma ficha, fecha y hora (fuentes distintas) no siempre marcan «posible duplicado» en ambos (p. ej. Fuente Carrasco 13-01). La aprobación manual y la sombra actual no publican nada por sí solas.
- El verificador procesa 25 observaciones por corrida y caducan a las 24 h.
- En staging quedan algunos estados de Palermo guardados con `www.` por la primera corrida; producción no los tendrá.
- ID de producto: se guarda solo en candidatos nuevos.
- No se probaron dos administradores distintos.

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

## Procedimiento de despliegue (cada paso requiere autorización)

Antes: Q2 cerrado y evaluado. `check-production-promotion.mjs` sigue en BLOQUEADA, como en `main`; las diferencias propias son las funciones nuevas sin aplicar. Las tres migraciones están en `supabase/v1.0.1/`, fuera de `supabase/migrations/`: hay que incorporarlas al inventario productivo.

1. Respaldo productivo restaurable, comprobado, y huella de campos editoriales.
2. Pausar escrituras (`RADARRISAS_WRITE_ENABLED=false`) y esperar que no haya corridas.
3. Aplicar en producción, por este orden: `202612240001_v101_admin_and_identity.sql`, `202612260001_v101_candidate_sightings.sql` y `202612260002_v101_trusted_sources.sql`.
4. Comprobar: tablas nuevas con RLS, RPC sin acceso anónimo, recuentos sin cambios, motor `MANUAL|false`.
5. PR de `release/v1.0.1` a `main`, comprobaciones y fusión; verificar el despliegue de Vercel, web pública y panel.
6. Discovery y Commercial en dry-run; revisar pendientes de Comedy Pass en el manifiesto.
7. Reactivar escrituras y observar el primer ciclo.

Las variables `RADARRISAS_STRUCTURED_IDS`, `RADARRISAS_RECORD_SIGHTINGS` y `RADARRISAS_SHADOW_PUBLISH` **no** están en el workflow de producción: quedan apagadas. Activarlas es un cambio posterior y aparte.

## Reversión

1. Pausar escrituras.
2. Código: volver al despliegue anterior en Vercel y revertir la fusión en `main`.
3. Base, solo si hace falta y en este orden: `supabase/rollback/202612260002_v101_trusted_sources_rollback.sql`, luego `202612260001_v101_candidate_sightings_rollback.sql` y por último `202612240001_v101_rollback.sql`. Ambas apartan los datos nuevos en tablas `radarrisas_v101_backup_*`; las canceladas quedan ocultas.
4. Comprobar recuentos y campos editoriales contra la huella.

El código anterior funciona con la base nueva, así que revertir el código suele bastar. Las funciones `QA v101` y fichas sintéticas quedan en staging; no copiarlas a producción.
