# E1 — procedimiento (PREPARADO, NO EJECUTADO). Staging `stckxqupsgcaifpwpshv` únicamente.
Requiere autorización expresa del propietario; lo ejecuta el propietario (los scripts de BD de staging los corre él). Producción no participa.

## 0. Condiciones previas
- **Protección temporal de revocación (E0.2) incluida en `migration.sql`**: la revocación de un vínculo con identidad sincronizada se BLOQUEA (SQLSTATE `55006`, `REVOCACION_BLOQUEADA: <motivo>`: `evidence_dependent`, `candidate_decided`, `identity_changed_after_sync`, `legacy_url_guard`) y un guardián impide asociar evidencias `same_source_record` a una candidata sin identidad. **No es la solución definitiva.** Para una identidad confirmada incorrecta con evidencias la vía vigente es rechazar la candidata (decisión editorial); la neutralización de identidades revocadas es **requisito previo a habilitar el motor** (ver informe 05).
- Regla operativa durante E1/R4: no revocar vínculos D5 sin revisión previa; todo bloqueo se reporta al propietario.
- R4 aún no ha corrido con la sincronización; la rama `local/d5-identity-sync` sin commit/push: el borrador se copia tal cual a un archivo temporal 0700 fuera del repositorio para aplicarlo (no se versiona como migración activa hasta decidirlo).
- `STATUS.md` sin bloqueos nuevos; ningún despacho ni ciclo programado de staging en curso; Cloudflare desactivado.

## 1. Respaldo actualizado y restauración aislada (existente)
Instrucciones exactas en `e1/RESPALDO.md` (las ejecuta el propietario; Claude no lee el Llavero). `bash ~/RadarRisas-backups/staging/d5-scripts/d5-activation-check.sh before` → volcado `-Fc` de `public, private, auth, supabase_migrations` (0700, sha256), restauración sin red y comparación de huella. Conservar el directorio `d5-activation-before-*`. Un volcado parcial no es respaldo completo (roles globales y servicios gestionados no incluidos): se declara como tal.

## 2. Preflight de solo lectura (apply=false)
Ejecutar `e1/preflight.sql` con el mismo mecanismo `remote -f` (transacción `read only`, termina en `rollback`). Debe dar exactamente:
`scan|eligible|90` (sin ninguna línea `scan|anomaly_*`), `links_total|90|revoked:0`, `links_with_evidence|0`, `sync_absent|true`, `engine|MANUAL|false|{}`, B.3 con ambos disparadores `:O` y huellas de definición iguales a las registradas el 16-12 (`257ed138…` aprobación, `7a07c77b…` inserción de eventos), `decisions|29`, `events|<n actual>`. Guardar la salida y las huellas `fp_*`. Cualquier desviación detiene E1 (no se corrige improvisando). Línea base real leída el 16-12 (solo lectura): `fp_candidates_nonidentity|757f34056bcfdf9e9a060aa0590821be`, `fp_links|807acb206d9e54f3c4e6c40f38ae3aea`, `fp_identity_columns|d0a0a7775f3b8fd88d3c55f27342ab51`, `fp_schema_security|56f6f3fced73f985711e1c045f8f726b` (contra staging; el valor de la copia local difiere por el fixture y no es comparable). Se exige igualdad con una lectura tomada JUSTO antes de aplicar, no con la de este documento.
Revisar `legacy_twins`: si es >0 la reversión podría conservar esas candidatas (informado, no bloqueante).

## 3. Ensayo sobre la copia restaurada (sin tocar staging)
En el contenedor aislado del paso 1 aplicar `migration.sql`; ejecutar `postcheck.sql` y el bloque `fp_schema_security` de `preflight.sql`; comparar huellas con el preflight (idénticas salvo columnas de identidad); ejecutar `rollback.sql` y confirmar vuelta a la huella `fp_identity_columns` previa. Solo si todo coincide se continúa.

## 4. Aplicación transaccional en staging
`psql -v ON_ERROR_STOP=1 -f migration.sql` (el archivo ya es una única transacción `begin…commit` con `lock_timeout 5s` y `statement_timeout 120s`; aborta sin cambios ante cualquier anomalía, incluida la ya existente de la tabla de sincronización). Una sola ejecución; nunca repetir si falla sin diagnosticar.

## 5. Comprobaciones posteriores (solo lectura)
`postcheck.sql`: `syncs|backfill|active:true|90`, `synced_equal_link|90`, `decided_with_new_identity|0`, `duplicate_identities|0`, `new_functions_exec_grants|0`, `new_functions_secdef_searchpath|6`, `revoked_but_identity_kept|0`, `revoked_links_with_active_sync|0`, `revocation_guard|1|1` (disparadores BEFORE de revocación y de asociación presentes), motor y B.3 sin cambios, `decisions` y `events` iguales al preflight, `fp_candidates_nonidentity` y `fp_links` idénticos al preflight, `fp_schema_security` (preflight.sql) idéntico. Más: `d5-activation-check.sh after <DIR_BEFORE>` sin desviaciones de seguridad y consultas anónimas a RPC administrativas rechazadas.

## 6. Reversión
`rollback.sql` elimina los tres disparadores (inserción, revocación y guardián de asociación) y no borra evidencias; vigilar `revoked_but_identity_kept` tras revertir.
Antes de que se asocien evidencias: `rollback.sql` (retira solo identidad intacta de candidatas pendientes sin evidencias; conserva el registro). Con evidencias asociadas, esas candidatas se conservan e informan (`kept_with_evidence`); no se borra nada. Si hubiera daño inesperado: restaurar desde el respaldo del paso 1 requiere autorización aparte (no es la vía normal).

## 7. Criterios de aceptación para R4 (ciclo en modo sombra tras E1; despacho y aprobaciones del propietario)
- Ingesta `ok_with_warnings` o `ok`, exit 0, retenciones solo `ambiguous_legacy_candidates` (las 2 de Comedy Pass 1198088/1202948), 0 errores, 0 violaciones de seguridad.
- Candidatas pendientes sin cambios salvo nuevas; 0 duplicados de identidad de función; vínculos 90 (+ los nuevos legítimos), 0 revocados no previstos (todo intento bloqueado de revocación debe estar justificado y notificado).
- Observaciones: ~80 más asociadas (Comedy Pass ≈ +75, Ticketplus ≈ +5); `unmatched` ≈ 47 (45 sin candidata + 2 retenidas); sin asociación cruzada entre funciones.
- `shadow-verify` ≥ 24/25 verificadas; elegibles informativos sin aumento por la sincronización (esperado 0 por categoría); 49 ambiguas siguen ambiguas.
- Motor MANUAL/off/sin fuentes; `d5-activation-check.sh after` sin desviaciones; 0 decisiones/publicaciones automáticas nuevas; `RADARRISAS_EXTERNAL_WRITE_ENABLED` ausente.

## 8. Aplicación EXACTA de E1 (solo con autorización expresa del propietario; la ejecuta el propietario)
Scripts fuera de Git, en `~/RadarRisas-backups/staging/d5-scripts/` (0700; usan `common.sh`: CA fijada, Llavero para la contraseña, `psql` con `ON_ERROR_STOP`): `e1-apply.sh` y `e1-rollback.sh`. Revisarlos antes (`bash -n`, lectura); Claude no los ejecuta.
1. Respaldo vigente: `d5-activation-before-20261216-122523` (sha256 verificado). Si hubo escrituras legítimas en staging después de las 12:26 del 16-12 (p. ej. un ciclo), repetir `d5-activation-check.sh before` y pedir a Claude un nuevo preflight antes de continuar.
2. `git -C ~/Desktop/risas-rm-d5sync log -1 --format=%H` debe ser el hash entregado en el informe 06; `git status` limpio.
3. Aplicar:
```bash
E1_AUTORIZADO=si-autorizado-por-el-propietario bash ~/RadarRisas-backups/staging/d5-scripts/e1-apply.sh <HASH_DEL_COMMIT>
```
El script: verifica commit/rama/árbol limpio; exige que no haya flujos `[staging]` en curso o en cola; ejecuta el preflight de solo lectura y exige exactamente `scan|eligible|90` (sin `anomaly`), `links_total|90|revoked:0`, `links_with_evidence|0`, `sync_absent|true`, motor `MANUAL|false|{}`, B.3 con md5 `257ed138…`/`7a07c77b…`, 316/37/3 pendientes/aprobadas/rechazadas, 29 decisiones, 43 eventos y las tres huellas (`fp_candidates_nonidentity 757f3405…`, `fp_links 807acb20…`, `fp_identity_columns d0a0a777…`; sobrescribibles con `FP_*` solo tras un nuevo preflight revisado); aplica `migration.sql` (una transacción) **sin reintentos**; ejecuta `postcheck.sql` y un segundo preflight y exige los valores de la sección 5 más huellas iguales; guarda toda la evidencia en `~/RadarRisas-backups/staging/e1-apply-<fecha>` (0700).
4. Si el script se detiene ANTES de aplicar: no ocurrió ninguna escritura; informar la línea que falló. Si falla la migración: la transacción se aborta (sin cambios esperados); no reintentar. Si falla el postcheck: no continuar con R4; informar.
5. Reversión (decisión del propietario): `E1_REVERTIR=si-autorizado-por-el-propietario bash ~/RadarRisas-backups/staging/d5-scripts/e1-rollback.sh`. Restaurar el respaldo completo es el último recurso y requiere autorización aparte.
6. Después: no revocar vínculos D5 sin revisión; vigilancia `revoked_but_identity_kept|0` en cada ciclo; R4 con los criterios de la sección 7 y despacho/aprobaciones del propietario. Habilitar el motor sigue prohibido hasta implementar y probar la neutralización definitiva de identidades revocadas (requisito obligatorio del propietario).
