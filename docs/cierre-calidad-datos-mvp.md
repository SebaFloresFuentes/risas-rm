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
