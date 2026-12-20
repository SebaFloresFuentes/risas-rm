# Procedimiento de aplicación a producción — v1.0 (borrador local, NO ejecutado)

Estado: preparado el 20-12-2026 en `local/integracion-conjunta`; sin commit. Nada de esto se ha ejecutado contra
producción: las consultas remotas fueron de solo lectura (`begin read only`) y todo lo demás ocurrió en contenedores
locales sin red. Etiquetas: **[C]** comprobado en esta sesión; **[I]** informado y pendiente de verificación.

Alcance de v1.0 decidido por el propietario: consolidada `202612080001`, archivado por hora `202612190001`, cerrojo
`202612200001` y D5-sync `202612200002`. Fuera: F1 (→ v1.1), CATEG-01 y publicación totalmente automática.
Propuesta adicional (decisión pendiente): `202612200003` (retira EXECUTE de la RPC directa de configuración y de tres
funciones; ver §4). Los criterios (e) y (f) del ROADMAP §5.1 son obligatorios.

## 1. Estado real de producción (solo lectura, 20-12 ≈ 01:00 Santiago) [C]

- Proyecto `jfvvawackvodlvhrcndl` («risas-rm»), ACTIVE_HEALTHY, PostgreSQL 17.11, us-west-2.
- Registro: exactamente 6 versiones (`202611240000`, `202611250001`…`202611250005`).
- **pg_cron 1.6.4 instalado** y un único job activo `radarrisas-archive-expired-events`, `5 * * * *`,
  `SELECT public.archive_expired_events();`; 602/602 ejecuciones correctas, última 20-12 03:05Z.
- Objetos: 6 tablas, 8 funciones, 7 políticas, 1 disparador, 15 índices; rol `radarrisas_automation` (sin login);
  no existe `radarrisas_verifier`. Datos: 29 eventos (24 archivados, 5 vigentes: el próximo 22-12 21:00),
  26 candidatas (todas `approved`, 0 pendientes), 1 admin, 1 principal, 1239 observaciones comerciales, 0 `sold_out`.
- La regla actual es la v1 (`event_date < hoy`); hoy no hay ninguna función elegible por la regla de 120 min.

## 2. Contradicciones reconciliadas

1. **pg_cron «ausente» frente al job heredado.** El informe anterior estaba equivocado (venía de un inventario
   documental desactualizado). Lo correcto es lo de §1: pg_cron existe y hay un job heredado activo. `202612190001`
   reprograma **ese mismo job** (mismo nombre) a `*/15` con la regla por hora; la reversión restaura `5 * * * *`.
2. **Worker de Cloudflare «no desplegado» frente a «desplegado sin cron».** Ambas son ciertas para cosas distintas:
   el Worker `radarrisas-scheduler` **existe** (creado 07-12, última modificación 13-12 21:47Z, versión sin el arreglo
   `recentRun`, sin Cron Triggers, escrituras externas deshabilitadas). Lo que **no está desplegado** es la versión
   nueva (con `recentRun`, ya en `main`). Cron Triggers y `SCHEDULER_PAUSED` no se pueden verificar desde el conector.
   La Fase 3 sigue sin autorizar; no es requisito del archivado.
3. **Respaldo del 15-12 frente al del 19-12.** Ambos existen: 15-12 `radarrisas-jfvvawackvodlvhrcndl-20261215T1431Z.tar.p7m`
   (completo: public, private, supabase_migrations, auth, roles sin contraseñas, jobs de pg_cron, manifiesto) y
   19-12 `prod-copy-20261219T145453Z` (`pg_dump -Fc` de public/private/auth/supabase_migrations, sha256 `404aa50d…`) con
   restauración real ensayada y huellas idénticas. El inventario debe citar los dos. El del 19-12 **no** incluye roles
   ni jobs; por eso el respaldo previo a aplicar (fase `backup`) los incorpora.
4. **Alcance exacto del respaldo de Auth.** Cubierto: esquema `auth` y sus datos (usuarios, identidades, hashes).
   **No cubierto:** configuración de Auth del panel (Site URL, redirecciones, proveedores, hook de token de acceso),
   claves JWT/API, SMTP, ajustes del proyecto y restricciones de red, Storage, Edge Functions, secretos de Vault
   (hay 0), secretos de GitHub/Vercel/Cloudflare/Healthchecks y el estado de extensiones fuera de los esquemas
   respaldados. Capturas del panel (sin secretos) deben acompañar al respaldo.

## 3. Comparación staging ↔ producción ↔ ensayo del 19-12

- **Producción hoy = ensayo del 19-12** [C]: las 28 huellas estructurales (funciones, políticas, disparadores,
  restricciones) son idénticas; las tablas estáticas también. Cambian solo `event_commercial_observations`
  (1214→1239, ingesta comercial) y `events` (actualizaciones comerciales/archivado). Las huellas protegidas del
  preflight nuevo son iguales a las de la copia restaurada. Aun así se exige un respaldo nuevo antes de aplicar.
- **Staging ↔ producción tras la cadena v1.0** (catálogo normalizado, ver §6): idénticos salvo lo exclusivo de staging
  y fuera de v1.0: 3 funciones (`radarrisas_b3_guard_candidate_approval`, `radarrisas_b3_guard_event_insert`,
  `radarrisas_next_occurrence_date_v1`), 1 tabla (`radarrisas_b3_synthetic_allowlist`), 2 disparadores B.3, el cuerpo
  de `radarrisas_publish_verified_candidate_v1` (`202612080101`, bloqueada) y un espacio en blanco en
  `radarrisas_queue_weak_identity_v1` (cosmético). Las 63 funciones comunes coinciden en ACL tras la propuesta
  `202612200003`.
- **Divergencia relevante** [C en local]: la consolidada concede la RPC directa `radarrisas_set_automatic_publishing_config_v1` a `authenticated`
  (staging: revocada), lo que permite omitir la comprobación de revisión (PT409) de la RPC administrativa. Por eso se propone `202612200003`.
  **Corrección (20-12, tarde):** la versión anterior de este documento afirmaba también que la consolidada dejaba `service_role` en tres funciones;
  era un artefacto de la restauración local (ver `docs/verificacion-produccion-v1-addendum.md` §1.1). Producción ya no concede `service_role` en ellas
  y la cadena no lo añade; las tres revocaciones de 200003 son idempotentes. Los privilegios por defecto de producción se leyeron en solo lectura.

## 4. Dependencias y riesgos de las migraciones

| Orden | Migración | Depende de | Riesgo principal | Control |
|---|---|---|---|---|
| 1 | `202612080001` consolidada (2540 líneas, no idempotente, no inserta en el registro) | solo las 6 base | Es la mayor: pasa de 6 a ~20 tablas y de 8 a ~55 funciones, crea el rol verificador, motor `MANUAL|false|{}`. Un segundo intento falla (probado). | Transacción única, `lock_timeout` 5 s, registro `202612080001` insertado por el envoltorio; sin reversión (recuperación = restaurar respaldo) |
| 2 | `202612190001` archivado por hora | consolidada (función `private`) | Cambia el job heredado a `*/15`; 22-12 21:00 pasa a archivarse ≈23:15 en vez de 23-12 00:05 | Ventana min. 6–9 UTC (no choca con `:05` ni `*/15`); recuento de elegibles bloqueado (N y MD5); reversión restaura `5 * * * *` |
| 3 | `202612200001` cerrojo del motor | consolidada | Triggers ENABLE ALWAYS sobre config/historial | Comprobación `lock released=false`; reversión disponible |
| 4 | `202612200002` D5-sync + E0.2 | consolidada, cerrojo | Triggers sobre vínculos/evidencias; la reversión conserva el registro como evidencia | Reversión disponible; solo para recuperación |
| 5 (propuesta) | `202612200003` | consolidada | Retira EXECUTE (nada de datos) | Falla cerrada si los permisos finales no son los esperados; reversión re-concede |

**Evaluación de `20261213013840` (REVOKE).** Recomendación: **incorporarla** como `202612200003` aplicada después de la
consolidada, porque (i) la consolidada concede la RPC directa a `authenticated`, que omite la protección de revisión
obsoleta PT409 de la RPC administrativa (única vía de la interfaz) y (ii) deja el catálogo distinto del validado en C.1.
Es una sola clase de sentencia, reversible, sin tocar datos. Necesita decisión documentada (no modifica
`production-migrations.json` hasta que el propietario lo autorice). `202612080101` (año inferido, bloqueada) queda fuera.

## 5. Procedimiento de aplicación (todo por el propietario, desde su terminal)

Archivos (en `supabase/drafts/production-application/`; manifiesto SHA-256 `prod-sha256.txt`, 16 entradas):
`prod-phase.sh` (envoltorio), `prod-lib.sh`, `prod-preflight.sql`, `prod-postcheck.sql`, `prod-catalogue.sql`,
`prod-expected-catalogue.txt`, `prod-restore-local.sh`, `202612200003_*` (+ reversión).

Estados derivados del catálogo (el registro decide; nada se asume): P0 base · P1 consolidada · P2 archivado ·
P3 cerrojo · P4 D5-sync · P5 revocación. Cada fase de escritura exige el estado previo exacto.

Controles de cada fase de escritura (todos antes de leer el Llavero):
1. Autorización textual `si-autorizado-por-el-propietario:<fase>:<hash7>` (hash7 = HEAD).
2. Rama y HEAD esperados, árbol limpio, manifiesto SHA-256 coincidente.
3. Respaldo ≤ **1 h**, con SHA-256 correcto y línea base igual a producción, **incluidas las observaciones comerciales** (y la misma guarda dentro de la transacción, tras el cerrojo; ver addendum §6).
4. Ventana horaria y comprobación de ejecuciones de GitHub en curso.
5. Marca de ejecución única `.DONE` creada **antes** de escribir (no hay reintentos).
6. Una transacción: `lock_timeout` 5 s, `statement_timeout`, bloqueo consultivo, inserción/borrado del registro.
7. Host del pooler `^aws-[0-9]+-us-west-2\.pooler\.supabase\.com$` y huella del certificado CA fijada.
8. Después: huellas protegidas iguales, estado esperado, catálogo (`prod-catalogue.sql`) y `postcheck`.

Orden: `preflight` → `backup` → `postcheck` (línea base) → `apply-consolidada` → `apply-archivado` → `apply-cerrojo` →
`apply-d5sync` → (`apply-revocacion` si se aprueba) → `postcheck` final. Entre fases, `preflight`.

**Respaldo (fase `backup`)**: `pg_dump -Fc` de public, private, auth y supabase_migrations; `pg_dumpall --roles-only
--no-role-passwords`; jobs de pg_cron; salida del preflight; `production.sha256`; directorio `0700` fuera del repositorio;
cifrado `.p7m` como el del 15-12. **Restauración**: `prod-restore-local.sh` reproduce el respaldo en un contenedor sin
red; recuperar producción = restaurar sobre un proyecto limpio (el respaldo no incluye configuración de Auth, ver §2.4).

**Reversión** (orden inverso): `rollback-revocacion` → `rollback-d5sync` → `rollback-cerrojo` → `rollback-archivado`.
La consolidada **no tiene reversión en el envoltorio**: se recupera restaurando el respaldo.

**Criterios de aborto**: cualquier compuerta fallida; huellas protegidas distintas; estado `INCONSISTENT`; `lock_timeout`;
error de transacción (se revierte sola; no reintentar, ejecutar `preflight` y revisar); ejecución de GitHub en curso;
motor distinto de `MANUAL|false|{}`; más de 0 elegibles inesperados en `apply-archivado`; incidente OAuth con indicios de
compromiso de Supabase/GitHub (ver §8); alguna caída de `RADARRISAS_WRITE_ENABLED` por regresión crítica.

## 6. Resultados de los ensayos locales [C]

`node scripts/test-prod-apply-local.mjs` (sobre la copia restaurada del dump del 19-12, contenedor sin red,
imagen `public.ecr.aws/supabase/postgres:17.12.0.000`): **86 correctas, 0 fallos** (incluye las comprobaciones H0–H12 de 200003 y A9; ver `docs/verificacion-produccion-v1-addendum.md`).
A estática · B funciones puras · C rechazos (HEAD/árbol/manifiesto/respaldo/ventana/autorización, Llavero no leído,
red incorrecta) · D cadena completa P0→P5 con huellas protegidas intactas, motor `MANUAL|false|{}`, job `*/15`,
RPC directa solo `postgres`, marcas únicas, repetición rechazada, regla de 120 min (archiva exactamente 1 y luego 0),
control negativo del postcheck · E reversión completa en orden inverso (job heredado `5 * * * *` restaurado) ·
F recuperación desde respaldo = huellas idénticas · G fallo por `lock_timeout` sin reintento, estado y huellas intactos.
Correcciones hechas durante el ensayo: estado derivado del registro (las reversiones conservan objetos), comparación de
ACL ordenada, privilegios por defecto como en producción y exclusión explícita en producción de la comprobación
«A2b validada (marca)» (propia de staging).
Paridad de catálogo: 5 huellas deterministas (`fn`, `tables_count`, `columns_acl`, `policies`, `triggers`) + 4 «hosted»
(se comparan solo en producción). **Límite**: el catálogo esperado procede de la copia local con privilegios por defecto
confirmados, no de producción real; el primer `postcheck` real puede revelar diferencias del entorno gestionado y
falla cerrado (no actúa solo).

## 7. Criterio (e) y calendario [propuesta]

(e) exige una ejecución real con 0 errores y recuento de archivadas coherente. La próxima función real termina el
**22-12 23:00**; con `202612190001` aplicada antes de ≈22:00 Santiago, el job `*/15` la archiva ≈23:15 (la regla
heredada lo haría el 23-12 00:05). Evidencia: `cron.job_run_details` (estado `succeeded`), recuento archivadas antes/después
(`archived` 24→25) y huellas editoriales iguales. Decisión del propietario: ventana de aplicación el 21-12 o la mañana del 22-12
(fases 1–4 con intervalo mínimo entre ellas; revocación al final). Tras esa ejecución real, (e) queda satisfecho.

## 8. Criterio (f): propuesta mínima (no implementada)

`check-production-promotion.mjs` hoy compara el código con las migraciones declaradas y bloquea; no sabe qué
condiciones reales de producción exige el archivado. Propuesta mínima, sin red y sin cambiar su semántica actual:
1. Nuevo `supabase/production-promotion-gates.json` con las puertas: `requiredApplied` (las cuatro, más `202612200003`
   si se aprueba), `requiredEvidence` (ruta + SHA-256 del `postcheck.txt` real de producción y de la ejecución de (e)).
2. En el script, una sección «Puertas de promoción» que lee ese archivo: BLOQUEADA si falta una migración en
   `manifest.applied`, si falta el archivo de evidencia o si el SHA-256 no coincide, o si el `postcheck` registra algo
   distinto de `postcheck_ok|true`/`catalogue_parity|true`. Una función de ~40 líneas y 4 pruebas en `workflow-separation`-style.
3. Se completa **después** de aplicar: hasta entonces el control sigue imprimiendo «Promoción a producción: BLOQUEADA».
Requiere autorización para modificar el script y el manifiesto; hoy no se tocan.

## 9. Incidente OAuth: guía de revisión para el propietario (no se ejecuta aquí)

**GitHub** [I: rutas del panel sin verificar en esta sesión]
1. *Settings → Applications → Authorized OAuth Apps*: revisar cada aplicación (nombre, permisos, último uso); revocar las desconocidas.
2. *Settings → Applications → Authorized GitHub Apps / Installed GitHub Apps*: revisar y, si procede, retirar acceso al repositorio.
3. *Settings → Security log* (y, si hay organización, *Audit log*): filtrar `action:oauth_authorization`, `oauth_access`, `integration`, `repo.add_member`, `repo.access` desde la fecha del incidente.
4. *Settings → Developer settings → Personal access tokens* (clásicos y granulares) y *SSH and GPG keys*: borrar lo no reconocido.
5. Repositorio → *Settings → Webhooks, Deploy keys, Secrets and variables → Actions*: comprobar que nada nuevo apareció; no mostrar valores.
6. *Settings → Sessions*: cerrar sesiones desconocidas; confirmar 2FA.
**Supabase** [I]
1. *Account → Access Tokens*: revocar los no reconocidos. *Account → Authorized Apps* (o integraciones OAuth): revisar y revocar.
2. *Organization → Audit Logs* (puede requerir plan de pago [I]; si no está disponible, documentarlo) y *Project → Logs → Auth / API*: buscar inicios de sesión, cambios de claves y de `auth` desde el incidente.
3. *Project Settings → API / Database*: considerar rotar claves/contraseña **solo** con autorización explícita y plan de rotación.
Cierre del incidente: lo confirma expresamente el propietario.

## 10. Vercel Hobby: qué confirmar antes del lanzamiento comercial

1. Consultar por escrito a Vercel (gratis): describir cartelera pública, sin ingresos, sin afiliación, AdSense previsto después; archivar la respuesta.
2. Releer los Términos vigentes (Hobby: «uso personal o no comercial»; §4 actualizado 2026-10-19 [C]) y la política de uso justo; «comercial» no está definido [C].
3. Confirmar que el equipo es personal (el conector no devuelve el plan [I]) y que no hay miembros ni dominios de empresa.
4. Mantener sin anuncios ni comisiones hasta tener respuesta; activar tope de gasto y evitar mejoras automáticas.
5. Plan B sin coste hasta decidir: Cloudflare (OpenNext, ensayo previo) o Netlify Free [I]; **no migrar** antes del lanzamiento salvo exigencia.
6. Consumo real frente a límites (panel *Usage*): 100 GB de transferencia, 1 M de peticiones, 1 M de invocaciones al mes [C].

## 11. Decisiones pendientes del propietario

1. Incluir `202612200003` (retirada de EXECUTE) como parte de v1.0.
2. Convención del registro: una fila `202612080001` para la consolidada (+ las cuatro posteriores).
3. Ventana de aplicación (fecha/hora) y si se persigue observar (e) con el evento del 22-12 21:00.
4. Si el primer `postcheck` real de paridad debe ser bloqueante o informativo.
5. Autorización posterior para: commit local de estos archivos, modificación del manifiesto y del control (f), respaldo nuevo, y cada fase por separado.
