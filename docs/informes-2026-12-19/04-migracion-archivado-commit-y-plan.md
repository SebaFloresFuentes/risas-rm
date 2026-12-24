# Migración 202612190001 — commit local, validación en staging y promoción (19-12-2026)

**Commit local independiente:** `0c7dc48541e96f9598aa9922d64407bded5d9f73` en `local/archivado-automatico` (worktree `~/Desktop/risas-rm-archivado`, base `7c7c6ca`). 5 archivos, +607/−0: la migración, su reversión y 3 archivos de prueba. **No aplicada, no empujada, `production-migrations.json` sin cambios** [C].

## Comprobaciones previas al commit [C] (44 comprobaciones, pg_cron real, sin red)
- **Contratos, propietarios y permisos de las 3 funciones:** comparados antes/después en un entorno equivalente a producción — firma, tipo de retorno, propietario (`postgres`), ACL, `search_path=''` y lenguaje, idénticos. Único cambio de atributo, declarado: `archive_expired_events()` pasa de SECURITY INVOKER a SECURITY DEFINER para poder delegar sin dar acceso a `private`; sigue ejecutable solo por `service_role`.
- **Función interna:** sin EXECUTE para `public`, `anon`, `authenticated`, `service_role` ni `radarrisas_automation`; sin USAGE sobre `private` para esos roles; rechazos verificados por el error de permiso real.
- **Dependencias y orden:** la migración falla cerrada (y no deja nada) si falta la v2, las funciones heredadas o pg_cron. Orden: `202612070004` (independiente) → `202612070003` → `202612190001`. Aplicarla antes de 0003 haría fallar a 0003; por eso se añadió la guarda (cambio introducido en esta tanda; **pruebas repetidas completas**).
- **Sin archivado por efecto secundario:** un evento vencido existente antes de aplicar sigue sin archivar tras aplicar; lo archiva solo la siguiente ejecución del trabajo.
- **Sin duplicados:** reprogramar por nombre mantiene un solo trabajo (mismo id); la migración comprueba al final que exista exactamente uno.
- **Reversión:** restaura trabajo (`5 * * * *`, comando antiguo) y las 3 funciones con huella idéntica (definición, ACL, propietario, configuración); retira la función interna; conserva datos y archivados; se puede reaplicar.
- Resto: umbral y 10 casos de cambio de horario, concurrencia, idempotencia, reprogramaciones, conservación de datos, ejecución real por pg_cron. `npm test` 483/483, `test-archive-finished-local` OK, `test-archive-boundaries-local` 4/4 OK.

## Plan de validación en staging (NO ejecutado; requiere tu autorización)
1. Staging (`stckxqupsgcaifpwpshv`) ya tiene 0003/0004 (STATUS). Antes: línea base de recuentos y huellas de eventos, y confirmar con solo lectura el estado de `cron.job` de staging y la existencia de pg_cron (si no existe, la migración se rechaza por diseño y se decide aparte).
2. Respaldo previo de las definiciones de las 3 funciones y del `cron.job` de staging (solo lectura).
3. El propietario ejecuta la migración (como en el resto de pasos de BD de staging), `--project-ref stckxqupsgcaifpwpshv` explícito, nunca `db push`.
4. Comprobaciones: un solo trabajo `*/15`; ACL/propietario como en las pruebas; primera ejecución; 0 borrados; huella de campos ajenos; función de las 23:xx no archivada antes de los 120 min.
5. **Consumo real del cron durante la validación** (≥ 24 h y ≥ 96 ejecuciones): `cron.job_run_details` — éxito/fallo, duración media y máxima (esperado < 0,2 s), filas generadas por día (~96); tamaño de `cron.job_run_details`; uso de CPU/conexiones del panel de Supabase frente a la línea base horaria; sin aumento de plan. Criterio de parada: fallos, duración > 2 s, o cualquier efecto sobre cuotas de Free.
6. Reversión: el script, con la misma verificación de huella.

## Plan de promoción a producción (NO ejecutado)
Requisitos: validación en staging aceptada; respaldo integral restaurable actualizado (`docs/respaldo-produccion.md`, con `cron-jobs.tsv`) y ensayo de restauración local; aprobación expresa; `--project-ref jfvvawackvodlvhrcndl`; nunca `db push`.
Orden: 0004 → 0003 → 202612190001 (cada una con autorización y verificación). Añadir las tres a `production-migrations.json` en el mismo commit de la promoción. Post-verificación: un trabajo `*/15` con el comando nuevo; primera pasada con recuento previsto; 0 borrados; huella editorial intacta; RPC anónima rechazada; cartelera, sitemap y ficha archivada correctas; vigilar 24 h el consumo (§5 arriba). Reversión: script + respaldo. Sin costes: pg_cron y las funciones están incluidos en Supabase Free; la tabla de historial crece unos pocos MB al año (limpieza > 30 días opcional, a decidir).
