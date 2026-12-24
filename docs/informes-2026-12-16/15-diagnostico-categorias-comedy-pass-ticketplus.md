# Informe 15 — Diagnóstico de clasificación de categoría (Comedy Pass y Ticketplus)

Fecha: 16-12-2026. **Solo lectura y análisis.** No se modificó ningún extractor, workflow, base de datos ni secreto; sin commit, push ni deploy; sin interferir con R4 ni con la rotación de Healthchecks.
Etiquetas: **[C]** comprobado hoy (código, datos locales o lectura pública puntual) · **[I]** tomado de informes/documentos previos · **[NV]** no verificable ahora.
Método: código de `main`/checkout actual; datos locales de la última ejecución completa guardada (`data/*-discovered.json`, `event-evidence-observations.json`, **30-11-2026 — desactualizados, 209 observaciones, 148 funciones de CP/PT/T+**); informes 01–06 y STATUS; y **6 solicitudes GET públicas de lectura** (identificadas, espaciadas 3 s, sin sesión): listado de Comedy Pass, 2 fichas de Comedy Pass (una ya vencida → 404), listado de Ticketplus y 2 fichas de Ticketplus. Nada de eso se guarda en el repositorio.

## 1. Resumen ejecutivo

1. **La categoría es hoy la barrera nº 1 de elegibilidad**, pero no la única: `categoria_comedia` falla en 80/80 y 31/31 de las candidatas con identidad resoluble (informe 01); corregirla sola da un **techo ≈ 20 elegibles de 291 (≈ 7 %)**, todas de Comedy Pass, y solo si además hay verificación independiente y se resuelven ambigüedades [I].
2. **Causa raíz en Comedy Pass: defecto nuestro, no de la fuente.** El extractor ya lee título y descripción corta de cada ficha (en las 119 locales hay descripción), pero `build-review-feed.mjs` **no pasa ningún `categoryContext`** para Comedy Pass ni para el multi-fuente (PuntoTicket) → el campo `comedy` queda `unknown` (CP 119/119, PT 17/17 en el archivo local) [C].
3. **Ticketplus: mezcla de limitación de la fuente y defecto nuestro.** La ficha no declara género (su JSON-LD es `MusicEvent` genérico, sin `genre`/`category`); la única señal estructurada es el listado oficial «Stand Up y Shows» (categoría mixta). El extractor descarta además la `description` del JSON-LD, que sí puede contener la señal. Hoy sale `inferred` (valor `stand-up-y-shows`) → E3 → no cumple [C].
4. **Hallazgo de seguridad (falso positivo latente):** el verificador de Comedy Pass acepta la categoría con una regex que también coincide con la **marca** («ComedyPass.cl» aparece en 115/119 descripciones): **28/119 (23,5 %) pasarían solo por la marca** [C, datos locales]. Hay al menos cinco regex de categoría distintas en el código [C].
5. **Reglas conservadoras propuestas** (§6) reconocerían con evidencia explícita ≈ **76 % de Comedy Pass (91/119)**; con términos débiles solo como inferencia, 117/119 (98 %). Ticketplus requiere primero conservar la descripción (muestra 1/1 con señal fuerte, **[NV] a escala**). PuntoTicket no mejora con reglas de título (0/17) y la palabra «comedia» procede del **nombre del recinto** en 8/17.
6. **Decisión de política pendiente del propietario:** si una frase explícita de género en la descripción oficial cuenta como **E1** o solo como **E3** (como hoy Ticketéalo). Sin E1/E2 la candidata sigue en revisión aunque la categoría esté «reconocida».

## 2. Cómo se identifica hoy la categoría [C]

| Fuente | Qué se pasa como `categoryContext` | Estado en `evidence.fields.comedy` | Nivel |
|---|---|---|---|
| Palermo Teatro Bar | `item.category` = `standup` (API del recinto) | confirmed | E1 |
| Club San Miguel | categoría de la cartelera = `Stand Up` | confirmed | E1 |
| Ticketéalo | `evidence.category` = `title_or_primary_description` (regex propia sobre título+descripción) | inferred | E3 |
| Ticketplus | constante `stand-up-y-shows` (taxón del listado) | inferred | E3 |
| PuntoTicket (multi-fuente) | `null` | unknown | E4 |
| **Comedy Pass** | **ausente (no se pasa)** | **unknown** | **E4** |

- `structured-evidence.mjs:36` solo marca `confirmed` si el valor es exactamente `standup` o `Stand Up` (lista fija de dos cadenas, no una función compartida).
- `assessField` (evidence-assessment): `inferred` → E3; `confirmed` + fuente competente + host oficial → E1; vacío/unknown → E4.
- El evaluador informativo exige `field('comedy')` (E1/E2) **y** que el valor coincida con `/stand.?up|comedia|comedy|humor/i`. La competencia `comedy` ya está concedida a las seis fuentes: **no hay que ampliar competencias**.
- Verificación independiente: la categoría llega como `attributes.category` (`'comedia'` en la ruta de Ticketplus/Ticketéalo; texto en Palermo) y el motor (SQL) la exige con `(stand.?up|comedia|comedy|humor)`. El evaluador informativo, en cambio, mira solo la observación [C].

## 3. Por qué hay candidatas de comedia en `unknown` [C salvo indicación]

| Causa | Fuente | Tipo |
|---|---|---|
| El feed no reenvía título/descripción como evidencia de categoría | Comedy Pass (119 locales; 81 candidatas futuras en R2 [I]) y PuntoTicket (17; 6 [I]) | **Defecto nuestro** (el dato ya se descarga) |
| La observación existe pero la verificación asociada no la cubre (identidad, límite de lote 25) | Ticketplus 6 / PuntoTicket 6 / CP 81 sin observación asociada [I, STATUS R2] | Identidad/cobertura, no categoría |
| `confirmed` solo para dos cadenas exactas | Ticketplus, Ticketéalo | Defecto de diseño (lista fija) |
| La ficha no trae género estructurado | Ticketplus, Comedy Pass | **Limitación de la fuente** |

## 4. Qué proporcionan las fuentes originales [C: lectura pública puntual]

**Comedy Pass (WooCommerce, tema Woodmart).**
- Título: «NOMBRE DÍA MES HH:MM HRS. RECINTO» (sin género).
- Descripción corta / `og:description` / `meta description`: texto libre; contiene «comedia», «risas», «humor», «stand up» en la mayoría; casi siempre cita la marca «ComedyPass.cl».
- «Categorías» de WooCommerce (clases `product_cat-*`): son **intérprete / recinto / ciudad** (`chiqui`, `palermo`, `comedy-restobar`, `santiago`, `mrferomonas`), **no género**. Sin etiquetas. El breadcrumb solo da «Tienda › Santiago».
- JSON-LD: dos `BreadcrumbList`; **sin `Product` ni `Event`** → ningún `category`/`genre`.
- Contexto: el sitio es una boletería de comedia, pero «la etiqueta de la fuente» no autentica el contenido (AGENTS).

**Ticketplus.**
- Listado oficial «Stand Up y Shows» (`/taxons/stand-up-y-shows`): categoría **mixta** («shows»); el menú global lista otras (`musica`, `teatros`, `familiar`…), lo que confirma que el taxón por sí solo no distingue comedia de otros espectáculos.
- Ficha: JSON-LD `MusicEvent` (tipo genérico de plataforma, **sin valor como evidencia de género**), `description` presente (en la muestra: «show laboratorio… chistes… comedia»), `Organization` («…DON COMEDIA SPA»), `Product` con descripción vacía; sin `genre`/`category`. Muestra de 2 fichas (una con `Product` solo por estar vencida) → **[NV] a escala**.
- Título: «Artista / localidad / recinto / fecha / hora» (sin género).

**PuntoTicket** [I: `d6-source-inventory`]: sin ID de ficha; `performer` en JSON-LD; en el multi-fuente se seleccionan enlaces cuyo **texto de ancla** contiene «stand up/comedia/humor»: esa condición se satisface con el **nombre del recinto** «Casa Comedia» (8 de 17 funciones locales). No se descargó nada nuevo de PuntoTicket [NV: descripción JSON-LD].

## 5. Limitaciones de la fuente frente a defectos nuestros

| Elemento | Limitación de la fuente | Defecto de nuestro código |
|---|---|---|
| CP no expone género estructurado | Sí | — |
| CP: no se reenvía la descripción como evidencia | — | **Sí** (feed) |
| CP: regex del verificador coincide con la marca | — | **Sí** (28/119 solo por «ComedyPass») |
| T+ sin `genre`; tipo `MusicEvent` genérico | Sí | — |
| T+ descarta `description` del JSON-LD | — | **Sí** (extractor) |
| T+ taxón = categoría mixta | Sí (no es prueba suficiente) | `confirmed` imposible salvo dos cadenas fijas |
| PT: palabra clave en ancla = recinto | Parcial | **Sí** (filtro de enlaces por palabra clave sin separar recinto) |
| Regex de categoría duplicadas y distintas | — | **Sí** (evaluador `stand.?up|comedia|comedy|humor`; verificador CP `…|humorista|comediante`; T+ verificador; Ticketéalo; SQL) |

## 6. Reglas conservadoras propuestas (un único ayudante compartido, p. ej. `scripts/lib/comedy-category.mjs`)

Entrada: título + descripción oficial (no el nombre del recinto, de la marca ni del intérprete). Pasos:
1. **Eliminar de la evidencia** marca y recinto: `Comedy Pass`, `ComedyPass.cl/.online`, `Comedy Restobar`, `Casa Comedia`, «Club de la Comedia», apodos/razones sociales (p. ej. «Don Comedia»), y el campo `location`; las listas viven en el catálogo de recintos/alias, no en una regex.
2. **Nivel A (explícito, candidato a E1):** `stand up|stand-up|standup`, `comedia`, `comedy`, `humorista(s)`, `comediante(s)`, `monólogo`, `improvisación` + (`comedia|humor|show`), `chistes` → como **afirmación de género** de la descripción oficial.
3. **Nivel B (débil, solo inferido/E3):** `risas`, `humor`, `chistoso`, `divertida`, `hilarante`, `reír`. Nunca basta para `confirmed`.
4. **Exclusiones/negativos (bloquean A y B → `conflict`/revisión):** `concierto`, `musical`, `obra de teatro`, `tributo`, `banda`, `fiesta`, `cena show`, `taller`, `curso`, `magia/mago`, `circo`, `ópera`, infantil/familiar. «Teatro» solo aparece en el recinto («Palermo Teatro Bar»): no cuenta.
5. **Nunca** usar: `@type` (`MusicEvent`), el taxón por sí solo, el dominio, el nombre del intérprete ni conocimiento externo sobre el artista.
6. Salida: `{ value:'comedia', tier:'A'|'B'|'none'|'conflict', excerpt (≤200 caracteres), matchedTerm, provenance:'official_title|official_description' }`; el estado `confirmed` solo con A y **si el propietario aprueba E1 por declaración explícita**; si no, `inferred`.
7. **Corroboración E2:** misma función (fecha, hora, título, recinto) en dos fuentes con categoría E1 → E2. Con datos locales solo 4 de 119 funciones de CP coinciden con Palermo/Club San Miguel [C]: aporte marginal.

## 7. Riesgo de clasificar mal otros espectáculos

| Riesgo | Dónde | Mitigación |
|---|---|---|
| Concierto/obra/musical con «comedia» (comedia musical, comedia teatral) | T+, PT | Negativos; «comedia» sola en T+ exige además término de nivel A de stand-up/humor; si hay negativo → revisión |
| Marca o recinto contados como evidencia | CP, PT | Paso 1 (detectado: 28/119 y 8/17) |
| Taxón mixto «Shows» | T+ | Taxón = E3 como hoy; confirmado solo con descripción nivel A |
| Intérpretes de comedia en espectáculo no cómico, o nombre artístico con «comedia» | todas | No usar el nombre; revisión si el título contiene la palabra |
| Falsos negativos (2 de 119 sin término; «chistes/chistoso» no cubiertos por la regex actual) | CP | Aceptables: quedan `unknown` y en revisión humana |
| Cambio del texto de la fuente | todas | Pruebas con fragmentos reales; verificación independiente re-lee la ficha; excerpt guardado |
Con los datos locales: **0 de 119** descripciones de CP contienen un término negativo (consistente con boletería solo de comedia) [C]; el riesgo real está en T+/PT, no medido a escala [NV].

## 8. Estimación de mejora (datos locales 30-11; sin ejecutar nada nuevo)

| Propuesta | Universo | Reconocidas | Nota |
|---|---|---|---|
| P1 Nivel A en título+descripción de CP, sin marca/recinto | 119 | **91 (76 %)** (6 ya en el título) | de 119 hoy `unknown` |
| P2 P1 + nivel B (solo E3) | 119 | 117 (98 %) | 2 siguen `unknown` (+28 solo inferidos) |
| P3 Verificador CP con regex sin marca | 119 | 28 (23,5 %) **dejarían de pasar solo por la marca** | corrección de seguridad, reduce falsos positivos |
| P4 T+ con `description` JSON-LD conservada | 12 | muestra 1/1 con nivel A; **estimación 10–11 de 12 [NV]** | exige ampliar el extractor y medir |
| P5 PuntoTicket por título | 17 | 0 (8 solo por nombre del recinto) | descartar; evaluar JSON-LD [NV] |
| P6 Corroboración E2 CP×Palermo/CSM | 119 | 4 | marginal |
Efecto en elegibilidad [I, informe 01]: con categoría confirmada pasan a elegibles **≈ 20 de 291** (todas CP, identidad `unknown`), T+ 0 (recinto 4, contradicción 1); las 49 ambiguas siguen en revisión. **No se promete un salto de elegibilidad.**

## 9. Separación de problemas

| Problema | Ejemplo / cifra | Resuelve este diagnóstico |
|---|---|---|
| **Categoría** | `categoria_comedia` 80/80; CP unknown 119/119 local | Sí |
| **Identidad de la función** | CP/T+: 45 observaciones sin candidata, 80 asociables por vínculo; `source_record_id` nulo en columnas (D5) | No (informes 01–07, E1) |
| **Duplicados / ambigüedad** | 49 ambiguas (44 nota editorial «posible duplicado»; 5 heurística); 15 grupos | No |
| **Verificación independiente** | cobertura ≈ 15 % (25 de ~170); límite de lote 25 | No (la categoría de la verificación es otra regex) |
| **Otros bloqueos** | recinto no identificado 8, contradicciones 2, ubicación RM 1 | No |
La categoría es **necesaria pero no suficiente**: ningún cambio aquí publica, ni autoriza publicación, ni modifica competencias de fuente.

## 10. Pruebas y plan por etapas (nada iniciado; cada etapa requiere autorización)

| Etapa | Contenido | Criterios de aceptación |
|---|---|---|
| **C0 (local)** Ayudante `comedy-category.mjs` + pruebas | Función pura; tabla de casos reales anonimizados (CP, T+, PT), marca/recinto/apodo, negativos, mutaciones | 100 % de casos; ningún falso positivo en negativos; test de paridad con el SQL `(stand.?up|comedia|comedy|humor)` |
| **C1 (local)** Evidencia en extractores | CP: reenviar título/descripción y excerpt; T+: conservar `description` JSON-LD (acotada); PT: separar recinto del ancla; sin solicitudes nuevas (se reutiliza el HTML ya descargado) | Fixtures; métricas antes/después con `candidate-metrics`; 0 cambios en identidad, fechas, precios |
| **C2 (local)** `structured-evidence` | Estado por nivel (A→`confirmed` solo si E1 aprobado; B→`inferred`); sustituir la lista de dos cadenas | Pruebas de `assessField`; sin ampliar `SOURCE_COMPETENCIES` |
| **C3 (local)** Unificar regex del verificador | Verificadores CP/T+/Ticketéalo y evaluador usan el ayudante (corrige los 28/119) | Pruebas de verificadores; documentar el endurecimiento |
| **C4 (staging, autorizado)** Ciclo sombra | R-run con evaluador HYBRID/EXTENDED y muestra editorial | Falsos positivos = 0 en muestra revisada a mano (≥ 30 CP, todas T+/PT); 0 publicaciones; motor `MANUAL|false` |
| **C5 (decisión)** Producción | Solo con decisión documentada y `check-production-promotion.mjs` | No se asume aplicable |
Depende de F1/R3b/D5 (no integrados) para medir en staging; no se toca la divergencia de `codex/fase2-p0`.

## 11. Decisiones que necesito del propietario

1. ¿Una frase explícita de género en la descripción oficial (nivel A) cuenta como **E1**, o se mantiene **E3** (como Ticketéalo) hasta corroborar con E2?
2. ¿Se autoriza endurecer el verificador de CP (C3) aunque reduzca de inmediato las verificaciones «exitosas» (hasta 28/119 locales)?
3. ¿Orden de prioridad frente a F1/D5 (E4 del informe 01) y el plazo del 28-12?

## 12. Lo que no se hizo
Sin cambios de código, datos ni configuración; sin escrituras remotas; 6 lecturas públicas puntuales; sin tocar R4, Healthchecks, Cloudflare ni secretos.
