# Ciclo de evidencias (P4, P5, Q1, Q2) y congelación del código

Comprobado localmente el 20-12 en un clon desechable (sin evidencias falsas; el escenario de prueba usaba un `index.json` vacío). [C]

## Qué vincula cada evidencia
La evidencia **no** se vincula al hash del commit sino a hashes de **contenido**: `migrationSetSha256` (conjunto de migraciones) y `procedureManifestSha256` (manifiesto `prod-sha256.txt` de 23 archivos). El commit registrado en la evidencia solo debe ser **antecesor o igual** a HEAD.

## Resultados de la prueba (clon desechable; base = HEAD congelado)
| Escenario | Hash del conjunto | Manifiesto | P1–P3, P6 | Código distinto de la base |
|---|---|---|---|---|
| Base | 7f07c47c… | 7f150a3a… | 4/4 OK | 0 |
| + commit vacío y uno solo de `docs/` | igual | igual | 4/4 OK | 0 |
| + `supabase/production-evidence/index.json` | igual | igual | 4/4 OK | 0 |
| + cambio en `app/layout.tsx` | igual | igual | 4/4 OK | **>0 (detectado por `git diff`)** |
| + un byte en una migración | **cambia** | igual | **3/4 (P3 falla)** | >0 |

Conclusión: un commit solo documental o de evidencias **no** cambia los hashes de contenido ni invalida los controles. Pero el control **no** vigila el código de aplicación (`app/`, `lib/`…): un cambio ahí no invalida P4/P5. Por eso, para poder demostrar «el código certificado es el que llega a producción», la comprobación debe hacerse **fuera del checker**, sin debilitarlo:

```bash
# CERT = commit congelado del ensayo (HASH). HEAD = el que se despliega.
git diff --stat $CERT HEAD -- . ':(exclude)supabase/production-evidence' ':(exclude)docs'   # debe estar vacío
git merge-base --is-ancestor $CERT HEAD && echo antecesor-ok
```
Regla: tras el ensayo solo se admiten commits que añadan `supabase/production-evidence/**` o `docs/**`; la salida anterior vacía es la prueba de que el código es idéntico.
Límites: el HASH del commit congelado aparece en la autorización de cada fase (7 primeros caracteres) y `prod-phase.sh` exige HEAD igual a él; por eso **no se commitea nada** entre el ensayo y la ventana, y la evidencia se confirma después.

## Ciclo completo
| Evidencia | Genera | Cuándo | Dónde se guarda | Vigencia | Se incorpora |
|---|---|---|---|---|---|
| P4 `rehearsal` | `EVIDENCE_OUT=… node scripts/test-prod-apply-local.mjs $BK` (solo con 0 fallos) | 21-12 | fuera del repo (0700) | 168 h | tras la ventana, con `index.json` |
| P5 `backup` | `prod-phase.sh backup` (`backup-evidence.json`) | 21-12 (y uno nuevo por fase el 22-12) | ídem | 72 h (operativo ≤ 1 h) | ídem |
| **Q1 `postcheck`** | `prod-phase.sh postcheck` | **22-12, DESPUÉS de las cinco fases** (≈16:35) | ídem | 72 h | ídem |
| Q2 `archive` | `prod-phase.sh archive-evidence` | 22-12 ≈23:10, tras el archivado natural | ídem | 168 h | ídem |

**Q1 es una evidencia posterior a las migraciones.** Pertenece a las condiciones POSTERIORES (lanzamiento), no a las previas: la **promoción** exige P1–P6; el **lanzamiento** exige además Q1 y Q2. Nunca es requisito para aplicar las migraciones (el control lo clasifica en `post`, ver `check-production-promotion.mjs`).
Un escáner rechaza evidencia con secretos, PII o marcas de volcado. Cualquier byte cambiado en migraciones/procedimiento invalida P4, Q1 y Q2; por eso el código se congela antes del ensayo.
