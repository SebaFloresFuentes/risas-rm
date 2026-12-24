# Informe 05 (16-12-2026) — E0.2: protección TEMPORAL de revocación de vínculos D5

Solo local (PostgreSQL aislado en Docker, `--network none`). Sin escrituras en staging/producción, sin migraciones aplicadas, sin commit/push/deploy/despachos, sin Llavero. Rama `local/d5-identity-sync` (worktree `../risas-rm-d5sync`, sin commits).

## 1. Qué se implementó (en el borrador `supabase/drafts/d5-identity-sync/migration.sql`)
Defecto previo [C]: al revocar un vínculo con identidad sincronizada y evidencias asociadas, las columnas se conservaban y la identidad revocada seguía operando como vigente (asociaba observaciones, clasificaba `source_record`, evitaba `revoked_link` en v2).
| Pieza | Cambio |
|---|---|
| `radarrisas_withdraw_identity_sync_v1` | Antes devolvía `kept` (aceptaba la revocación). Ahora, bajo el cerrojo de identidad y con la candidata `FOR UPDATE`, retira la identidad solo si es seguro; si no, **aborta la revocación** con `SQLSTATE 55006`, mensaje `REVOCACION_BLOQUEADA: <motivo>`, `DETAIL` JSON (vínculo, candidata, motivo, nº de evidencias y verificaciones, estado, si está publicada) y `HINT`. Motivos: `evidence_dependent` (evidencias o verificaciones dependientes), `candidate_decided` (decidida o con evento), `identity_changed_after_sync`, `legacy_url_guard`. |
| Disparador de revocación | Pasó de `AFTER` a `BEFORE UPDATE OF revoked_at`: revocar y retirar la identidad son una unidad atómica que la protección puede abortar. Cubre la RPC administrativa y cualquier `UPDATE` directo (incluido el propietario). |
| `radarrisas_evidence_link_identity_guard_v1` + disparador `BEFORE INSERT` en `event_evidence_links` | Toda asociación toma la candidata `FOR SHARE` y revalida con la fila vigente: rechaza `same_source_record` si la identidad fue retirada o revocada (`ASOCIACION_BLOQUEADA`). Otras relaciones no se ven afectadas. Resuelve la carrera asociación/revocación. |
| `rollback.sql` | Además elimina el disparador de asociación; sigue sin borrar evidencias. |
Sin sincronización activa para un vínculo (nunca sincronizado, candidata decidida antes de instalar, ya retirado) la revocación sigue siendo la normal de D5. No se tocaron las RPC de ingesta/resolución/publicación/revocación ni extractores; la RPC de revocación hereda el bloqueo por el disparador.
**Protección TEMPORAL**: no neutraliza identidades revocadas; solo impide llegar a ese estado. Su límite: un bloqueo aborta la transacción, así que **no deja fila de auditoría persistente**; la trazabilidad es el mensaje/`DETAIL` devuelto y el log del servidor. (Persistir intentos requeriría modificar la RPC de revocación o un registro autónomo: se deja para la solución definitiva.)

## 2. ¿Impide gestionar una identidad confirmada como incorrecta? (condición de parada)
Con evidencias asociadas, el vínculo incorrecto no puede revocarse mientras exista la sincronización. **No lo considero un impedimento**, y por eso no me detuve: (a) antes de E0.2 esa revocación dejaba la identidad errónea *operando*, lo que era peor; (b) hay una vía segura vigente: **rechazar la candidata** (decisión editorial). Probado: una observación nueva de esa identidad deja de asociarse; el historial y las evidencias se conservan. (c) Para identidades erróneas SIN evidencias la revocación funciona y retira la identidad. Coste: la candidata con evidencias se rechaza en lugar de «re-vincularse»; el vínculo queda activo pero inerte. Alternativa a evaluar en la solución definitiva (no implementada): permitir revocar con evidencias y neutralizar la identidad revocada en resolutor, ingesta y evaluador mediante una marca consultada por esas funciones.

## 3. Pruebas (46/46, `test-d5-identity-sync-e02-local.mjs`) — las 10 familias pedidas
1. **Sin evidencias**: revocada, identidad retirada, v2 retenida (`revoked_link`), observación nueva `unmatched`.
2. **Con observaciones asociadas**: bloqueada (`evidence_dependent`, 1 evidencia, 0 verificaciones); ni una fila cambia (huella md5 de candidatas, vínculos, registro, evidencias, verificaciones); mensaje con vínculo, candidata e indicación.
3. **Con verificaciones**: bloqueada informando `verifications: 1`; verificaciones y evidencias intactas.
4. **Candidata decidida**: sincronizada y luego rechazada → bloqueada (`candidate_decided`); decidida antes de instalar → revocación permitida sin tocar columnas ni la candidata.
5. **Concurrencia (dos sesiones reales)**: asociación primero (retiene 3 s) → la revocación espera y se bloquea; revocación primero → la asociación espera y se rechaza (`ASOCIACION_BLOQUEADA`) sin evidencia huérfana. Guardián probado también por inserción directa; `possible_match` no se ve afectado.
6. **Caminos alternativos (11)**: `UPDATE` directo como authenticated/automation/verifier, `DELETE`, RPC por no administrador y anónimo, función de retiro por authenticated/service_role, reversión directa por authenticated: todos rechazados; propietario/superusuario recibe el mismo bloqueo por disparador; ninguna fila cambia; solo `revoked_at` es modificable (inmutabilidad) y pasa por el disparador BEFORE.
7. **Idempotencia**: repetir revocación → `already_revoked`; repetir una bloqueada → exactamente el mismo bloqueo; inexistente → `not_found`; sin cambios.
8. **Fallo y reversión transaccional**: bloqueo aborta toda la transacción; «revocación válida + bloqueada» en una transacción revierte también la válida; tras el fallo la válida funciona por separado.
9. **Compatibilidad**: vínculos nuevos se siguen sincronizando (disparador de inserción); migración `20261213013840` se aplica sin conflicto y el setter sigue sin EXECUTE para authenticated/anon; funciones nuevas sin EXECUTE para anon/authenticated/service_role/automation/verifier, `SECURITY DEFINER`, `search_path` vacío; postcheck actualizado (0 y 0, guardias `1|1`); reversión elimina los 3 disparadores, conserva 3 candidatas con evidencias + 1 decidida y no borra evidencias.
10. **Sin decisiones ni publicaciones**: 0 eventos, 0 decisiones, 0 aprobadas nuevas durante toda la batería; motor MANUAL/off/sin fuentes.
**Evidencia anterior/posterior** (`docs/informes-2026-12-16/evidencia-e02/`): `revocacion-ANTERIOR-defecto.json` (13 comprobaciones que fijaban el defecto), `revocacion-POSTERIOR-con-proteccion.json`, `e02-pruebas-resultados.json`, y `05-diff-migration-e02.patch` (diff exacto del borrador).

## 4. Repetición de las 132 comprobaciones y expectativas actualizadas
Resultado: **62/62 (E0), 37/37 (E0.1), 13/13 (revocación), 20/20 (ensayo E1 sobre copia fiel) = 132/132**, más 46/46 nuevas = **178/178**. Harness base `test-source-identity-transition-local` (cadena completa de 46 migraciones): ok.
Expectativas que reproducían el defecto y se actualizaron (todas documentadas en el código con «E0.2; antes: …»):
- E0: «revocar con la candidata decidida conserva columnas y lo anota» → ahora se **bloquea** (`candidate_decided`) sin cambios; funciones nuevas 5→6 y huella de esquema (exclusión del guardián).
- E0.1: «revocación con evidencias: se revoca y se conserva» → ahora **bloqueada** (`evidence_dependent`); postcheck 5→6 funciones.
- Revocación (Fase B): el escenario de riesgo pasa a «bloqueado»; añade la vía alternativa (rechazar) y que la vigilancia da 0.
- Ensayo E1: 6 funciones. Huellas y resultados reales sin cambio (90 sincronizadas, +80 asociaciones, reversión 10 retiradas / 80 con evidencias).

## 5. Preparación de E1 actualizada
`e1/PROCEDIMIENTO.md` (protección, regla operativa, línea base real de huellas, criterios `revoked_but_identity_kept|0`, `revoked_links_with_active_sync|0`, `revocation_guard|1|1`, reversión), `e1/preflight.sql` y `e1/postcheck.sql` (exclusión de los objetos nuevos en la huella de esquema; vigilancia de revocación), `rollback.sql`.
**Requisito previo a habilitar el motor (documentado)**: solución definitiva de neutralización de identidades revocadas — marca de revocación consultada por resolutor, ingesta v2, `evaluation_context` y publicación, con pruebas de paridad —, más decidir si se permite revocar con evidencias y si se persiste la auditoría de intentos bloqueados. Mientras tanto la protección temporal no sustituye esa solución ni autoriza ninguna publicación.

## 6. Respaldo completo (`e1/RESPALDO.md`) y compatibilidad de `d5-activation-check.sh`
Instrucciones exactas para el propietario (`bash ~/RadarRisas-backups/staging/d5-scripts/d5-activation-check.sh before`, resultado esperado y verificación posterior sin contraseña). Compatibilidad comprobada **sin leer el Llavero**: leí el script y `d5-activation.sql` y ejecuté en solo lectura contra staging las mismas condiciones de arranque; las ocho se cumplen hoy tras R3b/D5 (MANUAL/off/`{}`, allowlist 0, `hold013|false`, B.3 `O`, RPC admin denegadas a anon ×2, `dup_source_id|0`). La edición del 15-12 está vigente; no hay expectativas antiguas. Observaciones: mensaje final «Listo para el despacho» es texto histórico; el volcado cubre `public/private/auth/supabase_migrations` (~17 MB), no roles globales ni servicios gestionados; escrituras entre volcado y huella darían un falso diferencial.

## 7. Riesgos residuales
1. Bloqueo sin auditoría persistente (limitación de la reversión transaccional).
2. Identidad confirmada incorrecta con evidencias: solo gestionable rechazando la candidata hasta la solución definitiva.
3. Un propietario con privilegio de esquema podría deshabilitar los disparadores (ya ocurre con cualquier protección; la huella `fp_schema_security`/`revocation_guard` lo detecta).
4. Estados históricos con identidad revocada y conservada: hoy 0 en staging; la vigilancia sigue en el postcheck y el guardián de asociación los cubre.
5. El guardián añade un `FOR SHARE` por asociación (costo despreciable; ~80 por ciclo).
6. Persisten los riesgos de informes previos: respaldo completo pendiente, fixture local incompleto, beneficio acotado (0 elegibles por categoría; 49 ambiguas), divergencia de ramas sin resolver.

## 8. Recomendación final para E1
**Apta para solicitar E1**, con la protección incluida, tras: (1) el propietario ejecuta el respaldo completo (`RESPALDO.md`) y confirma sha256/restauración; (2) repito el preflight real inmediatamente antes, exigiendo `90/0` y las huellas; (3) acepta las condiciones operativas (no revocar sin revisión; reportar bloqueos); (4) acepta que la neutralización definitiva sea requisito antes de habilitar el motor. No recomiendo promoción a producción. Espero su autorización expresa; no apliqué nada.
