# Informe 17 — CATEG-01: consolidación local, revisor editorial, build y roadmap

Fecha: 16-12-2026. **[C]** comprobado hoy · **[P]** propuesta · **[NV]** no verificable.
Sin push, deploy, escrituras en staging/producción, workflows, Healthchecks ni cambios en R4, F1, E1 o recentRun.

## 1. Consolidación local [C]
- Diff revisado línea a línea (6 archivos, +320/−6). Escaneo de patrones de credenciales (JWT, `sbp_`, `service_role`, tokens, claves privadas, URLs de ping, `ghp_`): **sin coincidencias**. Solo archivos de CATEG-01; ninguno de `supabase/`, `.github/`, `app/` ni configuración.
- Una corrección menor al revisar: el verificador de Comedy Pass pasaba `partial.attributes.venue`, un valor que puede no existir en ese punto; se sustituyó por el recinto de la observación (`observation.evidence.fields.venue.value`), que es el dato correcto para excluir el nombre del recinto. Sin cambio de comportamiento en las pruebas.
- **Commit local** en `local/categ01-category-evidence`: **`94c3101fccb3fdaeafb454d7accb9151ad8262f6`** (base `542e148`; autor del repositorio; coautoría Claude). Árbol de trabajo limpio.
- **`npm test`: 422 pruebas, 422 correctas, 0 fallos, 0 omitidas** (salida en `evidencia-categ01/npm-test-422.txt`). ESLint: 0 avisos. `tsc --noEmit`: correcto (tras `next typegen`).
- Worktree independiente conservado: `../risas-rm-categ01`. Parche regenerado desde el commit: `evidencia-categ01/categ01.patch`.

## 2. Revisor editorial [C]
`evidencia-categ01/revisor-categ01.html` (51 KB, un solo archivo, CSP `default-src 'none'`, sin red; construido con `build-categ01-reviewer.mjs`, mismo formato y CSP que `build-sample-review.mjs`).
- **30 fichas de Comedy Pass: 15 E1, 13 E3, 2 E4** (según el motor), orden mezclado con semilla fija. Priorizadas: fichas con «el comedy»/apodo de recinto, marca, recinto con palabra de género, teatro/podcast/taller/unipersonal, términos débiles; una ficha por intérprete.
- **La clasificación del motor está oculta**: aparece solo con «Revelar», con aviso si quedan fichas sin decidir; el JSON exportado indica si se reveló antes de exportar.
- Cada ficha: título, descripción completa, fuente, recinto declarado, enlace original y 4 opciones (comedia explícita / probablemente comedia / no es comedia / indeterminada) + observaciones. Progreso y decisiones en `localStorage` (no funciona bajo `data:`; con el archivo local sí) y **exportación JSON**.
- Verificado en el navegador integrado: 30 tarjetas, 120 opciones, motor oculto, el progreso se actualiza al decidir.
- Comparación posterior: `node build-categ01-reviewer.mjs --compare clave-categ01.json <decisiones.json>` → tabla nivel del motor × decisión. **La clave (`clave-categ01.json`) revela la clasificación: no abrirla antes de decidir.**
- Cómo leerla: «E1 y no_comedia» = falso positivo grave; «E3 y comedia_explicita» = el texto declara el género y la regla lo pierde (falso negativo); «E3 y comedia_probable» es el comportamiento esperado.

## 3. Integración [P]
No se integra en `codex/fase2-p0`. Orden: R4 con el código actual → revisión editorial → **PR independiente** hacia la rama de staging (aplica sobre `542e148` y `929c61f` sin conflicto) → ciclo sombra con CATEG-01 solo con **autorización expresa posterior**.

## 4. Build [C] / propuesta [P]
- **Hallazgo:** `npm run build` falla en un worktree limpio solo por la falta de `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_ANON_KEY` (las páginas dinámicas crean el cliente al recopilar datos). No se copió ningún `.env`.
- **Ejecución correcta hoy:** `npm run build` (Webpack) con variables **ficticias solo en la línea de comando** (URL `http://127.0.0.1:9`, clave de texto «placeholder»): terminó correctamente, rutas generadas (`/`, `/admin*`, `/eventos/[slug]`, `/locales`, `/sitemap.xml`…). Es un build de compilación, **sin acceso a datos reales**.
- **Alcance de la afirmación:** el build local pasó con configuración aislada; **no lo declaro aprobado** como validación de la PR hasta que corra en CI. 
- **Propuesta segura para CI [P]** (no implementada; tocar `.github/` requiere autorización y `workflow-separation.test.mjs`): un job `build` sin `environment` ni secretos con `env: NEXT_PUBLIC_SUPABASE_URL: http://127.0.0.1:9` y una clave ficticia, tras `npm ci`, `npm test`, `npm run lint`, `npx tsc --noEmit` y `npm run build`; permisos `contents: read`; sin disparador `schedule`. Alternativa sin tocar workflows: ese mismo comando como script local documentado (`scripts/…`) que el propietario ejecuta antes de cada PR. Vercel ya compila cada PR con sus propias variables.

## 5. Roadmap [C]
Creado `docs/ROADMAP-LANZAMIENTO-V1.md` (objetivo 28-12): estado por componente, tareas y criterios, dependencias, impedimentos, calendario, alternativa semiautomática, v1.1 y USD 0. **Conclusión principal [P]:** la publicación automática no es realista para el 28-12 sin recortar controles; recomiendo lanzar la alternativa semiautomática (descubrimiento y verificación automáticos, aprobación manual) y dejar la publicación automática para v1.1. Es una decisión del propietario. No se añadieron etapas nuevas.

## 6. Pendientes
- **Production Commercial** (revisión de las 16:05): a las 15:50 Santiago (18:50Z) **aún no hay ciclo programado posterior a la rotación** (último `success` 17:36Z; el siguiente era esperable a las ~18:41–19:15Z con la demora habitual de GitHub). Solo informo; no se despacha nada. Se vuelve a mirar a las 16:05.
- Decisiones del propietario: revisión editorial (30 fichas), rama destino de la PR, uso de la alternativa semiautomática, elegibilidad de Vercel Hobby.
