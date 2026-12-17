# Propuesta D — Distinguir una ficha retirada o de función finalizada de un error real de extracción (borrador, NO implementado)

Restricciones: **no se relaja el control de cobertura** y **no se presupone** que la ausencia de JSON-LD signifique función finalizada. Etiquetas: **[C]** comprobado hoy; **[I]** inferido.

## 1. Evidencia reunida hoy (solo lectura; 5 consultas GET públicas a fichas de Ticketplus, sin reintentos del flujo)
| Ficha (función) | Inicio | HTTP | Título de la ficha | JSON-LD hoy |
|---|---|---|---|---|
| Paloma Salas / Ruta 78 (16-12 20:00) — la que falló en R4 | pasó (20:00) | 200 | «…16 DE DICIEMBRE / 20:00 HRS» | `Product` (sin `Event`) |
| Luis Slimming / Pudahuel (14-12 22:00) | pasó | 200 | 14 de diciembre 22:00 | `Product` |
| Luis Slimming / San Ignacio (04-12 20:30) | pasó | 200 | 04 de diciembre 20:30 | `Product` |
| Luis Slimming / Chicureo (03-12 22:00) | pasó | 200 | 03 de diciembre 22:00 | `Product` |
| Luis Slimming / San Ignacio (URL «10-de-diciembre») | — | 200 | **«13 de enero 20:30»** | `MusicEvent` + `Product` |
- [C] R3b (15-12) sí extrajo la ficha de Paloma Salas con `Event`; R4 (16-12 21:04, ~1 h tras el inicio) no.
- [C] Las tres fichas de funciones pasadas muestran el mismo patrón (200 + solo `Product`). Es coherente con «Ticketplus retira `Event` al pasar la función», pero n=4 **no** basta como regla.
- [C] Hallazgo adicional: Ticketplus **reutiliza una URL** para otra fecha (la ficha «10-de-diciembre» ahora es del 13-enero): el slug no identifica la función; coincide con el caso `e11af9ff-…` (dos candidatas, 10-12-2026 y 13-01-2027).
- [C] En R4 la ficha de Paloma seguía en el listado de la categoría (`linksFound 8`); las otras fichas pasadas no se listan: un listado con enlace a una ficha ya vencida no prueba que la función continúe.
- Limitación: las pruebas son de una sola ventana (≈22:30 del 16-12). No se sabe si Ticketplus quita `Event` por hora de inicio, por fin del día o por otra regla.

## 2. Clasificación propuesta de cada ficha fallida (solo diagnóstico)
El extractor seguiría marcando el fallo (`no_json_ld`) y el estado de la fuente seguiría siendo `incomplete`. La clasificación **no cambia el estado**; solo añade a cada elemento de `failures` un diagnóstico y una evidencia.

| Clase | Condiciones (todas) | Tratamiento |
|---|---|---|
| `future_extraction_error` | La función conocida de esa URL empieza en el futuro, o la URL/función es desconocida, o hay indicios de fallo del extractor (ver §3) | **Error real.** Cobertura incompleta, bloquea como hoy. |
| `finished_unconfirmed` | Función conocida con inicio **pasado** (margen ≥ 3 h) **y** la ficha sigue accesible con estructura distinta, sin evidencia explícita de cierre | Cobertura incompleta; **requiere decisión humana**. Es el caso de Paloma hoy (probable, no probado). |
| `retired_confirmed` | Función conocida con inicio **pasado** **y** evidencia positiva e independiente de cierre: HTTP 404/410, redirección a la categoría, o declaración explícita de «finalizado/agotado» en el contenido de la ficha, con al menos una prueba corroborante | Cobertura incompleta con etiqueta «retirada confirmada». **Fase 1: sigue siendo incompleta.** |
| `source_breakage` | ≥ 50 % de las fichas de la fuente fallan, o falla la ficha canario | Error de fuente; bloquea. |
Cualquier ambigüedad cae en `future_extraction_error` o `finished_unconfirmed`, nunca en `retired_confirmed`.

## 3. Señales (cada una con su peso) para distinguir
1. **Inicio conocido de la función** (de la base: candidata/evento para esa URL o observaciones previas con `Event`): requisito necesario para cualquier clase distinta de error. Inicio futuro o desconocido ⇒ error.
2. **Historial de la ficha:** había `Event` en la corrida anterior (R3b) y ahora no ⇒ cambio de estructura, no ficha siempre vacía. Un cambio de estructura **antes** del inicio de la función ⇒ error real.
3. **Título/fecha de la ficha** coincide con la función conocida (16-DIC 20:00 coincide) y está en el pasado: señal documentada (E3), no explícita.
4. **Estado HTTP y destino final:** 404/410/redirect a categoría ⇒ retiro explícito (E1-débil: la fuente declara que ya no existe).
5. **Marcadores textuales de cierre** (`finalizado`, `agotado`, `no disponible`) **solo** como corroboración, nunca solos (frágiles al idioma/plantilla). En la ficha de Paloma **no** se encontró ninguno **[C]**.
6. **Estructura actual:** `Product`/`Offer` sin `Event` junto a un título con fecha pasada: compatible con cierre, pero **no concluyente**.
7. **Canario de extractor:** si el resto de fichas de la misma fuente se parsean bien (5 de 6 en R4) se descarta un cambio global de plantilla; si fallan varias, `source_breakage`.
8. **Corroboración cruzada** (opcional): otra fuente independiente lista esa función como pasada o la omite tras su fecha.
9. **Reutilización de URL:** si el título de la ficha trae otra fecha distinta de la conocida (caso San Ignacio) ⇒ no es retiro: es **identidad reutilizada** y requiere revisión.

## 4. Dónde implementarlo (mínimo) y cómo no relajar el control
- Solo en la **etapa de diagnóstico**: tras el descubrimiento, un script puro (`scripts/lib/discovery-failure-classifier.mjs`, probado) recibe `failures`, el manifiesto, el historial de la base de **solo lectura** (a través de las RPC ya usadas por el flujo; sin nuevas) y la hora de Santiago; emite `failures[].classification` y `evidence`. No cambia `assessDiscovery` ni `discovery-health`: `status` seguirá siendo `incomplete`.
- El resumen de la ejecución lista cada ficha fallida con su clase y evidencia, para que la decisión sea humana y trazable.
- **Fase 2 (opcional, decisión aparte):** si tras varias ejecuciones la clasificación `retired_confirmed` demuestra cero falsos positivos, evaluar un estado `complete_with_confirmed_retirements`. Exigiría pruebas propias, decisión documentada del propietario y no se implementaría sin ella. Hasta entonces, **cobertura incompleta como hoy**.
- Para el caso de hoy: una consulta manual y única de la ficha, una anotación editorial y, si quiere, un periodo de observación; sin cambios de código.

## 5. Pruebas
Tabla de decisión con casos: función futura + sin JSON-LD (error), función pasada + 404 (`retired_confirmed`), función pasada + 200 con `Product` (`finished_unconfirmed`), función pasada + título con otra fecha (`reuse`), ficha desconocida (error), varias fichas fallando (`source_breakage`), relojes en el límite del margen de 3 h y cambio de zona horaria (America/Santiago), manifiesto con fuente `success` (no se clasifica). Prueba de que el clasificador nunca muta el estado de la fuente ni `assessDiscovery`.

## 6. Riesgos
Falsos positivos de «finalizada» sobre una función futura con plantilla rota (mitigado: exige inicio pasado conocido); depender de textos de la plantilla (solo corroboración); consultas adicionales a la fuente (mitigado: ninguna en fase 1, usa lo ya descargado); sesgo de muestra (n=4).

## 7. Reversión
Es solo diagnóstico: revertir el commit elimina el campo `classification`; no hay cambios de datos ni del estado de cobertura.
