# Cierre de calidad de datos para el MVP

Fecha: 2026-12-07 (America/Santiago). Solo lectura y recomendación: **no se
elimina, fusiona, aprueba ni publica nada automáticamente.** Etiquetas:
**[C]** comprobado en esta sesión; **[I]** informado o pendiente de
verificación.

Fuentes de la evidencia [C]:
- feed del ensayo de staging del 06-12
  (`c-dryrun-20261206-212917/run/risas-rm-discovery-11`);
- `data/palermo-discovered.json`;
- copia aislada del respaldo de staging `d5-transition-20261207-082041`;
- la tabla de pares de `docs/revision-editorial-d2-pares.md`.

## 1. Evidencia editorial de los tres casos abiertos

### La Elvira — Felipe Izquierdo, Palermo Teatro Bar, 08-12-2026 22:00

| Evidencia | Valor | Nivel |
|---|---|---|
| Título publicado por el recinto | «La Elvira» (ficha `palermoteatrobar.cl/event/la-elvira-08-12-2026-2200`, ID `em54s3quwmdjvq06kwwoix0p`) | E1 para el título del recinto |
| Intérprete | Felipe Izquierdo, campo estructurado del recinto | E1 |
| Fecha y hora | 08-12-2026 22:00, fecha explícita (`confirmed`) | E1 |
| Venta | `lacomedia.cl/evento/felipe-izquierdo-en-palermo-08-12/`, precio de cartelera 13.000; precio comercial sin verificar | Precio E4 |
| Contexto público [I] | «La Elvira» es el personaje cómico conocido de Felipe Izquierdo ([13.cl](https://www.13.cl/rec/articulos/visito-only-comparini-este-es-el-presente-de-la-elvira-el-querido-personaje-de-felipe), [Chilevisión](https://www.chilevision.cl/el-discipulo/participantes/felipe-izquierdo)) | Corrobora que no es un local |

**Resolución propuesta:** «La Elvira» no es un recinto ni un invento. Es el
título literal del recinto y nombra al personaje del comediante.

- Mantener «La Elvira» como denominación **descriptiva** (no se afirma que
  sea el nombre oficial de una gira), con Felipe Izquierdo como intérprete.
- Publicar sin precio salvo que la ficha de venta lo confirme.

**Plazo:** la función es el 08-12 a las 22:00. Si no se revisa antes, solo
queda cerrarla como pasada.

### Mey Zamora — Club San Miguel, 11-12-2026 22:30

Hay tres fuentes que coinciden en intérprete, fecha, hora y recinto:

| Fuente | Título | Precio | Fecha | Observación |
|---|---|---|---|---|
| Cartelera del Club San Miguel | «MEY ZAMORA EN EL CLUB» | 7.000 | explícita | Enlaza a la ficha de Ticketéalo |
| Ticketéalo (boletería de la función) | «MEY ZAMORA EN EL CLUB SAN MIGUEL 11 DE DICIEMBRE 22:30 HRS» | 0 en el feed actual; 5.000 en la candidata de staging | explícita (`confirmed`) | Disponible; el 0 no es evidencia de gratuidad |
| Comedy Pass | «MEY ZAMORA 11 DICIEMBRE 22:30 HRS. CLUB SAN MIGUEL» | 6.000 | año inferido | Sin recinto estructurado |

**Conclusión:** casi con seguridad es la misma función, pero el precio es
contradictorio entre fuentes (0, 5.000, 6.000 y 7.000).

**Resolución propuesta:**
- Publicar como mucho **una** ficha, con Ticketéalo como base: es la
  boletería de la función, con fecha explícita y la URL que usa el club.
- Comediante confirmado por el editor.
- Precio vacío hasta verificarlo en la ficha de venta; nunca 0.
- Rechazar la candidata del club con reconocimiento explícito de la
  coincidencia.
- No usar Comedy Pass: su año es inferido y no se vinculó.

### Chiqui Aguayo — Palermo Teatro Bar, 17-12-2026 19:30

| Fuente | Fecha | Hora | Recinto | Precio | Enlace de compra |
|---|---|---|---|---|---|
| Palermo (`aii1mnsbwrrpb6guoyt1d4v4`) | 17-12-**2026** explícita | 19:30 | Palermo Teatro Bar | — | Producto de Comedy Pass `chiqui-aguayo-17-de-diciembre-1930-hrs-palermo-teatro-bar` |
| Comedy Pass | 17-12, año inferido | 19:30 | Palermo Teatro Bar | 15.000 | El mismo producto |

**Conclusión:** misma función. El recinto oficial enlaza exactamente al
producto vendido, y fecha, hora, recinto e intérprete coinciden. La URL
compartida por sí sola no bastaría; la corroboración de todos los campos sí.

**Distinción:** otras fichas de Comedy Pass de Chiqui Aguayo son funciones
distintas y no deben fusionarse con esta:
- 11-12 a las 19:30 y 11-12 a las 22:00 en Comedy Restobar;
- 13-01, 27-01, 01-04, 15-04 y 29-04 en Palermo.

**Resolución propuesta:**
- Publicar **una** ficha: base Palermo (año explícito, recinto oficial), con
  la URL de Comedy Pass como compra.
- Precio 15.000 solo si se verifica en el producto principal.
- Rechazar la candidata de Comedy Pass con reconocimiento.
- D5 la mantiene ambigua y sin vínculo [C]. No hay que tocar la tabla de
  vínculos.

## 2. Resolución segura de los cinco pares de funciones pasadas

Pares 1, 2, 3, 4 y 6 de `docs/revision-editorial-d2-pares.md`: 10 candidatas
`pending` de funciones que ya ocurrieron (28-11 a 03-12). Ninguna está
publicada.

**Procedimiento (manual, por el propietario, en `/admin`):**

1. **Comprobación previa de solo lectura** en staging con
   `~/RadarRisas-backups/staging/d-scripts/past-pairs-check.sql`. Debe dar:
   - una fila por prefijo, `pending`, `past=true`, `published=false`;
   - los pares vigentes 5 y 7 en `keep`;
   - los conteos globales.
2. **Cierre:** en `/admin`, usar **«Rechazar»** (no «Duplicado») en cada una
   de las 10.
   - El motivo es «función pasada», que no exige afirmar la identidad entre
     fuentes.
   - La política de la base solo permite pasar de `pending` a `rejected` o
     `duplicate`.
   - No se borra nada.
3. **Comprobación posterior:**
   - las 10 en `rejected`;
   - `keep` sin cambios;
   - `pending` baja exactamente 10;
   - `events` sin cambios.

**Efectos y riesgos:**
- Una candidata rechazada hace que una candidata futura con la misma URL
  normalizada se clasifique `rejected_or_review`: **revisión, nunca
  bloqueo** (`radarrisas_classify_candidate_history_v1`).
- Las URL de estos pares son fichas por función (Ticketéalo, producto de
  Comedy Pass del 03-12), así que no afectan a funciones vigentes.
- **Reversión:** no existe en la interfaz (rechazado → pendiente). Si
  hiciera falta, requiere una corrección administrativa autorizada. Por eso
  se pide la comprobación previa.
- **Producción [I]:** los pares se midieron en staging. Antes de repetirlo
  en producción hay que ejecutar la misma consulta de solo lectura allí. Los
  prefijos pueden no existir.

No se prepara una escritura SQL directa: el cierre por la interfaz usa la
política administrativa ya probada y deja la misma traza que el resto de la
revisión.

## 3. Por qué 99 vinculaciones potenciales y 39 realizadas [C]

| Grupo (101 candidatas heredadas con clave por URL de Comedy Pass y Ticketplus, staging) | Candidatas |
|---|---|
| Ambiguas (Chiqui Aguayo 03-12 y 17-12): nunca se vinculan | 2 |
| Inequívocas: correspondencia única por clave, URL, fecha y hora | **99** |
| — de funciones ya pasadas al 07-12 | 35 |
| — de funciones vigentes | 64 |
| —— vistas por el descubrimiento del 06-12 con su ID real de producto → **vinculadas** | **39** |
| —— no vistas en ese descubrimiento (sin ID real disponible) | 25 |

- **El 99** es la *capacidad* de la regla: en la copia aislada se simuló la
  transición con un ID sintético para cada candidata heredada, para probar
  que cada una encontraría exactamente una candidata original y ninguna se
  vincularía mal (`sim_wrong_target|0`).
- **El 39** es lo que se puede vincular **con evidencia real**. Un vínculo
  necesita el ID de producto que publica la fuente, y ese ID solo existe
  para las funciones que el descubrimiento ve hoy en el listado. No se
  inventan ID.
- **Las 35 pasadas** ya no aparecen en las fuentes y no necesitan vínculo:
  el archivado y la revisión las cierran.
- **Las 25 vigentes no vistas** pueden haberse retirado, agotado u ocultado
  en la fuente. En Ticketplus también influye el límite de 25 fichas por
  ejecución. Siguen `pending` con su clave heredada. Si reaparecen, la
  ingesta es idempotente por clave de descubrimiento y no crea otra
  candidata para la misma función [I]. Se vincularán en una transición posterior solo si la
  fuente vuelve a mostrar su ID.
- **Las 6 funciones nuevas** del ensayo se excluyeron porque la v2 las
  habría insertado, y eso es una escritura general del descubrimiento.

## 4. ¿Quedan pendientes relevantes para el MVP?

**Indispensables antes del lanzamiento:**
1. Revisión editorial de las candidatas vigentes con fecha próxima,
   incluidas La Elvira (08-12), Mey Zamora (11-12) y Chiqui Aguayo (17-12),
   con las resoluciones de §1.
2. Cerrar los cinco pares pasados (§2) para que la cola de revisión refleje
   solo funciones vigentes.
3. Mantener las retenciones de Paloma Salas y Luis Slimming (conflictos de
   fecha y hora) hasta verificarlas.

**Pueden esperar (no bloquean el MVP):**
- vincular las 25 heredadas vigentes no vistas;
- aplicar la regla D7 a las candidatas;
- Atrápalo y Passline (pospuestos por decisión del propietario,
  2026-12-06);
- ampliar el catálogo de recintos.

**No hay duplicados confirmados sin resolver entre eventos publicados** [I]:
producción tiene 13 eventos activos sin duplicados según el último control
F4. Hay que repetir ese control tras el próximo ciclo programado.

## 5. Operaciones editoriales concretas (preparadas, no ejecutadas)

Decisiones aceptadas por el propietario el 2026-12-07. **Nada de esto se ha
ejecutado.** Las operaciones las hace el propietario en `/admin`, primero en
staging y después, con autorización, en producción. Las funciones se
identifican por **identidad natural** (intérprete o título + fecha + hora +
recinto o URL), no por prefijo de ID, porque los ID difieren entre entornos.

**Comprobación de solo lectura**, antes y después de operar:
`~/RadarRisas-backups/staging/d-scripts/editorial-ops-check.sql`. Se probó
en un PostgreSQL aislado con la cadena productiva y datos sintéticos [C]. Usa
una transacción `read only` y termina con `rollback`. Devuelve:
- las filas `cand|` y `event|` de cada caso;
- `chiqui_other|` (otras funciones de Chiqui Aguayo, que no se tocan);
- `hold|` (Paloma Salas y Luis Slimming, que no se tocan);
- los conteos;
- `dup_events|`, que debe ser 0.

### 5.1 La Elvira — 08-12-2026 22:00, Palermo Teatro Bar (**urgente: es mañana**)

1. Antes: una fila `cand|la_elvira|…|pending` con origen
   `palermoteatrobar.cl` y ninguna fila `event|la_elvira`.
2. En `/admin`, editar la candidata:
   - comediante «Felipe Izquierdo»;
   - título descriptivo «La Elvira» (personaje de Felipe Izquierdo);
   - recinto Palermo Teatro Bar;
   - comuna solo si el catálogo verificado del recinto la aporta;
   - precio **vacío** salvo verificación en la ficha de venta.
3. Aprobar, reconociendo explícitamente las posibles coincidencias que
   muestre la interfaz.
4. Después:
   - la candidata en `approved`, con `published=true`;
   - una fila `event|la_elvira` con `verified=true` y precio `null` o el
     verificado;
   - `dup_events|0`.
5. Si no se revisa antes del 08-12 a las 22:00, rechazarla como función
   pasada: el archivado por hora la cerraría de todos modos al publicarse.

### 5.2 Mey Zamora — 11-12-2026 22:30, Club San Miguel

1. Antes: dos o tres filas `cand|mey_zamora`. En staging son `2de6a407`
   (base Ticketéalo) y `c57544c3` (cartelera del club). Puede haber además
   una de Comedy Pass.
2. Conservar la candidata con origen o compra en **Ticketéalo**. Editar:
   - comediante «Mey Zamora»;
   - recinto Club San Miguel;
   - **precio vacío** (nunca 0) hasta resolver la discrepancia entre
     0, 5.000, 6.000 y 7.000.
3. Aprobar con reconocimiento de coincidencias.
4. Rechazar las demás (club y, si existe, Comedy Pass) con la nota
   «misma función que <prefijo conservado>; una sola ficha por decisión
   editorial 2026-12-07». Usar **Rechazar**, no «Duplicado», si la interfaz
   exige afirmar una identidad que no está verificada a nivel de fuente.
5. Después:
   - una candidata `approved` y las demás `rejected`;
   - una sola fila `event|mey_zamora`, con precio `null`;
   - `dup_events|0`.

### 5.3 Chiqui Aguayo — 17-12-2026 19:30, Palermo Teatro Bar

1. Antes: dos filas `cand|chiqui_17_12`. En staging son `7deb8fab`
   (Palermo, año explícito) y `935cbc80` (Comedy Pass, año inferido).
2. Conservar la de **Palermo**:
   - compra: el producto de Comedy Pass del 17-12 a las 19:30;
   - precio 15.000 **solo** si se comprueba en el producto principal.
3. Aprobar con reconocimiento.
4. Rechazar la de Comedy Pass con la nota «misma función que <prefijo>;
   evidencia oficial de Palermo».
5. Después:
   - una fila `event|chiqui_17_12`;
   - las filas `chiqui_other|` **sin cambios** (11-12 19:30 y 22:00,
     13-01, 27-01, 01-04, 15-04 y 29-04 son funciones distintas);
   - `dup_events|0`.

### 5.4 Cinco pares pasados

Según el procedimiento del §2, con `past-pairs-check.sql`:
- antes y después de la operación;
- las 10 candidatas a `rejected`;
- `keep` sin cambios;
- `pending` baja 10;
- `events` sin cambios.

### 5.5 Resultado global esperado (staging)

| Medida | Cambio |
|---|---|
| `pending` | baja 10 (pares) + 1 (La Elvira) + 2 o 3 (Mey) + 2 (Chiqui) |
| `approved` | sube 3 |
| `events.active` | sube 3, o 2 si La Elvira ya pasó |
| `dup_events` | 0 |
| `hold` | sin cambios |

Producción [I]: ejecutar primero la misma comprobación de solo lectura.
Los casos pueden no existir allí o tener otros ID. Operar solo sobre lo que
la comprobación muestre.
