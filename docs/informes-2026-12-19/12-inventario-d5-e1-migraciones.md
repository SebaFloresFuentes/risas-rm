# Inventario D5 / E1 / E0.1 / E0.2 / revocación — migraciones activas y borradores (2026-12-19)

Estado de staging verificado en esta sesión con consultas de solo lectura [C]: `list_migrations` (50 versiones, hasta `202612070004`, más `202612080101` y `20261213013840`); `event_candidate_identity_syncs` existe con 90 filas; `event_candidate_identity_links` con 90 vínculos.

| Componente | Naturaleza | Archivo | Staging | En la consolidada de producción | Requiere migración versionada |
|---|---|---|---|---|---|
| D5 base (vínculos de identidad, ingesta v2 con transición de identidad) | Migración activa | `supabase/migrations/202612070002_source_identity_transition.sql` | Aplicada (versionada) | **Sí** (sección `202612070002`) | No |
| D5-sync (columnas de identidad de `event_candidates` alineadas con vínculos; disparador AFTER INSERT; tabla `event_candidate_identity_syncs`) | **Borrador** | `supabase/drafts/d5-identity-sync/migration.sql` | Aplicada el 16-12 por el propietario con `e1-apply.sh` (90 sincronizadas); **no figura en el historial versionado** | **No** | **Sí, si se quiere su efecto en producción** |
| E0.2 (protección temporal de revocación: bloquea revocar vínculos con evidencias/decididas) | Incluida en el mismo borrador | ídem | Aplicada junto con D5-sync | **No** | Sí (va con D5-sync) |
| E0.1 (compatibilidad y preparación de E1) | Solo pruebas y documentación | `scripts/dev/test-d5-identity-sync-e01-local.mjs`, informes 03 y 04 | n/a | n/a | No |
| E1 (procedimiento de aplicación controlada) | Procedimiento y SQL de apoyo (preflight, postcheck, inventario, `staging-only-b3`) | `supabase/drafts/d5-identity-sync/e1/` | Ejecutado una vez (16-12); no repetir | No | No: es de staging; `staging-only-b3.sql` nunca va a producción |
| Rollback D5-sync | Borrador | `supabase/drafts/d5-identity-sync/rollback.sql` | No aplicado | n/a | Con la migración |
| `20261213013840_revoke_direct_config_setter` | Migración de staging fuera del repositorio | solo copia local protegida | Aplicada | No | Decisión aparte (el cerrojo es compatible con ambos estados) |
| `202612080101` (regla de año inferido) | Solo staging | `supabase/drafts/inferred_year_publication_rule.sql` | Aplicada | No (bloqueada por política) | No |

## Conclusiones
1. **Dependencia omitida en el futuro despliegue de producción:** la consolidada trae D5 base pero **no** D5-sync/E0.2. Sin D5-sync, los vínculos de identidad nuevos no completarían `source_namespace/source_record_id/…` de las candidatas heredadas, que es justo la brecha que E1 cerró en staging (177 → 267 con identidad). Para integridad de identidad en producción se necesita una migración versionada que derive de `drafts/d5-identity-sync/migration.sql` (más su reversión), validada en copia restaurada de producción y en staging como cadena versionada. **No se convirtió** el borrador en migración activa: queda como decisión del propietario.
2. En producción hoy no hay vínculos (la tabla ni existe: 74 elementos ausentes), de modo que la sincronización inicial sería un no-op y bastaría el disparador para vínculos futuros; aun así la protección E0.2 de revocación debe viajar junto con D5-sync, no por separado.
3. Staging difiere de la cadena versionada en D5-sync/E0.2 y en `20261213013840`: antes de usar staging como ensayo de la cadena futura, registrar la sincronización como migración versionada (sin reaplicarla) o documentar la divergencia.
4. Los scripts `scripts/dev/test-d5-identity-sync-*` se conservan como pruebas reproducibles locales sin red (D5-sync 0 fallos, E0.1, E0.2 46/46, revocación 13/13, ensayo E1).

## Conflictos resueltos en la integración sobre C
- `STATUS.md`: los dos lados se conservaron íntegros (sin pérdida de líneas; 0 líneas eliminadas respecto de C).
- `docs/informes-2026-12-16/04-e1-migracion-desconocida-revocacion-y-ensayo.md`: contenido idéntico salvo rutas absolutas de respaldo; se conserva la versión de C. Los archivos del lado D5 permanecen en `local/d5-identity-sync` (`b9c31ed`) como referencia.
