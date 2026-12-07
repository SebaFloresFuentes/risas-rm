# Revisión editorial: títulos D2 y siete posibles duplicados

Fecha: 2026-12-06 (America/Santiago). Solo lectura y recomendación. **No
se fusiona, elimina, aprueba ni publica nada automáticamente.** Etiquetas:
**[C]** comprobado en esta sesión; **[I]** informado o pendiente de
verificación.

## 1. D2 — títulos oficiales y denominaciones descriptivas

### Regla autorizada (2026-12-06)

- Se permiten denominaciones descriptivas conservadoras cuando no exista un
  título oficial, **solo con comediantes confirmados**.
- Internamente se distinguen (`identifyShow().kind`, notas editoriales y
  `showIdentification` del normalizador):
  - `official`: la fuente nombra el espectáculo de forma explícita (campo
    propio, texto entre comillas o segmento «Entradas <título> – …»);
  - `descriptive`: texto literal del título de la fuente, derivado por una
    regla (`title_after_confirmed_performer`, `title_before_con`,
    `title_without_performer_names`). No afirma que sea el nombre oficial de
    una gira o espectáculo.
- Una denominación descriptiva nunca existe sin intérpretes confirmados
  (prueba en `show-title.test.mjs`). No se inventan nombres artísticos,
  giras ni espectáculos: el texto siempre es el de la fuente, sin fecha,
  hora ni recinto.
- Corrección [C]: el paso de mayúsculas a título conserva siglas de talla y
  números romanos («TALLAS XL» → «Tallas XL», antes «Tallas Xl»).

### Los 11 casos derivados (artefacto 47722192644, normalización local) [C]

Todos son de Palermo Teatro Bar salvo el primero (Club San Miguel). Todos
quedan como `descriptive`.

| # | Fecha y hora | Intérpretes confirmados | Título original de la fuente | Denominación | Regla | Resultado y recomendación |
|---|---|---|---|---|---|---|
| 1 | 19-12 22:30 | Demian the Rat | DEMIAN THE RAT ESPECIAL NAVIDAD 🎄 | Especial Navidad | after_performer | Aceptable como descripción temática; no es una gira |
| 2 | 07-12 20:00 | Edo Caroe | Edo Caroe: Habla, Cobarde! Solo interacciones | Habla, Cobarde! Solo interacciones | after_performer | Aceptable; probable nombre del espectáculo, confirmar si se presenta como oficial |
| 3 | 08-12 22:00 | Felipe Izquierdo | La Elvira | La Elvira | without_performer_names | **Revisar antes de usar**: el texto podría nombrar un personaje, un ciclo o un lugar; sin evidencia adicional usar «Stand-up comedy» |
| 4 | 09-12 19:30 | Alison Mandel + Pedro Ruminot | Martes de pololeo con Alison Mandel y Pedro Ruminot | Martes de pololeo | before_con | Aceptable; formato o ciclo, no gira |
| 5 | 14-12 19:30 | Demian the Rat | Demian the Rat: Probando Quesito | Probando Quesito | after_performer | Aceptable |
| 6 | 15-12 19:30 | noestoycreici + lu namor + Tacacaje | Colitas de Mono 🎄 | Colitas de Mono | without_performer_names | Aceptable; show colectivo navideño |
| 7 | 16-12 16:15 | Adiel + Nacho Venegas | TALLAS XL | Tallas XL | without_performer_names | Aceptable tras la corrección de siglas |
| 8 | 18-12 19:30 | Camila Musante + La Ruffinelli + Sammy Tarot + Lily Zúñiga | NOT Panel | NOT Panel | without_performer_names | Aceptable |
| 9 | 23-12 22:15 | Gaby del Rio | Ambiciosa | Ambiciosa | without_performer_names | Aceptable |
| 10 | 30-12 19:00 | Isidora Arzúa | Isidora Arzúa Noche de Brujas | Noche de Brujas | after_performer | Aceptable como texto literal; el tema no coincide con la fecha, conviene confirmarlo en la ficha |
| 11 | 10-01-2027 19:00 | Pizarro + Mandreva + Quintana + Donoso | El Show del Bunker | El Show del Bunker | without_performer_names | Aceptable |

Resumen: 10 aceptables como denominación descriptiva; 1 (La Elvira) requiere
verificación. Ninguno se publica sin la revisión editorial habitual.

## 2. D6 — Atrápalo y Passline

Decisión del propietario (2026-12-06): **se posponen hasta después del
lanzamiento del MVP.** Se conserva la investigación en
`docs/d6-source-inventory.md`, `scripts/discover-atrapalo-leads.mjs`,
`scripts/lib/atrapalo.mjs` y `data/atrapalo-leads.json`. Passline sigue
desactivada en `data/multi-sources.json` y Atrápalo solo aporta pistas de
cobertura fuera del flujo. No se añaden fuentes nuevas para el MVP.

## 3. Siete pares de posibles duplicados (staging, solo lectura) [C]

Comparten URL de entradas, fecha y hora, con identidades de origen
distintas. Todos están `pending` y ninguno está publicado. Consulta del
2026-12-06 sobre `event_candidates` de staging; los ID son prefijos.

| # | Comediante | Espectáculo | Fecha y hora | Recinto | Fuentes e identidades de origen | Evidencia coincidente | Evidencia contradictoria o ausente | Recomendación editorial |
|---|---|---|---|---|---|---|---|---|
| 1 | Sin confirmar («Comedia de bar») | Sin título | 28-11 19:00 (**pasada**) | Club San Miguel / «Club De San Miguel» (San Miguel) | `952ffe96` Ticketéalo `cmvs95ukj0wnfl50jvh5o5t2h`; `881a1755` Club San Miguel `6ae21114688d355e09ccc82e` | Misma ficha de Ticketéalo; títulos equivalentes; alias del recinto; misma comuna | Precio 0 sin verificar (Ticketéalo) frente a sin precio; intérprete desconocido | Misma función con alta probabilidad. Ya ocurrió: no publicar; cerrar ambas en la revisión manual como función pasada |
| 2 | Claudio Michaux | Stand-up comedy | 01-12 19:00 (**pasada**) | Club San Miguel (San Miguel) | `1e4ca554` Ticketéalo `cmvrilt9y0qdol50j4kuu6218`; `1f543d8c` Club San Miguel `6ae20fb6688d355e09ccc82d` | Misma ficha, intérprete, precio 10.000, comuna | Ninguna material | Misma función. Pasada: no publicar; cerrar ambas |
| 3 | Felipe Avello (D7, no aplicado a la candidata) | Sin título | 02-12 20:00 (**pasada**) | Club San Miguel (San Miguel) | `5dade567` Ticketéalo `cmwvfguaa098do00kbf51ijkh`; `ca2fb059` Club San Miguel `6b0706dc199740a884b6a974` | Misma ficha, fecha y hora, recinto | Precio 25.000 solo en la cartelera del club; intérprete sin confirmar en las candidatas | Misma función. Pasada: no publicar; cerrar ambas |
| 4 | Luchito Jesús (sin confirmar) | Sin título | 03-12 22:00 (**pasada**) | Club San Miguel; Ticketéalo sin recinto | `c709885e` Ticketéalo `cmwctg1wt09nvpk0kju230cbv`; `8eab9165` Club San Miguel `6af514f8688d355e09ccc83f` | Misma ficha, fecha, hora y comuna | Recinto ausente en Ticketéalo (no descarta la coincidencia); precio 6.000 solo en el club | Misma función. Pasada: no publicar; cerrar ambas |
| 5 | Mey Zamora (D7, no aplicado a la candidata) | Sin título | **11-12 22:30** | Club San Miguel (San Miguel) | `2de6a407` Ticketéalo `cmwehhj1b0iw3pk0kbfn3vkvv`; `c57544c3` Club San Miguel `6afb9659688d355e09ccc849` | Misma ficha de Ticketéalo, fecha, hora y comuna | **Precio contradictorio: 5.000 (Ticketéalo) frente a 7.000 (cartelera del club)**; nota previa de posible duplicado con Comedy Pass (año inferido) | Probablemente la misma función. Publicar como mucho **una**: base Ticketéalo (boletería de la función, con ID propio), intérprete confirmado por el editor y precio solo tras verificarlo en la ficha de venta; si no se resuelve, publicar sin precio. Rechazar la otra con reconocimiento explícito de la coincidencia |
| 6 | Chiqui Aguayo | Stand-up comedy | 03-12 19:30 (**pasada**) | Palermo Teatro Bar (Providencia) | `bc95c879` Palermo `mb91fq6hh517v36iu4kiw5sy`; `57668382` Comedy Pass (clave URL heredada, **año inferido**) | Misma URL de Comedy Pass; la ficha de Palermo da la fecha 03-12-2026 explícita; mismo recinto y hora | Precio 15.000 solo en Comedy Pass | Misma función. Pasada: no publicar; cerrar ambas. D5 la mantiene ambigua y sin vínculo |
| 7 | Chiqui Aguayo | Stand-up comedy | **17-12 19:30** | Palermo Teatro Bar (Providencia) | `7deb8fab` Palermo `aii1mnsbwrrpb6guoyt1d4v4`; `935cbc80` Comedy Pass (clave URL heredada, **año inferido**) | Misma URL de entradas; fecha explícita 17-12-2026 en la ficha de Palermo; recinto, hora e intérprete | Precio 15.000 solo en Comedy Pass, sin contradicción | Misma función con alta probabilidad. Publicar **una**: base Palermo (fecha explícita, recinto oficial) con la URL de Comedy Pass y precio verificado; rechazar la otra con reconocimiento. D5 la deja ambigua (sin vínculo) hasta esa decisión |

Notas:
- Las cuatro funciones pasadas de Club San Miguel/Ticketéalo y la de Chiqui
  Aguayo del 03-12 ya no deben publicarse. Cerrarlas es una decisión
  editorial manual; la automatización no las toca.
- La base de datos ya exige reconocer las posibles coincidencias antes de
  aprobar y bloquea duplicados confirmados.
- Ninguna recomendación se aplica automáticamente.
