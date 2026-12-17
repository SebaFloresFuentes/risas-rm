# Integración local `local/integracion-c` — resultados (17-12-2026)

Solo local: sin push, merge a `main`, despliegues, escrituras en staging/producción, renovaciones ni Fases 1 y 2. Motor MANUAL|false|{}.

## 1. Estado de origin y ascendencia [C]
- `git ls-remote` (solo lectura): `origin/codex/fase2-p0` = `c30bfe4` (igual al local); `origin/main` = `1cff3d3`.
- `local/catalogo-comediantes` (`0d973c4`) es **ancestro** de `local/comp-comedian-show-staging` (`c787b78`): se integra una sola vez, sin duplicar commits.
- `local/cp-api-verifier` (2 commits) y `local/comp-comedian-show-staging` (3 commits, el primero es el catálogo) parten de `c30bfe4`; archivos disjuntos.
- Ramas fuera de esta integración (base anterior, 4 atrás de `c30bfe4`): `local/categ01-category-evidence`, `local/f1-batch-prioritization`, `local/d5-identity-sync`. No se tocaron.

## 2. Integración [C]
| Paso | Resultado |
|---|---|
| Rama `local/integracion-c` en worktree `~/Desktop/risas-rm-integracion-c`, desde `c30bfe4` | creada |
| merge --no-ff `local/comp-comedian-show-staging` (catálogo + compensatorio) | `79b3922`, sin conflictos, 8 archivos |
| merge --no-ff `local/cp-api-verifier` | `7f59ca9`, sin conflictos, 6 archivos |
Totales vs `c30bfe4`: 14 archivos, +1607/−20; 5 commits propios (sin merges) y 7 con los 2 merges, ninguno duplicado. Ningún STATUS.md, AGENTS.md, package.json, workflow ni `.env` modificado. Contenido de cada archivo **idéntico** al de su rama de origen (comprobado con `git diff`).

## 3. Validación sobre la rama integrada [C]
`npm test` **475/475** (436 base + 17 Comedy Pass/API + 22 compensatorio), lint sin advertencias, `tsc` 0, `build` (variables ficticias) OK, `workflow-separation` 28/28, base desechable del compensatorio 24/24 (Docker sin red, contenedor destruido), sin secretos en el diff. `check-production-promotion.mjs`: BLOQUEADA (esperado: no es una promoción).
Diferencia de conteo: el 458 de la prueba en seco incluía 5 pruebas de los pendientes del checkout principal (no integrados aquí) y aún no tenía las 22 del compensatorio.

## 4. Conflictos
- Entre ramas: ninguno.
- Con los 23 pendientes: **solo `data/comedians.json`**: el cambio pendiente es idéntico al commit `0d973c4` ya integrado; al incorporar los pendientes hay que **omitirlo** (`git apply --exclude=data/comedians.json` aplica el resto limpio). Con el resto no hay solapes.

## 5. Respaldo de los 23 pendientes [C]
`/Users/sebastianfloresfuentes/RadarRisas-backups/local/pre-integracion-c-20261217-1257` (0700): `tracked-diff.patch`, `untracked.tar` (97 archivos), listas, `SHA256SUMS.txt` verificado, huella del diff igual a la del checkout. El checkout principal no se modificó ni descartó.

## 6. Propuesta de commits temáticos para los pendientes (NO incorporados)
Prueba aparte en worktree temporal (ya eliminado): integración + pendientes (sin `comedians.json`) → **480/480** pruebas, lint 0 errores (3 advertencias en `docs/informes-2026-12-16/r4/r4-compare.mjs`, script auxiliar), `tsc` solo con el aviso conocido `LayoutProps` (requiere `build` previo).
1. **test: guarda de red en las pruebas** — `package.json` (`--import ./scripts/tests/no-network.mjs`), `scripts/tests/no-network.mjs`, `no-network.test.mjs`.
2. **feat(analytics): ID de prueba sin red** — `components/analytics/Analytics.tsx`, `lib/analytics.mjs`, `scripts/tests/analytics.test.mjs`.
3. **feat(shadow): decisiones editoriales exportadas por el revisor** — `scripts/shadow-mode-report.mjs`, su prueba, `docs/modo-sombra-7-dias.md`.
4. **chore: .gitignore de respaldos y material de recuperación** — `.gitignore`.
5. **docs: excepciones editoriales y AGENTS.md** — `docs/excepciones-editoriales.md`, `AGENTS.md`.
6. **docs: operación, respaldo y roadmap** — `ROADMAP-LANZAMIENTO-V1.md`, `respaldo-mvp.md`, `respaldo-puntual-etapa-e.md`, `diagnostico-priorizacion-lote.md`, `incidente-2026-12-16-urls-ping-healthchecks.md`, `d5-activacion-staging.md`.
7. **docs: informes 2026-12-15 y 2026-12-16** (22 + 66 archivos, con parches y scripts auxiliares). Requieren revisión previa de contenido (evidencias `evidencia-categ01`, `evidencia-e02`, `r4`) antes de versionar; conviene separar los `.patch` y `.mjs` y corregir las 3 advertencias o excluirlos del lint.
8. **docs(status): STATUS.md** (+443 líneas) en commit final, junto con el registro de esta integración.
**Excluir:** `.claude/` (`launch.json`, `scheduled_tasks.lock`; configuración local) — proponer ignorarlo.

## 7. Diferencias respecto a las ramas originales
La rama integrada contiene exactamente la unión de `c30bfe4` + `local/comp-comedian-show-staging` + `local/cp-api-verifier`. Las ramas originales y `codex/fase2-p0` (`c30bfe4`) quedan sin cambios. Reversión: eliminar `local/integracion-c` y su worktree.
