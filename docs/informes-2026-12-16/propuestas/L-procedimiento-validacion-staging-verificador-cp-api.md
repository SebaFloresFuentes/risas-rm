# L — Procedimiento de integración, push y validación en staging del verificador Comedy Pass/API (NO ejecutado)

Commit local: `5fdd380410a73f4aed816eb86967026bc26602a3` (`local/cp-api-verifier`, sobre `c30bfe4`). Sin mecanismo B. Motor `MANUAL|false|{}`. No se modifica `active_upcoming_listing`, extractor ni evaluador. Cada paso marcado **[AUT]** exige su autorización expresa.

## Fase 0 — previa, local, sin credenciales ni escrituras (verifica HTML real) [AUT: ≤ 90 GET públicos]
Objetivo: guardia histórica y `canonical` con HTML real, y comparación con el verificador anterior, sin tocar staging.
1. Entradas: observaciones reales del artefacto R4 (`~/RadarRisas-backups/staging/shadow/2026-12-17-r4/…/event-evidence-observations.json`), solo Comedy Pass con `source_record_id`.
2. Muestra (≤ 30 pares, 3 s entre GET; ≤ 3 GET por par: ficha + hasta 2 de API): 10 del lote B + 8 positivas (en cartelera y fuera) + 4 agrupadas + 4 negativas (agotada, título sin «HRS», fuera de la RM, sin ID) + 4 ambiguas (varias funciones/opciones).
3. Un arnés local (a escribir con su autorización; no forma parte del commit) importa `verifySourceObservation` de **ambas** versiones (`c30bfe4` en `~/Desktop/risas-rm-verif-c30` y `5fdd380`) y la ejecuta sobre las mismas observaciones con un `fetchOfficial` que cuenta peticiones, bytes y milisegundos y guarda el HTML/JSON en un directorio 0700 fuera del repo.
4. Criterios de paso: 0 resultados `verified` nuevos con contradicción explícita; todo `verified` del anterior sigue `verified`; guardia histórica y `canonical` operan con HTML real (≥ 1 caso de cada uno forzado con una observación alterada); ≤ 2 GET de API por par; ≤ 512 KB; ningún destino fuera de lista; 0 escrituras.
Parada: cualquier `verified` que contradiga la ficha, cualquier destino fuera de lista o > 3 GET por par.

## Fase 1 — integración local y push [AUT, por separado]
1. Antes: `node scripts/check-production-promotion.mjs` (solo lectura; se espera BLOQUEADA, sin cambios), `npm test` (451), `npm run lint`, `npx tsc --noEmit`, `npm run build` (env ficticia), `workflow-separation.test.mjs`; sin cambios en workflows ⇒ sin `actionlint`.
2. Integración sin tocar el checkout principal (sus archivos sin confirmar quedan): `git -C ~/Desktop/risas-rm-cpapi fetch origin` y comprobar que `origin/codex/fase2-p0` sigue en `c30bfe4`; `git push origin local/cp-api-verifier:codex/fase2-p0` (avance rápido; sin `--force`).
3. Efecto esperado del push: solo la ejecución de registro del workflow (todos sus jobs se omiten; sin secretos); Vercel desactivado para la rama; `main` intacto. Después, en el checkout principal: `git merge --ff-only origin/codex/fase2-p0` solo cuando usted lo autorice (hay 11 archivos modificados sin confirmar que este avance no toca).

## Fase 2 — validación real en staging [AUT: despacho + aprobación de `staging-verifier` por usted]
No hay vía «solo verificación» (B está retirado de este plan). La única ruta es una corrida de modo sombra estándar (`write_enabled=true`, `shadow_mode=true`), como R1–R4, que ingiere en staging y verifica por lotes con el verificador nuevo. Por eso es la fase de mayor alcance: **sus escrituras son las habituales del modo sombra en staging (candidatas pendientes y observaciones), nada más**.
1. Pre-controles (solo lectura, MCP o `r4-controls.sql`): motor `MANUAL|false|{}`, conteos, huella de campos editoriales, 43 eventos, 0 publicaciones, verificaciones vigentes y duplicados; copia de seguridad 0700 y huellas.
2. Despacho: `gh workflow run staging-discover-events.yml --ref codex/fase2-p0 -f write_enabled=true -f shadow_mode=true` (sin `verify_only_*`); usted aprueba `staging-verifier`. Franja y coordinación como en R4.
3. Mientras corre: solo lectura de logs; abortar si el resumen del lote muestra > 10 pares de Comedy Pass, > 25 en total, una petición a un destino fuera de lista, o un resultado `verified` con conflicto.
4. Post-controles: `node docs/informes-2026-12-16/r4/r4-compare.mjs` (con `r4-controls.sql`) (sin criterios de detención) y verificar: 0 publicaciones; eventos 43; decisiones y huella editorial sin cambios; motor igual; solo verificaciones nuevas y observaciones/candidatas del propio modo sombra; `publicationAuthority:false`; Comedy Pass: distribución `verified` vs motivos y método (`store_api`/`city_listing`) en `summary.json`; peticiones, bytes y tiempos por par (del resumen y del artefacto); fallos de API (si hay) = `unavailable`; comparación con el lote B (6 de 10 esperadas por potencial).
5. Criterio de éxito: sin criterios de detención; ningún `verified` que contradiga identidad/contenido; consumo dentro de topes; ninguna escritura fuera de la lista; elegibilidad informativa sin cambios por esta causa (es esperado: depende de `active_upcoming_listing`).
6. Reversión: revertir `5fdd380` (nueva rama, `git revert`, sin reescribir historia) y dejar expirar las verificaciones (24 h); no se borra evidencia.
CATEG-01 4a sigue pendiente hasta cerrar la Fase 2.
