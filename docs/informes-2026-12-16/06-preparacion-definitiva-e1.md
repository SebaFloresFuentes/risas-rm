# Informe 06 (16-12-2026) — Preparación definitiva de E1 (sin aplicar)

Autorizado: preparación definitiva de E1, **no** su aplicación. Sin escrituras en staging/producción, sin push/deploy/despachos, sin integrar ramas, Cloudflare desactivado. Commit exclusivamente local en `local/d5-identity-sync` (hash en el cierre de la jornada y en `git log`).

## 1. Respaldo `d5-activation-before-20261216-122523` [C]
- Directorio 0700, archivos 0600: dump, `.sha256`, `fingerprint-before/restored`, `restore-diff` (0 bytes), `restore.log`, `state.txt`, `d5-activation.sql`, `fingerprint.sql`, CA.
- **SHA-256 verificado: `OK`** (`shasum -c`). Dump `-Fc` de 828 619 bytes con **48 tablas de datos** (auth 27 + public 16 + private 4 + supabase_migrations 1); 21 tablas en la huella de public/private/supabase_migrations, idénticas antes y tras restaurar (`restore-diff.txt` vacío).
- Línea base del respaldo (`state.txt`): motor `MANUAL|false|{}`, allowlist 0, `hold013|false`, B.3 `O,O`, decisiones `29|12`, 37 aprobadas, 316 pendientes, 3 rechazadas, vínculos `90|90` (Comedy Pass 83, Ticketplus 7), `dup_pending_performance 15`.
- **Alcance**: lógico, completo para los esquemas `public, private, auth, supabase_migrations`. **No** incluye roles globales, extensiones del sistema, Storage ni otros servicios gestionados, ni ajustes de plataforma. Restauración: un único error benigno (`schema "public" already exists`, el esquema ya viene en la plantilla); `--no-owner` omite propietarios, por lo que las ACL de propietario y la huella `fp_schema_security` de la copia **difieren de staging** (esperado; esa huella solo se compara antes/después sobre la misma base). Las huellas de datos (`fp_candidates_nonidentity 757f3405…`, `fp_links 807acb20…`, `fp_identity_columns d0a0a777…`) de la restauración coinciden **exactamente** con staging.
- Los conteos restaurados coinciden con staging: 356 candidatas, 1096 observaciones, 90 vínculos, 377 enlaces, 43 eventos, 29 decisiones.

## 2. Ensayo de la migración D + E0.2 sobre una copia restaurada desde ese respaldo [C]
`scripts/dev/test-d5-identity-sync-e1-backup-rehearsal-local.mjs` (26/26; contenedor sin red; dos copias plantilla de la restauración):
- Preflight sobre la restauración: 90 elegibles, 0 anomalías, 0 revocados, 0 con evidencias, sin sincronización, motor `MANUAL|false|{}`, B.3 con md5 `257ed138…`/`7a07c77b…`.
- Migración: 90 sincronizadas, 0 anomalías; postcheck (90 = vínculo, 0 decididas con identidad nueva, 0 duplicadas, 0 EXECUTE, 6 funciones SECURITY DEFINER/`search_path` vacío, `revoked_but_identity_kept 0`, guardias `1|1`); huellas no identitarias, de vínculos y de esquema idénticas al preflight; 316/37/3 sin cambio; la clasificación de identidad de las 316 pendientes no cambia.
- Con **datos reales**: asociación con el resolutor R3b tras sincronizar (`inserted`); **revocación** sin evidencias permitida; con observación asociada → bloqueada (`evidence_dependent`); con verificación → bloqueada (informa verificaciones ≥ 1); decidida → bloqueada (`candidate_decided`); **concurrencia** (dos sesiones reales) en ambos órdenes sin evidencia huérfana; **caminos alternativos** (UPDATE directo por authenticated/automation, retiro por verifier, RPC anónima, DELETE) rechazados y propietario bloqueado por el disparador; repetición idempotente (`already_revoked`).
- Publicación: con motor MANUAL/off `blocked (disabled)`; 43 eventos, 12 decisiones `published` (sin cambio), 37 aprobadas. Nota: el intento de publicar de la prueba registra una decisión `blocked` en la copia (30 filas totales en la copia); es el comportamiento existente de la función, no una publicación.
- Reversión con evidencias reales: `kept_with_evidence 2`, `kept 1` (decidida), 85 retiradas; sin disparadores nuevos; no se borra ninguna evidencia. Reversión inmediata sin evidencias: 90 retiradas y las huellas de identidad, no identitarias, vínculos y **esquema** vuelven exactamente a las originales.

## 3. Repetición de las comprobaciones locales [C]
62 (E0) + 37 (E0.1) + 13 (revocación, con expectativas E0.2) + 46 (E0.2) + 20 (ensayo sobre exportación) = **178/178**, y 26/26 del ensayo sobre el respaldo = **204/204** pasan. Docker sin contenedores residuales.

## 4. Preflight de solo lectura en staging (16-12, tras el respaldo) [C]
`engine|MANUAL|false|{}`; B.3 `O,O` md5 `257ed138…`/`7a07c77b…`; **`scan|eligible|90` (sin anomalías)**; **90 vínculos, 0 revocados**; 0 con evidencias; 0 gemelas; 316/37/3; identidad en 177 candidatas; 29 decisiones; 43 eventos; sin tabla de sincronización; `fp_candidates_nonidentity 757f3405…`, `fp_links 807acb20…`, `fp_identity_columns d0a0a777…`, `fp_schema_security 56f6f3fc…` — **idénticas** a las lecturas previas (y las de datos, a las del respaldo restaurado).
**Sin ejecuciones concurrentes**: 0 flujos `in_progress` y 0 `queued` en GitHub Actions; 0 sesiones activas de usuario en la BD de staging; última escritura de observaciones/enlaces 2026-12-16 02:08Z (anterior al respaldo, que empezó 12:25). Los flujos programados que aparecen en el historial son de producción (no tocan staging). Esta lectura caducará con cualquier escritura en staging: el script de aplicación repite la comprobación.

## 5. Revisión del diff y de secretos [C]
Se revisó el diff completo de los archivos a confirmar (borrador, pruebas y documentación): sin contraseñas, tokens, JWT, claves, cadenas de conexión, correos ni identificadores de proyecto de producción; rutas locales de respaldo solo por variable de entorno (`E1_DUMP`, `E1_EXPORT`); fuera de Git: dumps, exportaciones, CA, scripts de propietario y evidencias de respaldo. Las pruebas de ensayo usan datos locales y no tienen red.

## 6. Procedimiento exacto de aplicación de E1 (NO ejecutado)
Documentado en `supabase/drafts/d5-identity-sync/e1/PROCEDIMIENTO.md` §8. Resumen:
1. Autorización expresa del propietario.
2. `E1_AUTORIZADO=si-autorizado-por-el-propietario bash ~/RadarRisas-backups/staging/d5-scripts/e1-apply.sh <HASH_DEL_COMMIT>` (script preparado fuera de Git; sha256 `83c6f394…` y `e1-rollback.sh` `6f81f10f…`; solo comprobada su sintaxis con `bash -n`: **no se ha ejecutado ni probado contra una BD**; se debe leer antes de ejecutar). Verifica commit/rama/árbol limpio, ausencia de flujos de staging, preflight exacto y huellas, aplica `migration.sql` en una transacción sin reintentos, ejecuta postcheck y segundo preflight y guarda evidencia 0700.
3. Si algo se detiene antes de aplicar, no hubo escrituras. Reversión: `E1_REVERTIR=… bash …/e1-rollback.sh`; restaurar el respaldo es último recurso con autorización aparte.
4. R4 (modo sombra) solo con despacho y aprobaciones del propietario; criterios en §7 del procedimiento.

## 7. Riesgos residuales
1. **Neutralización definitiva de identidades revocadas: requisito obligatorio (decisión del propietario) antes de habilitar el motor**; la protección E0.2 es temporal y sin auditoría persistente de bloqueos.
2. Identidad incorrecta con evidencias solo gestionable rechazando la candidata hasta la solución definitiva; regla operativa: no revocar vínculos D5 sin revisión.
3. Respaldo lógico, no total de plataforma (roles globales/servicios gestionados); `fp_schema_security` de la copia no comparable con staging.
4. `e1-apply.sh` y `e1-rollback.sh` no probados contra una BD real (sus expectativas son las mismas que pasaron en el ensayo).
5. Si staging recibe escrituras legítimas antes de E1, las huellas fijas del script dejarán de coincidir (falla segura): repetir respaldo/preflight.
6. Beneficio acotado (0 elegibles por categoría, 49 ambiguas); divergencia de ramas `codex/fase2-p0` sin resolver; F1/recentRun/R3b sin integrar a `main`.

## 8. Recomendación
Todo lo comprobable sin aplicar es satisfactorio. **Listo para que el propietario autorice la aplicación de E1.** Espero su autorización expresa.
