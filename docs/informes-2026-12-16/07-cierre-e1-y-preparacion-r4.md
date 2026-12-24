# Informe 07 (16-12-2026) — Cierre documental de E1 y preparación de R4 (sin despachar)

## 1. E1 aplicada y verificada en staging [C]
- **Commit**: `b9c31ed00fc8bb959cf92bc97d064096eeb5528f` (rama local `local/d5-identity-sync`, sin push).
- **Respaldo utilizado**: `~/RadarRisas-backups/staging/d5-activation-before-20261216-122523` (SHA-256 `OK`, 828 619 bytes, 48 tablas de datos, restauración idéntica; alcance: esquemas `public/private/auth/supabase_migrations`, sin roles globales ni servicios gestionados).
- **Evidencia de aplicación**: `~/RadarRisas-backups/staging/e1-apply-20261216-123540` (0700): `preflight-before/after`, `postcheck`, `apply.txt` (NOTICE `D5-sync backfill: {"synced": 90, "applied": true, "eligible": 90, "anomalies": 0, "active_links": 90, …}`), SQL aplicados y `sha256-sql.txt`. SHA-256 de los SQL aplicados:
  - `migration.sql`: `b27b635bfcc22e4d65cc1ad85972c4eb59b5d8d21e76e64b32e4f86550bc6e24`
  - `postcheck.sql`: `c1a2958e528a604b3c18b0d20353e8548f5f4db5bb26f037f48b85c013aaada0`
  - `preflight.sql`: `d07f88330f34c03163b4fe6a06560135feb521f52187f30e6eadb9c4364f94da`
  - `rollback.sql`: `d66e134f0a84f3ce0529ae99499b4e2463d8004d97f924c1b83208a058ec2a08`
- **Comprobaciones**: 204 aprobadas = 178 (62 E0 + 37 E0.1 + 13 revocación + 46 E0.2 + 20 ensayo sobre exportación) + 26 (ensayo sobre la restauración del respaldo). Además la verificación posterior de Claude en staging (solo lectura).
- **Identidades**: **90 sincronizadas** (`backfill`, 90 activas); candidatas con identidad **177 → 267**.
- **Huellas** (antes → después de E1):
  | Huella | Antes | Después | Interpretación |
  |---|---|---|---|
  | `fp_identity_columns` (identitaria) | `d0a0a7775f3b8fd88d3c55f27342ab51` | `8f303f4e3a05c126c323e13cbf549fbe` | Cambia **solo** como se esperaba (90 candidatas) |
  | `fp_candidates_nonidentity` | `757f34056bcfdf9e9a060aa0590821be` | `757f34056bcfdf9e9a060aa0590821be` | Idéntica: ningún campo no identitario cambió |
  | `fp_links` | `807acb206d9e54f3c4e6c40f38ae3aea` | `807acb206d9e54f3c4e6c40f38ae3aea` | Idéntica |
  | `fp_schema_security` (excluye objetos nuevos) | `56f6f3fced73f985711e1c045f8f726b` | `56f6f3fced73f985711e1c045f8f726b` | Idéntica: permisos/políticas/restricciones previas sin tocar |
  Motor `MANUAL|false|{}`; B.3 md5 `257ed138…`/`7a07c77b…` sin cambio; 29 decisiones, 43 eventos; 316/37/3.
- **Fallo inicial del hash corto**: el primer intento de `e1-apply.sh b9c31ed` se detuvo en su primer control («HEAD … no es el commit esperado») porque comparaba `rev-parse HEAD` (40 caracteres) con el hash corto. Fail-closed: no hubo escrituras. Corrección: resolver con `git rev-parse --verify` y exigir ≥ 7 caracteres. Segundo intento exitoso.
- **SHA-256 actualizado y completo de `e1-apply.sh`**: `3774666b42505ef4a43f79a50d7179544b624d2e9631e2115bcd6100a6188181` (el valor `83c6f394…` del informe 06 queda obsoleto). `e1-rollback.sh`: `6f81f10fa861b6070f66db2163665b64757a43061ec8ce65c45aa02e9b6363e2`.
- **Limitaciones de la reversión**: `rollback.sql` retira la identidad solo en candidatas pendientes, sin evidencias asociadas y con las columnas intactas; las que ya tienen evidencias (`kept_with_evidence`, p. ej. 80 tras asociar en R4), decididas (`kept`) o con conflicto de URL heredada (`kept_legacy_guard`) conservan la identidad; no borra evidencias, verificaciones ni el registro de sincronizaciones; elimina los tres disparadores. Tras R4 la reversión ya no restablecerá la huella `fp_identity_columns` original. Restaurar el respaldo es último recurso y requiere autorización aparte.
- **Condiciones operativas de revocación**: no revocar vínculos D5 sin revisión previa; la revocación con identidad sincronizada y evidencias/verificaciones, o candidata decidida, se bloquea (`REVOCACION_BLOQUEADA`, SQLSTATE 55006; sin auditoría persistente); identidad incorrecta con evidencias → rechazar la candidata; vigilar `revoked_but_identity_kept = 0`. **Requisito obligatorio antes de habilitar el motor**: neutralización definitiva de identidades revocadas.

## 2. E1 y B.3 aplicadas en staging pero NO registradas en `schema_migrations` [C]
`schema_migrations` de staging: 51 versiones, última `20261213013840`. E1 (`supabase/drafts/d5-identity-sync/migration.sql`) y la guardia B.3 (scripts `supabase/staging/c2_synthetic_*`, tabla `radarrisas_b3_synthetic_allowlist`, 2 funciones y 2 disparadores) existen en la base y **no** figuran en el historial. Además `20261213013840` está registrada pero sin archivo en el repositorio, y `202612080101` está registrada con su contenido en `supabase/drafts/`. Consecuencias: el historial no describe el esquema real; un `db push`/`migration up` ingenuo o la recreación de staging desde el historial perdería E1 y B.3; la promoción a producción no debe heredarlas.

### Propuesta de reconciliación (NO implementada, requiere autorización)
Principios: no volver a ejecutar nada ya aplicado; no tocar producción; no `db push`; `--project-ref` explícito; copia previa del historial.
1. **Inventario y decisión de catálogo**: cuatro objetos fuera de historial: `20261213013840` (archivo ausente), `202612080101` (archivo en drafts), guardia B.3 (scripts), E1 (borrador). Decidir su clasificación: «solo staging» (no entra en `production-migrations.json`; B.3 y E1 son exclusivas de staging).
2. **Archivos en el repositorio** (en una rama de trabajo, tras decidir integración): un directorio específico `supabase/staging-only-migrations/` (fuera de `supabase/migrations` para que ninguna promoción o `db push` los recoja) con archivos nombrados por versión: `20261213013840_revoke_direct_config_setter.sql` (contenido original confirmado, copia ya guardada en el respaldo 0700), `202612080101_…` (idéntico al borrador), B.3 y E1 con el contenido **exacto** aplicado (verificable con los sha256 de la evidencia `sha256-sql.txt`).
3. **Registro sin ejecutar**: insertar en `supabase_migrations.schema_migrations` una fila por cada objeto faltante (E1 y B.3) con `version` (> `20261213013840`, p. ej. `20261216123540` = instante real de E1, y la de B.3 con su fecha real si consta en la evidencia), `name` y `statements` = contenido exacto aplicado. Vía: `supabase migration repair --status applied <versión>` (solo escribe el historial; requiere archivo local con ese nombre y `--db-url`/enlace a STAGING, nunca el enlace local que apunta a producción) o un `INSERT` transaccional equivalente ejecutado por el propietario con un script fail-closed. Antes: respaldo del historial (`pg_dump -t supabase_migrations.schema_migrations`); después: comparar que solo cambian esas filas y que las huellas de esquema no varían.
4. **Comprobación de no regresión**: `supabase migration list` contra staging coherente con los archivos; huella `fp_schema_security` y `fp_*` idénticas antes/después; `workflow-separation.test.mjs`, `check-production-promotion.mjs` verdes; confirmar que `production-migrations.json` no cambia.
5. **Riesgos**: versión mal ordenada (si `db push` futuro creyera pendiente algo anterior); `migration repair` actuando sobre el proyecto equivocado (producción enlazada por defecto); registrar contenido distinto del aplicado (mitigación: sha256 de la evidencia); alcance de la guardia B.3 con datos sintéticos que nunca deben migrar.
6. **No hacer**: no reaplicar E1/B.3; no regenerar migraciones «equivalentes»; no promocionar ninguna de ellas.

## 3. Preparación de R4 (sin despacho)
Detalle y comandos exactos en `r4/PLAN-R4.md`; controles `r4/r4-controls.sql` (solo lectura), línea base `r4/baseline-pre-r4.txt` (tomada tras E1) y comparador `r4/r4-compare.mjs`.
- **Commit remoto a usar**: `codex/fase2-p0` = **542e148** (R3b); `git ls-remote origin` lo confirma. Mismas condiciones que R3b. **Compatible con E1** [C]: ejecución local del código exacto 542e148 contra la base con sincronización (37/37 y 204/204), solo usa RPC existentes, sin dependencia de `schema_migrations` ni de las columnas nuevas. No se integra `b9c31ed` ni otras ramas.
- **Controles no rechazan los cambios legítimos de E1**: `d5-activation-check.sh after` y `shadow-day.sh` no comparan columnas de identidad (solo decisiones, eventos, estados, editorial, motor); `r4-compare.mjs` se probó sobre una restauración del respaldo con E1, 80 asociaciones reales y un vínculo nuevo sincronizado por disparador: sin detenciones; y detiene ante eventos nuevos o asociaciones cruzadas (prueba negativa). Se mantienen las protecciones sobre editorial, decididas, eventos y motor mediante huellas con y sin identidad.
- **Línea base [C] (16-12, tras E1)**: motor `MANUAL|false|{}` rev 54; 29 decisiones (12 publicadas), 43 eventos; 316 pendientes, 37 aprobadas, 3 rechazadas; 267 con identidad; 90 vínculos activos (0 revocados), 90 sincronizaciones `backfill`; 1096 observaciones, 377 enlaces `same_source_record` (0 cruzados, 0 huérfanos); última ejecución 237 observaciones (83 asociadas / 154 sin asociar); clasificación de identidad pendientes: `ambiguous` 213, `source_record` 12, `unknown` 91 (futuras: 133/7/58); verificaciones 130 (124 verificadas, 24 vigentes); elegibilidad proxy 5 / 184 revisión / 127 bloqueadas (futuras 5/182/11); duplicados 15 grupos, 0 identidades duplicadas; fechas de la última ejecución confirmadas 101 / inferidas 136.
- **Criterios de aceptación y de detención**: en `r4/PLAN-R4.md`. Comparación con R1–R3b según el informe 21; las 80 observaciones y las 31 mejoras son estimaciones, no objetivos.

## 4. Riesgos residuales
1. Solución definitiva de revocación pendiente (obligatoria antes del motor); bloqueos sin auditoría persistente.
2. Historial de migraciones de staging incompleto (§2).
3. La mejora de R4 es incierta: la sincronización permite asociar 80 observaciones, pero la identidad `source_record` exige verificación independiente (cobertura ~30 % por lote) y la elegibilidad podría no cambiar.
4. El proxy SQL de elegibilidad no coincide con el diario oficial; usar `shadow-day.sh` para comparar con R1–R3b.
5. `e1-apply.sh`/`e1-rollback.sh` quedan fuera de Git (sha256 registrado).
6. Divergencia de ramas, F1/recentRun/R3b sin integrar a `main`; sin promoción a producción.

## 5. Estado
No se despachó R4; sin push, deploy ni migraciones; sin escrituras en staging o producción (solo lecturas); Cloudflare desactivado; extractores sin cambios. Espero su autorización expresa para despachar R4 a las 21:20.
