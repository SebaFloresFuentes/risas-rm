# Informe 20 — Análisis (solo lectura): política de «fuente especializada» para Comedy Pass

Fecha: 16-12-2026. **[C]** comprobado localmente · **[I]** informado (propietario/documentos) · **[P]** estimación o propuesta · **[NV]** no verificable.
Alcance: análisis local. Sin cambios de código, commit, push, deploy, escrituras remotas ni consultas de red; R4 y las tareas programadas intactas. Las afirmaciones de la página de Comedy Pass («¡Tu Entrada a la Comedia!», términos que permiten eventos diversos) son del propietario [I]; no se releyó la página.

## 1. ¿Puede asignarse E2? No es compatible con la definición vigente
- AGENTS.md: **E2 = afirmaciones compatibles de fuentes independientes sobre la misma función establecida**; «las etiquetas de fuente y las comprobaciones de host no autentican el contenido por sí solas». La especialización de una fuente es **una sola fuente** y su propia etiqueta [C].
- En código, E2 solo la produce `corroborateField` con ≥ 2 fuentes distintas, ambas E1, para la misma función (`scripts/lib/evidence-assessment.mjs`) [C]. Una regla «Comedy Pass ⇒ E2» rompería esa definición y la paridad con el motor SQL.
- Circularidad: el verificador independiente de Comedy Pass vuelve a leer **la misma ficha**; una categoría por especialización no sumaría evidencia independiente.
- Lo que sí es coherente: un **nivel E3 con procedencia propia** («inferencia documentada» = decisión editorial del propietario sobre la fuente). `SOURCE_COMPETENCIES` ya otorga `comedy` a Comedy Pass, pero eso solo permite que una afirmación *explícita* sea E1; no convierte la pertenencia a la cartelera en afirmación explícita.

## 2. Política simulada
1. Género explícito en la ficha → E1 (sin cambios; reglas conservadoras de CATEG-01 intactas).
2. Sin género explícito y sin señales de otro género → **«especialización de la fuente»: E3 con procedencia `specialized_source_default`** (no E2).
3. Señal de otro género (conflicto, o señal de otro género sin señal de comedia) → **revisión**.
4. Solo registros con función fechada (fecha y hora) en el host oficial; productos o páginas comerciales no califican.
5. Identidad, fecha, hora, ubicación, disponibilidad y duplicados: sin cambios.
6. Solo `comedypass.online`; ninguna ticketera generalista.

## 3. Resultados de la simulación [C]
| | E1 explícito | Especialización (E3 por defecto) | Revisión |
|---|---|---|---|
| **119 fichas** | 54 (45 %) | 65 (55 %) | 0 |
| **30 revisadas** | 16 | 14 | 0 |
- Las 14 de las 30 en «especialización» fueron juzgadas por el propietario como comedia (11 explícita, 3 probable): **0 errores** de la política. Las 119 incluyen 0 conflictos de género con el detector actual.
- Origen de las 65: «comedy» como apodo del recinto 32, «risas» 17, «chistes» 7, «reír» 4, «humor» 3, y 2 sin ninguna señal textual.
- Las 119 tienen fecha y hora en el título (0 sin ellas): el extractor ya exige función fechada [C]. No pude comprobar la cartelera en vivo en busca de productos/servicios [NV].
- **Limitación estadística:** 0 de 30 revisadas no son comedia ⇒ con 95 % de confianza la tasa de no-comedia en una muestra equivalente podría ser hasta ~10 % (regla de tres). Las 89 restantes no fueron revisadas. Basta como criterio asistido para aprobación manual; **no** valida automatizar la publicación (criterios de v1.1: ≥ 100 candidatas con negativos reales).

## 4. Impacto
- **Clasificación:** la categoría pasa de 54 reconocidas (E1) a 119 con una etiqueta clara (54 explícitas + 65 por especialización, distinguibles en la procedencia).
- **Elegibilidad:** con la variante **A (E3, evaluador sin cambios)** el requisito `categoria_comedia` exige E1/E2, así que **no cambia nada**. Solo cambiaría con la variante **B (el evaluador acepta la especialización para una lista cerrada de fuentes)**: sería un cambio de política deliberado, con enmienda a AGENTS.md y, para el motor real, de la regla SQL y pruebas de paridad (no para v1.0, cuya aprobación es manual). La categoría no es la restricción dominante: 35 de 119 (29 %) no tienen recinto y fallarían igual; el techo ≈ 20 de 291 [I, informe 01] lo fijan otros requisitos. Con E1 solo en 45 %, el techo realizable se reduciría a ~9 [P, supone independencia]; la variante B lo devolvería hacia ~20.
- **Verificador independiente:** hoy rechaza las 65 por `category_unconfirmed`. Con la política pasarían, pero sin evidencia independiente adicional (§1).
- **Carga administrativa [P]:** la revisión manual deja de tener que juzgar la categoría en el 55 % de las fichas de Comedy Pass: ~0,5 min × 65 ≈ 33 min en el inventario de 119 y ≈ 2 min/día con ~7 nuevas por día (R2: 7 de 10 nuevas eran de Comedy Pass) [C/P]. Es marginal frente al objetivo de 15 min/día; el efecto grande aparecería con un triaje por evidencia (M1), que no está autorizado.

## 5. Propuesta mínima (no implementada)
Variante A, ~0,5 día, solo `scripts/lib/comedy-category.mjs` y su llamada en `structured-evidence.mjs`: nuevo parámetro `specializedSource` (activado solo para `Comedy Pass` en host oficial y función fechada) que devuelve `inferred` + provenance `specialized_source_default` cuando no hay género explícito ni señales de otro género; el resto de reglas (marca, recintos, URLs, conflictos, `humor` ambiguo, nombre de artista) intacto; pruebas positivas/negativas; sin migraciones, sin cambios en evaluador ni SQL. Decisión de la variante B: aplazarla a v1.1 con una muestra revisada que incluya negativos reales y la enmienda expresa de AGENTS.md (no es mi decisión ni se toma por defecto).

## 6. ComediaTicket
En el repositorio solo aparece como **anfitrión de enlaces de venta** de eventos de Club San Miguel y Palermo Teatro Bar (comediaticket.cl) [C]; **no es una fuente de descubrimiento**. Sus eventos ya se descubren por los listados de esos recintos, donde la categoría es explícita («Stand Up»), así que el beneficio marginal es bajo. Como fuente futura podría aplicar el mismo criterio **solo** si: tiene identificador de registro verificado, host oficial añadido por el propietario, competencias definidas, términos revisados y su propia muestra revisada con negativos. No se implementa nada ahora.

## 7. Recomendación
Adoptar la variante A como mejora acotada si se desea que la categoría quede explicada, **sin E2** y sin cambiar elegibilidad; mantener la B como decisión de v1.1. Esperar a R4 antes de cualquier trabajo.
