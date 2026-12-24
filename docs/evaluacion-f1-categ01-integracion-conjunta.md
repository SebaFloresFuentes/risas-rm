# Evaluación local de F1 y CATEG-01 respecto de la integración conjunta (2026-12-19) — NO integradas

Método: `git merge-tree` contra `local/integracion-conjunta` (sin tocar el árbol) y lectura de los diffs. Ninguna rama se modificó.

## F1 — `local/f1-batch-prioritization` (`a4abee4`, base `929c61f`)
- **Contenido:** `scripts/lib/batch-prioritization.mjs`, su prueba y una nota; 3 archivos nuevos, 369 líneas. No toca código existente.
- **Compatibilidad / conflictos:** fusión limpia (0 conflictos). Independiente del cerrojo, el archivado y D5-sync (sin SQL, sin workflows).
- **Beneficio operativo:** hoy el lote verifica 25 de 157 pares (15,9 %) y selecciona por orden; F1 prioriza qué pares verificar primero (p. ej. próximos y de mayor valor) sin cambiar límites (25/10/15 min/≥3 s). Mejora la cobertura útil, no la cobertura total.
- **Riesgo de regresión:** bajo mientras no se conecte; **conectarlo exige cambiar `scripts/lib/independent-batch.mjs`**, archivo incluido en la huella del lote.
- **Hashes del verificador:** la biblioteca por sí sola **no** cambia ninguna huella. Al conectarla a `independent-batch.mjs` cambia la huella **del lote** (`46e955b6…`); la huella del proceso hijo (`e094366b…`, guardada en la base) no cambia salvo que se modifique `verify-independent-source-staging.mjs` o el verificador.
- **Pruebas adicionales:** pruebas de integración de selección con los límites por fuente y de equidad (ninguna fuente se queda sin cupo), que el orden sea determinista e idempotente, y una repetición completa del ciclo sombra en staging (nueva autorización de despacho) porque la huella del lote cambia.
- **Estimación:** integrar la biblioteca 0,25 día; conectarla y probar 0,5 día; ciclo de revalidación en staging 0,5 día (con aprobación del verificador). Total ≈ 1,25 días.

## CATEG-01 — `local/categ01-category-evidence` (`94c3101`, `ca15b7a`; base `542e148`)
- **Contenido:** reglas únicas `comedy-category.mjs` (declaración explícita de género; la marca, el recinto o la URL no confirman) usadas por `structured-evidence.mjs`, `independent-source-verifier.mjs`, `build-review-feed.mjs` y `discover-ticketplus.mjs`; 6 archivos, +354/−6.
- **Compatibilidad / conflictos:** **1 conflicto** en `scripts/lib/independent-source-verifier.mjs` (la rama C modificó el mismo archivo tras `542e148`); el resto fusiona sin conflicto. Resolución manual necesaria, preservando la cobertura parcial y el cálculo de hashes de C.
- **Beneficio operativo:** reduce falsos positivos de categoría (p. ej. `MusicEvent` de la plataforma) y la reclasificación manual; es el origen de buena parte de las exclusiones por categoría (Club −3, Ticketealo −15, Palermo −7) que hoy se manejan por reglas ad hoc.
- **Riesgo de regresión: medio.** Cambia la clasificación de candidatas y la evidencia estructurada (`category_conflict`), por tanto qué observaciones se verifican y la cantidad de pares del lote; puede cambiar resultados del ciclo ya validado.
- **Hashes del verificador:** **cambia ambas huellas** (`independent-source-verifier.mjs` figura en las listas de archivos de la huella del lote y del proceso hijo). Las 25 verificaciones vigentes (vencen el 20-12 ~17:10 UTC) quedarían ligadas a una versión anterior: se necesita un ciclo nuevo para que la huella nueva exista en la base.
- **Pruebas adicionales:** casos de regresión por fuente (Comedy Pass, Ticketplus, resto sin cambios), «Fiesta»/«Club San Miguel» sigue sin clasificarse como comedia, `category_conflict` y su efecto en D5/identidad (no debe alterar vínculos), y comparación antes/después del feed de revisión sobre los artefactos del ciclo 3 (ya conservados) sin consultar proveedores.
- **Estimación:** resolver el conflicto y pruebas locales 1 día; comparación con artefactos 0,25 día; revalidación en staging 0,5–1 día. Total ≈ 2 días.

## Recomendación (para tu decisión antes del 23-12)
Ninguna es requisito P0 de v1.0 y ambas cambian huellas del verificador y exigen un ciclo de staging adicional. Para proteger el 28-12: **F1 puede entrar después del cierre de P0 si hay ventana de staging (≈1,25 días); CATEG-01, por su riesgo medio y su conflicto, es candidata a v1.1** salvo que se priorice la reducción de exclusiones manuales. Ninguna debe integrarse antes de que la cadena de migraciones P0 esté validada en staging.

**Decisión del propietario (2026-12-19):** CATEG-01 pasa a **v1.1** (sin ampliar su alcance). F1 queda como **candidata a v1.0 condicionada** a completar con éxito el P0 en staging y a disponer de tiempo para revalidar antes del 23-12. F1 no se integra todavía.
