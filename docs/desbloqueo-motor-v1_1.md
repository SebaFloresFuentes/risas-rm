# Procedimiento de desbloqueo del motor (v1.1)

El cerrojo `202612200001_engine_lock_v1` mantiene MANUAL|false|{} como única configuración válida en v1.0. Abrirlo requiere una **migración explícita, versionada y autorizada por el propietario**; ningún administrador de la aplicación puede hacerlo.

## Condiciones previas (todas)
1. Autorización expresa y escrita del propietario, con referencia `v1_1-unlock-AAAAMMDD-N`.
2. Diseño, paridad y pruebas transaccionales de publicación automática contra la aprobación manual y la parada de emergencia aprobados (AGENTS.md).
3. Validación previa en staging; respaldo y huella editorial previos; `check-production-promotion.mjs` sin bloqueos.
4. El estado actual debe ser MANUAL|false|{} con el cerrojo cerrado (`node scripts/check-engine-locked.mjs` = 0).

## Pasos
1. Copiar `supabase/drafts/engine-unlock-v1_1.template.sql` a `supabase/migrations/<versión>_engine_unlock_v1_1.sql` y sustituir `<REFERENCIA …>` por la referencia autorizada (la restricción `radarrisas_engine_lock_release_ck` rechaza referencias inválidas).
2. Revisión y commit aparte; aplicar primero en staging, nunca con `supabase db push`, con `--project-ref` explícito.
3. Adaptar la comprobación `check-engine-locked` y el panel a la política v1.1 **en el mismo cambio** (hoy `released=true` se informa como desviación y el panel mantiene los controles bloqueados hasta que el servidor informe `released=true`).
4. Tras abrir: la configuración sigue en MANUAL|false|{}; activar fuentes y modo es un paso posterior, autorizado por separado, mediante la RPC administrativa.
## Reversión
`update private.radarrisas_engine_lock_v1 set released=false, release_ref=null, released_at=null where singleton;` (propietario). La parada de emergencia siempre queda disponible.
## Límite
El propietario/superusuario de PostgreSQL puede desactivar los disparadores; el cerrojo protege frente a roles de aplicación y a errores, no frente al propietario de la base de datos. La desactivación se detecta (`triggers<6`) en la comprobación.
