# I — Diagnóstico local de las 82 candidatas sin artista o espectáculo identificado (solo lectura; nada corregido)

17-12-2026. Staging, pendientes reales con fecha ≥ 18-12 (excluye fixtures sintéticos). **[C]** conteos desde `event_candidates` y sus notas; **[I]** la atribución de causa es mi lectura de títulos y notas, no una auditoría de código fuente por fuente.

## Por fuente [C]
| Fuente | Total | Sin artista y sin espectáculo | Falta solo espectáculo | Falta solo artista |
|---|---|---|---|---|
| Comedy Pass | 38 | 29 | 6 | 3 |
| Club San Miguel | 16 | 16 | 0 | 0 |
| Ticketealo | 15 | 14 | 0 | 1 |
| Palermo Teatro Bar | 13 | 13 | 0 | 0 |

## Causa [C para la regla; I para el reparto]
La marca de la ingesta (`Pendiente:` en las notas) explica casi todo: **`comedian_not_confirmed` en 65 de 82** (Club 16, Comedy Pass 32, Ticketealo 15, Palermo 2) y `venue_not_confirmed` en 9 (Comedy Pass: faltaba el espectáculo con artista ya confirmado) y 11 de Palermo sin marca. El **espectáculo solo se rellena («Stand-up comedy») cuando el artista está confirmado**, por eso faltan ambos a la vez en 72 de 82. Es decir, el cuello de botella es una sola regla: el artista no se confirma.

| Causa | N [I] | Detalle |
|---|---|---|
| **1. Información presente en el origen, no confirmada por la regla** (normalización/catálogo: el nombre está en el título o en `artistas indicados por la fuente`, pero no coincide con alias ni estructura confirmada) | ≈ 60–65 (se solapa con 2 y 5) | Club 15 («X EN EL CLUB»), Comedy Pass ≈ 31 («ALEX ORTIZ 23 DE ENERO … COMEDY RESTOBAR»), Ticketealo 9, Palermo 2 + 11 con artistas estructurados |
| **2. Limitación del extractor** (título de espectáculo entre «…» o texto previo que no se separa del artista) | 6 | Comedy Pass: «Chistes del pi…», «Exageraldo «Celebrando 10 años…»», «Odioso!!! que vuelvan los 90», «Se me chispoteó», «Dalia Gutmann «No me calmo nada»», «Pen-último del año» |
| **3. Información ausente en el origen** (el título solo trae el nombre; no hay nombre de espectáculo aparte) | 6 | p. ej. Altoyoyo ×2, Chiqui Aguayo (Peñaflor): artista confirmado, sin espectáculo |
| **4. No corresponde a un espectáculo estándar o es formato** | ≈ 7 | «Muestra de taller Malgenio» ×2, «Comedia de bar», «Show de comedia Mal Portadas», «Comedia fuerte show LGTB», «Bingo Bebesaurias», «Fuente Carrasco Club San Miguel»; además «PRUEBA STAGING NO PUBLICAR» en Palermo (registro de prueba no marcado como sintético) |
| **5. Identidad / registros obsoletos** | 2 + 14 | 2 de Comedy Pass sin ID de origen (registros anteriores a D5); 14 comparten función (recinto, fecha, hora) con una ficha de otra fuente: duplicados entre fuentes por resolver, no datos faltantes |
Las categorías se solapan (p. ej. una ficha de la causa 1 puede ser también duplicado de otra fuente); la tabla asigna la causa principal.
**Palermo (13):** el origen sí entrega artistas estructurados, pero 11 se guardaron por la ruta de revisión de historial (`Historia: possible_match`, sin `Pendiente:`) con artista y espectáculo vacíos [I: consistente con el hallazgo A2; no verifiqué la ruta de código]. **75 de 82** llevan `Historia: possible_match`.
**Antigüedad:** creadas entre el 27-11 y el 17-12; ninguna fue actualizada después de crearse (0): no se enriquecen solas.

## Qué decidir (nada se hizo)
- Una **actualización única del catálogo de alias** con los nombres recurrentes (≈ 35–40 artistas/grupos distintos, estimado) confirmaría la mayoría de las ≈ 60–65 de la causa 1 sin tocar extractores; la confirmación del artista queda en poder del propietario (regla del proyecto: no inventar).
- Las de la causa 4 conviene **rechazarlas/archivarlas por lote** (no son función estándar); las de la causa 5 son un asunto de duplicados.
- Este diagnóstico reduce el beneficio esperado de la aprobación por lotes: la mayoría de las pendientes no son «simples» por un dato faltante que el lote no resuelve.
