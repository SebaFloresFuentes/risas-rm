# Informe 19 — CATEG-01: ajuste editorial «show de humor» (cierre de la implementación local para v1.0)

Fecha: 16-12-2026. **[C]** comprobado. Solo local: sin push, deploy, migraciones, workflows, staging/producción; R4, F1, E1, recentRun y Healthchecks intactos.

## Cambio (2 archivos, commit `ca15b7afbd0dce34c7f2f9633152fc0d2dfe61f1`, sobre `94c3101`, en `local/categ01-category-evidence`)
- `scripts/lib/comedy-category.mjs`: una regla explícita nueva (E1): `show|espectáculo|noche|jornada de humor` (singular/plural, sin tildes tras normalizar). Todo lo demás de «humor» sigue débil (E3): «noche llena/cargada de humor y risas», «humor sin censura», «experiencia de humor», «risas», «chistes», «el comedy».
- Sin cambios en: exclusiones de marca/recinto/URL/texto comercial, conflicto por señales de otro género (sigue exigiendo revisión), catálogos de intérpretes (el nombre del artista no eleva nada), otras fuentes, supabase, workflows.
- Un test existente cambió de expectativa a propósito: «Show de humor» en el verificador de Comedy Pass pasa de `category_unconfirmed` a `verified`; se añadieron los casos «noche llena de humor y risas» y «humor sin censura», que siguen sin confirmar.

## Pruebas [C]
`npm test`: **426/426** (422 previas + 4 nuevas de CATEG-01; salida en `evidencia-categ01/npm-test-426.txt`), ESLint 0, `tsc` correcto. Nuevas: expresiones explícitas (5 variantes), promocionales/ambiguas que no se elevan (6), contextos no cómicos o contradictorios que exigen revisión (concierto tributo, teatro infantil, comedia musical, taller), y marca/recinto/comercial/nombre de artista que no elevan.

## Comparación (script `compare-ajuste-humor.mjs`)
- **119 fichas de Comedy Pass** (datos del 30-11): antes E1 53 / E3 64 / E4 2; después **E1 54 / E3 63 / E4 2**. **Cambia 1 ficha**: «Goth Íntimo 15 años» (E3→E1), por «un show de humor donde…» en la descripción. 0 E1 que dejan de serlo; 0 conflictos nuevos.
- **30 fichas revisadas:** cambia la misma 1 ficha, que el propietario había juzgado «comedia explícita»: ahora coincide. Motor vs. propietario: E1 explícita 15 (antes 14), E1 probable 1, E3 explícita **9** (antes 10), E3 probable 3, E4 explícita 2.
- **No se recuperaron las cuatro fichas mencionadas:** solo 1 de las 4 («Goth Íntimo») contiene una expresión de las autorizadas. Alex Ortiz («noche llena de humor y risas»), Altoyoyo («noche cargada de humor y muchas risas») e Iván Arenas («humor sin censura») siguen en E3 **por diseño** (promocionales/ambiguas, según su criterio). Las fichas restantes en E3/E4 dependen de «risas», «chistes», «el comedy» o del conocimiento del artista (fuera de alcance).
- **Limitación [NV]:** la muestra editorial de 30 no contiene negativos reales (todas son comedia) y por lo tanto **no permite validar el criterio del 95 % de v1.1**; los casos negativos solo están cubiertos por pruebas sintéticas. El efecto real del ajuste sobre fichas no cómicas debe medirse en el ciclo sombra (autorización posterior).

## Estado
Implementación local de CATEG-01 **cerrada para v1.0**, salvo defecto crítico en la integración/validación posterior. No integrado en staging ni producción; la integración sigue condicionada a R4 y a una PR independiente. Parche actualizado: `evidencia-categ01/categ01.patch` (6 archivos, +354/−6 respecto de `542e148`; sin conflicto en `542e148`/`929c61f` para los archivos tocados).
