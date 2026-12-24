# Conciliación del historial de staging para `202612200002` (D5-sync + E0.2)

**Contexto [C].** En staging el borrador D5-sync/E0.2 (`b9c31ed`) se aplicó el 16-12-2026 con `e1-apply.sh` (90 sincronizaciones, 0 anomalías), pero **no quedó en `supabase_migrations.schema_migrations`**. La migración versionada `202612200002` es una *instalación nueva* y se detiene (55000, «ya existen objetos») si los objetos existen: no repite el relleno ni sobrescribe nada. Staging se concilia **registrando** la versión, sin ejecutar la migración.

**Verificado en esta sesión (solo lectura, 2026-12-19) [C].** Las 36 huellas (7 funciones, 4 disparadores, 14 columnas, 6 restricciones, 3 índices, 1 política, 1 tabla) leídas en staging real son **idénticas** a las de una instalación nueva de la migración sobre la copia restaurada de producción (`expected-fingerprints.txt`). Los cuerpos de las funciones son byte a byte los del borrador.

## Versiones de staging fuera de la cadena del repositorio
| Versión | Estado | Tratamiento |
|---|---|---|
| `202612200002` | Objetos ya instalados (borrador) | **Registrar** con `register-history.sql` (esta conciliación) |
| `20261213013840` `revoke_direct_config_setter` | Aplicada (revoca EXECUTE de `radarrisas_set_automatic_publishing_config_v1` a `authenticated`, `anon`, `public`) | Solo se **documenta**; no se registra ni se reaplica. Compatible: probado que con la revocación el cerrojo y la parada de emergencia funcionan y la RPC de bajo nivel sigue sin acceso de aplicación. Si se quiere en la cadena de producción, es una migración nueva y aparte (decisión del propietario) |
| `202612080101` regla de año inferido | Solo staging (bloqueada) | Sin cambios; nunca a producción |
| `202612190001` archivado, `202612200001` cerrojo | **No** aplicadas en staging | Se aplican como migraciones normales (no hay conflicto de objetos) |

## Pasos (los ejecuta el propietario; requieren autorización expresa; nada de esto se ejecutó)
El orden y el detalle definitivos están en `docs/procedimiento-aplicacion-staging-v1.md`. Resumen de lo que corresponde a esta conciliación:
1. Respaldo previo y huellas protegidas (incluidas las 36 de este directorio).
2. Aplicar primero `202612200001` y, si se autoriza `pg_cron`, `202612190001`.
3. **Registrar `202612200002` después de las anteriores** (historial en orden ascendente; sin `--include-all`; un fallo del archivado no deja el historial inconsistente): repetir `fingerprint.sql` (36 líneas == `expected-fingerprints.txt`; si difiere, detenerse) y ejecutar `register-history.sql` (una transacción; aborta si algo difiere o si la versión ya existe).
4. Comprobar: una fila nueva en `schema_migrations`; `event_candidate_identity_syncs` sin cambios (90); huellas editoriales idénticas.
5. Reversión del registro: `delete from supabase_migrations.schema_migrations where version='202612200002'` (solo historial).

## Qué NO hacer
No ejecutar `202612200002` en staging (se detiene y no aporta nada); no repetir el relleno; no usar `apply_migration` del MCP ni el panel (asignan su propia marca de tiempo como versión); no `supabase db push`; no registrar `20261213013840`/`202612080101` como parte de la cadena.
