# Diagnóstico del cron de producción y migración 202612190001 (19-12-2026)

Consulta **estrictamente de solo lectura** a `jfvvawackvodlvhrcndl` (una sola sentencia `SELECT`; sin credenciales ni datos de personas en el resultado). Migración y pruebas: **solo local, sin commit**, `production-migrations.json` intacto.

## 1. Hallazgos en producción [C]
| Punto | Resultado |
|---|---|
| `cron.job` | **1 trabajo**: id 1, `radarrisas-archive-expired-events`, `5 * * * *`, comando `SELECT public.archive_expired_events();`, activo, usuario `postgres`, base `postgres` |
| Extensiones | `pg_cron 1.6.4`, `supabase_vault 0.3.1` (sin `pg_net`) |
| Ejecuciones | 168 `succeeded` y 0 fallidas entre 12-12 15:05Z y 19-12 14:05Z (cada hora al :05); duración ≈ 0,02–0,1 s |
| `archive_expired_events()` | propietario `postgres`, **no** SECURITY DEFINER, `search_path=''`, ACL `postgres` + `service_role`; regla `event_date < hoy` (Santiago) |
| `radarrisas_archive_expired_events_v1()` | propietario `postgres`, SECURITY DEFINER, `search_path=''`, ACL `postgres` + `radarrisas_automation`; mismo criterio de fecha; exige claim |
| v2 (`…finished_performances_v2`) | **no existe en producción** |
| Otros mecanismos | ninguna otra función en `public`/`private` escribe `archived_at`; un solo trigger en `events` (`radarrisas_events_sync_sold_out_v1`, compatibilidad `sold_out`) |
| Zona horaria | base en UTC; la regla convierte explícitamente con `America/Santiago`; sin ajustes de zona por rol |
| Datos | 29 eventos, 24 archivados, 5 en `events_archive`, 0 vencidos sin archivar |
Conclusión: confirmado que el trabajo usa la regla **por fecha** (una función de las 23:30 se archiva a las 00:05, 35 min tras empezar), distinta de la regla de 120 min.

## 2. Migración `supabase/migrations/202612190001_archive_finished_cron.sql` (borrador local)
- **Una sola regla**: `private.radarrisas_archive_finished_v1(p_now timestamptz default now())`, SECURITY INVOKER, `search_path=''`, sin EXECUTE para `public`, `anon`, `authenticated`, `service_role` ni `radarrisas_automation`, y el esquema `private` no tiene USAGE para esos roles. `p_now` existe solo para probar horarios; nadie de la API puede pasarlo.
- La RPC v2, la v1 y `archive_expired_events()` **delegan** en ella; conservan firma, propietario (`postgres`), `search_path=''` y ACL. `archive_expired_events()` pasa a SECURITY DEFINER (necesario para llamar a `private` sin dar acceso a `service_role`): superficie = solo `service_role`, igual que hoy.
- **Cron**: `cron.schedule('radarrisas-archive-expired-events', '*/15 * * * *', 'SELECT private.radarrisas_archive_finished_v1();')` — actualiza el mismo trabajo por nombre (verificado con pg_cron real: mismo id, sin duplicados), sin credenciales en el comando, ejecutado por el propietario `postgres`. Comprobación final dentro de la migración (falla cerrada): exactamente un trabajo y con ese comando.
- Revisión SECURITY DEFINER: `search_path` vacío con todo calificado; propietario `postgres`; la guardia del claim se mantiene en v1/v2; la única función definer sin claim (`archive_expired_events`) solo la ejecuta `service_role`; el core no es alcanzable por la API.
- Nunca borra, nunca desarchiva, solo escribe `archived_at`/`updated_at`.

## 3. Frecuencia: 15 min vs 60 min
| | Cada hora (:05) | Cada 15 min |
|---|---|---|
| Retraso máximo de archivado tras los 120 min | ≈ 60 min | ≈ 15 min |
| Ejecuciones | 24/día | 96/día |
| Coste por ejecución | 20–100 ms, sobre ~30 filas | igual |
| Filas en `cron.job_run_details` | ~170/semana | ~670/semana (≈ 35.000/año, unos pocos MB) |
| Supabase Free | sin límite de frecuencia; pg_cron incluido; cuenta el cómputo de la base, irrelevante a esta escala | igual |
Contexto: el sitio ya oculta las funciones finalizadas a los 120 min por la aplicación, así que la base solo afecta a RLS y a la ficha. Recomendación [I]: **15 min**; sin coste adicional apreciable. Mantenimiento sugerido (no incluido): limpieza periódica de `job_run_details` > 30 días, a decidir.

## 4. Pruebas (pg_cron real en la imagen de Supabase, contenedor sin red) [C]
`scripts/test-archive-cron-local.mjs`: **41 comprobaciones OK** (sin commit). Entorno equivalente al de producción (mismas funciones, ACL, trabajo y roles).
- Estado previo idéntico al de producción y migración aplicada; reprogramar no duplica.
- Permisos: `anon`/`authenticated` sin acceso a nada; `service_role` solo `archive_expired_events()`; `radarrisas_automation` solo v1/v2 (con claim; sin claim → rechazada); core inaccesible para todos. Los rechazos se comprueban por el error de permiso real, no por un fallo de `set role`.
- Umbral exacto (−1 s no archiva; 0 s y +60 s sí) con instantes controlados en **10 casos** de zona horaria: enero y julio (verano/invierno), retroceso (4–5 abr: 22:30, 23:30, 00:30, 23:00), salto (5–6 sep: 22:00, 23:30, 01:00) y fin de año; sin hora (defensivo): al terminar el día civil.
- Concurrencia: cron + v2 + v1 + heredada a la vez sobre 300 funciones → suma exacta 300, sin errores.
- Idempotencia (segunda pasada = 0); futura intacta; ya archivada con su `archived_at` y `updated_at` intactos; 0 borrados; huella de campos ajenos, `ticket_url`, `sold_out`, organizador y precio conservados; una archivada reprogramada al futuro **no se reactiva**.
- Ejecución real por pg_cron (`* * * * *` temporal): ejecutó el comando nuevo con éxito y archivó; frecuencia restaurada a `*/15`.
- **Reversión** (`supabase/rollback/202612190001_archive_finished_cron_rollback.sql`): restaura trabajo (`5 * * * *`, comando antiguo) y las tres funciones con sus ACL, propietario y configuración **idénticos** al estado previo (huella md5 igual), retira la función interna, conserva datos y archivados; se puede reaplicar después; reaplicar sin revertir falla cerrado.
- Complementarias (pruebas anteriores, sin cambios): `test-archive-finished-local.mjs` OK (producción y staging), `test-archive-boundaries-local.mjs` OK; `npm test` 483/483 en el worktree; `check-production-promotion.mjs` sigue BLOQUEADA.
Límites [I]: el entorno es equivalente, no la base real; el comando exacto de reprogramación en Supabase real requiere permisos de `postgres` (lo tiene el trabajo actual); `cron.schedule` por nombre actualiza el trabajo existente en pg_cron ≥ 1.4 (producción: 1.6.4).

## 5. Plan de promoción (sin ejecutar) [I]
Orden: 0004 (ficha pública) → 0003 (v2) → 202612190001 (cron y regla). Antes: respaldo integral restaurable actualizado (`docs/respaldo-produccion.md`, incluye `cron-jobs.tsv`), ensayo de restauración local con la batería, ventana acordada, `--project-ref jfvvawackvodlvhrcndl` explícito, nunca `db push`. Después: un solo trabajo `*/15`; ejecución de la primera pasada con recuento previsto; 0 borrados; huella editorial intacta; RPC anónima rechazada; cartelera y sitemap sin finalizadas. Reversión: el script de reversión + el respaldo. Requiere añadir las tres migraciones a `production-migrations.json` en el mismo commit (**no hecho**).
**Pendiente de ti:** aprobar la migración tras revisar este informe, el commit de las pruebas, y fecha de ventana de producción.
