# Informe 16 — CATEG-01: evidencia de categoría de comedia (implementación local y aislada)

Fecha: 16-12-2026. Etiquetas: **[C]** comprobado hoy · **[I]** informado/documentos · **[NV]** no verificable aquí.
**Alcance cumplido:** implementación exclusivamente local en un worktree independiente. **Sin commit, push, deploy, migraciones, escrituras en staging/producción, workflows, Healthchecks ni secretos. R4, ramas existentes, F1, E1/D5 y recentRun intactos.**

## 1. Decisiones del propietario aplicadas
1. Declaración explícita e inequívoca de género en la descripción oficial → puede ser **E1** (no reemplaza identidad, fecha, recinto ni demás condiciones).
2. Términos débiles, ambiguos o promocionales → **E3 inferida**.
3. Verificador de Comedy Pass endurecido aunque baje el volumen (precisión sobre volumen).
4. Marca ComedyPass.cl, nombres de recinto (Casa Comedia…) y listados mixtos no son evidencia de género por sí solos.
5. Categoría = P0 de calidad del motor v1.0; F1 y D5/E1 siguen siendo necesarios y no se sustituyen.

## 2. Entorno aislado [C]
- Worktree `../risas-rm-categ01`, rama nueva **local** `local/categ01-category-evidence` creada desde **`542e148`** (R3b). No se modificó ninguna rama existente; sin commits (cambios solo en el árbol de trabajo; `git add -N` solo para generar el diff).
- Línea base en `542e148`: **410/410** pruebas. Después: **422/422** (+12 nuevas), ESLint 0 avisos, `tsc --noEmit` correcto (tras `next typegen`, archivos generados no versionados).
- `npm run build` **no se pudo completar** en el worktree: falla con «supabaseUrl is required» al recopilar `/locales`/`/sitemap.xml` porque el worktree limpio no tiene variables de entorno (no se copiaron secretos). No hay cambios en `app/`, `next.config.ts` ni `tsconfig.json` respecto a `542e148` [C]: el riesgo de build es nulo por construcción, pero **no se ejecutó** (CLAUDE.md exige verificarlo en el entorno de integración).
- Los 4 archivos modificados son **idénticos en `542e148` y en el `HEAD` actual (`929c61f`)** [C: `git diff` vacío], de modo que el parche aplica en ambos sin conflicto.

## 3. Diff (320 líneas añadidas, 6 eliminadas) — parche completo: `docs/informes-2026-12-16/evidencia-categ01/categ01.patch`
| Archivo | Cambio |
|---|---|
| `scripts/lib/comedy-category.mjs` (**nuevo**, 126 líneas) | **Única** implementación de las reglas: `assessComedyCategory` y `comedyEvidenceField`. |
| `scripts/lib/structured-evidence.mjs` | Para Comedy Pass y Ticketplus calcula `evidence.fields.comedy` con el ayudante a partir de título y descripción; conserva el comportamiento anterior (taxón → E3) para el resto; añade el conflicto `category_conflict` cuando hay señal de otro género. Procedencia, método y extracto acotado (≤200) se guardan en el campo. |
| `scripts/build-review-feed.mjs` | **Corrige la pérdida de evidencia:** Comedy Pass y Ticketplus reenvían la `description` en `sourceEvidence` (antes se descartaba). |
| `scripts/discover-ticketplus.mjs` | Conserva la `description` del JSON-LD del evento (≤1500 caracteres, espacios normalizados); sin solicitudes nuevas. |
| `scripts/lib/independent-source-verifier.mjs` | Elimina `COMEDY_CONTEXT` (verificador de Comedy Pass) y la regex sobre `@type`+`description` (JSON-LD/Ticketplus): ambos usan el ayudante; el `@type` de plataforma (p. ej. `MusicEvent`) ya no cuenta. |
| `scripts/tests/comedy-category.test.mjs` (**nuevo**) | 12 pruebas (ver §5). |
**No se tocó:** `supabase/` (guardas B.3, protección E0.2, motor, RPC), `.github/`, evaluador informativo, `evidence-assessment` (competencias de fuente), identidad, duplicados, resolutor, publicación [C: `git diff --stat`].

## 4. Reglas implementadas (`comedy-category.mjs`)
1. **Se excluyen como evidencia** (antes de buscar términos): URLs y dominios, `@usuarios`, `#etiquetas`, llamados comerciales («compra ya tus entradas…», «entradas a la venta…», «link en la bio»), marca (`comedy pass`, `comedypass`), recintos y alias conocidos (`comedy restobar`, `casa comedia`, `club de la comedia`, `comedy club`, `don comedia`, `taller de nueva comedia`) y el recinto informado de la función.
2. **Señal de otro género** (concierto, musical, obra de teatro, tributo, banda, infantil/niños, familiar, taller/curso/clase, ópera, ballet, circo, magia, «comedia musical/teatral/romántica/dramática», drama, cena show, fiesta): si coexiste con una señal de comedia → `conflict` (nunca confirmada, `category_conflict`); sin señal de comedia → `unknown` (no es un conflicto).
3. **Explícito → `confirmed` (E1 con fuente competente):** `stand up|stand-up|standup`, `comedia`, `comedy show/night/special`, `humorista(s)`, `comediante(s)`, `improvisación cómica/de comedia/de humor`, `monólogo de humor/cómico`.
4. **Débil → `inferred` (E3):** `comedy` suelto, `humor`, `risas`, `chiste(s)/chistoso`, `divertido/hilarante/gracioso`, `cómico`, `improvisación`, `reír`.
5. Nunca se usa: `@type`, listado/taxón, dominio, nombre del intérprete, conocimiento externo.
6. Salida auditable: `{value, status, tier, term, excerpt, source:'title'|'description', provenance}`; el campo de evidencia guarda `provenance` (`official_description_explicit_genre`, `official_description_weak_term`, `official_text_conflicting_signal`…), `method` y `evidence` (extracto); el esquema de la base solo exige `status` y `provenance`, así que **no requiere migración** [C: `202611300001_structured_event_evidence.sql`].
- **Corrección durante la implementación (hallazgo propio):** un primer intento trataba `comedy` suelto como explícito; las pruebas con las 119 fichas mostraron que en 32 descripciones «el comedy» es el **apodo del recinto** (Comedy Restobar/Barbones Comedy). Pasó a débil (E3). Por eso el informe 15 sobrestimaba el resultado (ver §6).
- **Duplicación de reglas:** se elimina la regex del verificador de Comedy Pass y la del verificador JSON-LD. **Quedan** (fuera de alcance, sin riesgo nuevo): la regex del evaluador informativo y la del motor SQL (validan el valor ya canónico `comedia`), la regla propia de Ticketéalo (`scripts/lib/ticketealo.mjs`, inferida) y la comprobación de `category` estructurada de Club San Miguel/Palermo. Unificar Ticketéalo requeriría tocar su extractor reconfirmado en D5: se deja a v1.1.

## 5. Pruebas (12 nuevas; suite 422/422) [C]
Positivas y negativas de: stand-up; humor; improvisación cómica; comedia (incl. «comedia musical» como conflicto); ComedyPass.cl sin género explícito (URL, dominio, @usuario, #etiqueta, llamado comercial; la marca no anula un género explícito real); Casa Comedia / Comedy Restobar / Club de la Comedia / Don Comedia / @tallerdenuevacomedia sin género explícito (y el recinto no tapa un «stand up» real); conciertos; teatro no cómico; espectáculos infantiles; taller de stand-up; categorías mixtas (Ticketplus nunca se confirma por el taxón); descripciones ambiguas, genéricas, vacías y `undefined`; texto promocional.
Integración: `structuredEvidence` (Comedy Pass, Ticketplus, Palermo y Club San Miguel no cambian ni leen la descripción) con niveles `assessField` E1/E3/E4; forma válida para la base; verificador de Comedy Pass (marca, recinto o término débil ya no confirman; «divertida jornada de comedia» sí); verificador JSON-LD (`MusicEvent`/`ComedyEvent` sin texto, «comedia musical» y razón social «DON COMEDIA» no verifican; descripción explícita sí). Las 410 pruebas previas pasan sin modificación (incluidas `workflow-separation` y las de guardas).

## 6. Métricas comparativas — 119 fichas de Comedy Pass [C] (`evidencia-categ01/compare-categ01.mjs`; salida en `comparacion-119-fichas.txt`)
Datos: `data/comedypass-discovered.json` (30-11-2026, desactualizados). **Señal detectada ≠ clasificación editorialmente correcta**: abajo se separan.
| | Antes | Después |
|---|---|---|
| Campo `comedy` de la observación (E1/E3/E4) | `unknown` (E4) en 119/119 | **E1 = 53 (44,5 %)** · **E3 = 64 (53,8 %)** · **E4 = 2 (1,7 %)** · conflictos 0 |
| Verificador de Comedy Pass (regex antigua sobre título+descripción) | «pasa» en 119/119 (incluía marca y apodos de recinto) | **53 confirman**; **66 dejan de pasar** (64 débiles + 2 sin señal) |
| Términos que confirman | — | `comedia` 37, `stand-up` 16 (origen: descripción 48, título 5) |
| Extractos con URL o marca | — | 0 de 53 |
- **Corrección al informe 15:** allí se estimó 91/119 (76 %) reconocidas con evidencia explícita; el valor real con la regla corregida es **53/119 (45 %)**, porque 32 coincidencias eran el apodo del recinto («el comedy»). Es el efecto buscado de «precisión sobre volumen».
- **Revisión documental de las 53 confirmadas** (extractos): todas son afirmaciones de género sobre el espectáculo («una noche de comedia», «show de stand up comedy», «jornada de comedia», «voces destacadas de la comedia chilena», «el nuevo show de stand-up de…»). Sin falsos positivos aparentes en lectura; **no sustituye una revisión editorial** del propietario/editor: esta fue una lectura mía de los extractos, no una validación editorial independiente [NV].
- **Las 64 inferidas** (p. ej. «una jornada de risas imperdible», «experiencia de humor», «vuelven al comedy») y **2 sin señal** (Claudio Michaux, Mauricio Palma: descripciones sin término de género) siguen en revisión. Editorialmente probablemente son comedia, pero el texto no lo declara: es un límite de la fuente, no una regla por relajar.
- **Elegibilidad:** la categoría es condición necesaria, no suficiente. Techo ≈ 20 de 291 [I, informe 01], condicionado a verificación independiente y resolución de ambigüedades; con E1 en 45 % de CP el techo práctico baja en proporción [estimación, NV].
**Ticketplus — sin extrapolar [C/NV]:** no hay descripciones guardadas de Ticketplus (el extractor las descartaba), por lo que **no se estima ningún porcentaje**. Demostración con **una** ficha pública (Luis Slimming, 30-12, JSON-LD `MusicEvent`, descripción de 558 caracteres): `confirmed`, término `comedia`, origen descripción, extracto sin URL/marca; sin la descripción habría quedado `inferred` por el taxón. Una sola ficha no permite estimar cobertura: se medirá con la primera ejecución de descubrimiento posterior a la integración. PuntoTicket: **sin cambios** (v1.1); su descripción no se conserva y no se amplió el alcance.

## 7. Riesgos residuales
1. **Cobertura de Ticketplus desconocida** hasta la primera extracción con descripción (puede ser parcial: la propia plataforma tipifica todo como `MusicEvent`).
2. **E1 sigue siendo una afirmación del extractor**: la base no inspeccionó la fuente; la verificación independiente re-lee la ficha y ahora usa la misma regla. Una descripción editada por el proveedor puede cambiar el resultado.
3. **Precisión sobre volumen:** el verificador de Comedy Pass rechazaría hasta 66/119 fichas con la regla antigua que hoy «pasaban»; por lo tanto el número de verificaciones exitosas bajará (decisión 3 del propietario). Revisar los umbrales de cobertura (R2: ≈15 %).
4. **Lista cerrada de alias de recinto/marca:** un recinto nuevo con palabra de género en su nombre podría confirmarse hasta que se registre (se mitiga excluyendo siempre el recinto informado de la propia función). Añadir alias es un cambio revisado.
5. **Palabras negativas amplias** (p. ej. «fiesta», «familiar», «clase») pueden mandar a revisión una función legítima; falla hacia la revisión, no hacia la confirmación.
6. **Cambio de forma de la observación** (`method`, `evidence` en el campo `comedy`; `category_conflict` en conflictos): compatible con el esquema vigente, pero no se probó contra staging ni contra el evaluador SQL real [NV, sin escrituras autorizadas].
7. **Regex residuales** (evaluador, SQL, Ticketéalo) sin unificar; riesgo bajo (validan valores ya canónicos) pero deuda para v1.1.
8. **`npm run build` no verificado** (§2) y suite probada con el `node_modules` del checkout principal enlazado.
9. Datos de comparación del 30-11; pueden haber cambiado las descripciones.

## 8. Recomendación de integración
- **No integrar todavía.** Orden sugerido para el objetivo del 28-12 (alcance mínimo, 4 archivos + 2 nuevos): (1) su revisión editorial de la muestra §6 (las 53 y 10 de las 64 inferidas); (2) aplicar el parche sobre la rama que decida integrar D5/E1 (compatible con `542e148` y `929c61f`) en una PR **aparte**, con `npm test`, lint, tsc y **build en CI/entorno con variables**; (3) ciclo de descubrimiento en modo sombra en staging (**requiere autorización**) para medir Ticketplus real y la cobertura de verificación; (4) solo entonces evaluar elegibilidad HYBRID/EXTENDED. Sin promoción a producción: `check-production-promotion.mjs` debe ejecutarse antes de proponerla.
- La corrección no resuelve identidad (D5/E1) ni cobertura (F1): ambas siguen pendientes y son necesarias para que la categoría produzca elegibles.

## 9. Pendientes
Confirmación del propietario para: ejecutar el ciclo sombra en staging (C4); revisar la muestra editorial; decidir la rama destino. Roadmap de lanzamiento: **no existe aún un documento de roadmap en el repositorio**; no se creó uno. STATUS.md actualizado.
