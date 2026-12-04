# Recuperación del motor en staging

Proyecto permitido: `stckxqupsgcaifpwpshv`. Este procedimiento no autoriza
operaciones en producción.

## B.4: ciclo validado en staging

Esta sección sustituye cualquier sugerencia posterior en este documento de
restaurar directamente una definición anterior a `202612010004`: esas versiones
tienen defectos conocidos y **no son una recuperación operativa aceptable**.
Las migraciones siguientes se probaron en PostgreSQL aislado y se aplicaron y
registraron en staging el 3 de diciembre de 2026. No deben repetirse: para un
futuro incidente habrá que preparar nuevas migraciones versionadas, volver a
probarlas y obtener autorización separada.

- `202612010005_emergency_publish_lockdown.sql`: con el motor ya en MANUAL,
  apagado y sin fuentes, sustituye únicamente la RPC de publicación por un
  rechazo incondicional. Conserva su firma y sus permisos efectivos.
- `202612010006_restore_validated_publish_engine.sql`: restaura exactamente la
  RPC validada en `202612010004`, sin habilitar el motor ni cambiar los datos.

Cada migración comprueba la configuración, la definición esperada de la RPC y
las huellas del evaluador y constructor compartidos; toma el cerrojo
transaccional `19771024` y realiza la sustitución y los permisos dentro de
una sola sentencia atómica. Si una definición cambió o resultó corrupta, la
migración aborta: se necesitará una **nueva** compensación revisada para ese
estado. El procedimiento preparado no repara un evaluador, constructor,
esquema o datos ya corruptos; no debe utilizarse como sustituto de una
restauración integral. La huella MD5 de definiciones sirve para detectar
cambios de versión, no como garantía criptográfica de autenticidad.

El respaldo privado `b4-before-a3qVoPKC/staging.dump` contiene los esquemas
`public`, `private` y `supabase_migrations`, datos, definiciones, ACL y
auditoría. SHA-256:
`85b97d76dda63cc171636511557674fd95f25418f3294570c39d18e6fa5fd316`.
`manifest.json` registra conteos, huellas, configuración mediante huella,
definiciones y permisos relevantes; `role-memberships.json` documenta
pertenencias. No incluyen contraseñas ni claves de firma. El dump **no**
respalda el contenido ni las identidades completas de `auth`, contraseñas,
servicios externos o configuración de Supabase: estos requieren un respaldo
independiente apropiado. El directorio es privado y los archivos son `0600`.

Para reproducir el ciclo local, con Docker instalado:

```sh
RADARRISAS_RECOVERY_BACKUP="/Users/sebastianfloresfuentes/Library/Application Support/RadarRisas/Staging Backups/b4-before-a3qVoPKC/staging.dump" \
RADARRISAS_RECOVERY_EXPECTED_SHA256=85b97d76dda63cc171636511557674fd95f25418f3294570c39d18e6fa5fd316 \
node scripts/test-motor-recovery-local.mjs
```

Se restauró el respaldo en un contenedor sin red, con roles y referencias
`auth.users` mínimas locales, sin credenciales. Se compararon las 16 tablas
de datos y el historial: 37 migraciones iniciales y 39 tras registrar ambas
compensaciones localmente. Se verificaron permisos, rechazo de publicación
en emergencia, rechazo de configuración abierta y de restablecimiento fuera
de secuencia, configuración cerrada y definiciones finales exactas. Esto no
reproduce la autenticación ni los servicios completos de Supabase.

El procedimiento histórico autorizado y ejecutado en staging fue:

1. Verificar proyecto exacto, historial, configuración y firmas, respaldar de
   nuevo y ejecutar las regresiones; usar la RPC administrativa de configuración
   para apagar el motor antes de la compensación, no modificarla directamente.
2. Aplicar exclusivamente `005` al proyecto indicado mediante `supabase db query
   --remote=stckxqupsgcaifpwpshv --file supabase/migrations/202612010005_emergency_publish_lockdown.sql`.
   Verificar rechazo de la RPC, permisos, datos y configuración. Registrar
   `005` como aplicada mediante `supabase migration repair --remote=stckxqupsgcaifpwpshv --status applied 202612010005` y verificar el historial. La aplicación SQL y el registro son dos operaciones: si el registro falla, detenerse y reconciliar el estado comprobado antes de continuar; no repetir ciegamente.
3. Una vez verificada la recuperación segura, aplicar exclusivamente `006`
   con `supabase db query --remote=stckxqupsgcaifpwpshv --file supabase/migrations/202612010006_restore_validated_publish_engine.sql` y registrar `202612010006` con el mismo comando `migration repair --status applied`. Verificar la definición, ACL, historial, datos y estado cerrado.
4. No usar `db push` para una prueba por etapas: podría aplicar ambas
   migraciones consecutivamente. No habilitar fuentes ni publicación real.
   Ante pérdida de datos, conservar el estado dañado, preparar otra base
   aislada y planificar una restauración selectiva con autorización separada;
   cambiar la función no recupera datos ni auditoría perdidos.

En el ciclo efectivo se comprobó en cada etapa el estado de 16 tablas, cinco
funciones y sus ACL, ocho roles y 13 pertenencias. El bloqueo rechazó una
solicitud con JWT real, mientras el diagnóstico y la lectura administrativa
continuaron disponibles. La definición restaurada coincide con la anterior;
el historial contiene ambas migraciones y el motor permanece MANUAL, apagado
y sin fuentes. Los 18 escenarios sintéticos posteriores se ejecutaron dentro
de transacciones revertidas con claims simulados; por separado, un JWT real
comprobó bloqueo por apagado e idempotencia. Esta última prueba agregó una
única decisión sintética bloqueada, conservada en auditoría, con `run_id`
`05e29820-a8c5-4fa0-b7fd-b89f85eabdf1`. No quedó helper temporal instalado.
Las pruebas no autorizan ni demuestran preparación de publicación en
producción. No se han respaldado identidades de Auth o secretos.

## Adaptadores administrativos C.1

La migración `202612010007` está registrada exclusivamente en staging y añadió
tres RPC administrativas sin alterar la RPC de publicación ni el evaluador.
Ante un incidente, mantener el motor en MANUAL, apagado y sin fuentes mediante
el mecanismo administrativo operativo; comprobar el estado efectivo y tomar
un respaldo. La recuperación de estos adaptadores requiere una migración
compensatoria nueva, revisada y autorizada, que revoque únicamente sus permisos
o restaure definiciones seguras sin borrar datos ni editar el historial anterior.
No repetir ni modificar `007`, no restaurar el dump sobre tablas existentes y
no utilizar el apagado SQL B.4 como sustituto de una restauración de datos.

La migración `202612010008_admin_revision_conflict.sql` se aplicó y registró en
staging con autorización expresa. Conserva los permisos y el cerrojo de `007`;
solo distingue un conflicto de revisión mediante `PT409`. Tres carreras HTTP
entre sesiones administrativas independientes produjeron un 200 y un 409 cada
una con el motor cerrado. Ante un incidente futuro, no repetir ni editar esta
migración: respaldar, preparar una compensación nueva y solicitar autorización.

Antes de instalar el motor se guardaron el esquema y los datos públicos en
`/Users/sebastianfloresfuentes/Library/Application Support/RadarRisas/Staging Backups/motor-BCiaMB/`.
El directorio tiene permisos `0700` y los archivos `0600`; están fuera del
repositorio. Contienen datos privados de staging y no deben compartirse ni
commitearse. Se verificaron tamaños, referencias a las tablas afectadas y
huellas SHA-256, pero **todavía no se ha restaurado este respaldo en otra base**.

Ante un incidente, la primera medida es que un administrador autorizado use
la RPC de configuración para fijar `MANUAL`, `enabled=false` y `{}` de fuentes.
La función comparte el cerrojo transaccional con las aprobaciones y el motor;
una vez confirmada la desactivación, verificar por lectura el estado y las
ejecuciones en curso. No borrar candidatas, eventos ni auditoría. Si fuera
necesario revocar capacidad técnica, deshabilitar el principal verificador y
revocar sus credenciales mediante los procedimientos administrativos.

Para una restauración de datos, preparar **otra base aislada**, cargar primero
el esquema y después los datos con herramientas PostgreSQL compatibles, revisar
las dependencias de `auth`, roles y extensiones, y comparar conteos y huellas
antes de decidir cualquier recuperación. No aplicar los dumps directamente sobre
tablas existentes ni usar `db push` contra producción. El respaldo de `public`
no incluye identidades de `auth`, roles globales ni configuración de servicios;
esos componentes requieren respaldo y recuperación separados. Si una migración
debe revertirse, definir y probar una migración compensatoria que preserve
registros y mantenga consistente el historial, en lugar de borrar tablas o
repetir una baseline.

Para contrastar la cohorte editorial con el respaldo previo sin revelar sus
datos, ejecutar `scripts/compare-staging-editorial-backup.mjs` con
`RADARRISAS_EXPECTED_SUPABASE_PROJECT=stckxqupsgcaifpwpshv` y la ruta privada
del archivo `public-data.sql`. El resultado contiene conteos, campos con
diferencias y una huella, no registros. La primera comparación coincidió en
178 candidatas y 15 campos; no abarca decisiones históricas fuera de esa
cohorte ni sustituye una restauración de prueba del respaldo.

La migración `202612010002_shared_informational_evaluator.sql` está aplicada
en staging, no en producción. Antes de instalar cualquier corrección futura,
verificar respaldo, configuración cerrada, historial y definición exacta de la
RPC. Para una recuperación futura, mantener `MANUAL` y `enabled=false`, y preparar una
migración compensatoria revisada que restaure la definición de la RPC previa
de `202612010001`; probarla primero en otra base aislada. No repetir la
migración completa `202612010001` (crea tablas y triggers existentes), no
eliminar registros ni alterar el historial sin un procedimiento validado. El
retroceso de esta migración aún no se ha ejecutado ni verificado en staging.

La instantánea previa a `202612010002` está bajo el directorio privado
`b2-before-RlKsLx`, junto al respaldo SQL de la RPC anterior. Se validó en
PostgreSQL local aislado que esa definición puede restaurarse y que la nueva
migración puede volver a instalarse. Esta prueba no restaura todo el proyecto,
ni sustituye una migración compensatoria e historial coordinado en staging.
Después de instalar `202612010002` se detectó una divergencia en el estado de
confirmación del día y mes originales. `202612010003` corrigió el caso y está
aplicada en staging; el motor permanece desactivado. La instantánea previa a
esta última migración se encuentra en `b2-before-ijQ7Ye`, incluyendo
`context-before.sql`; esa definición se restauró en PostgreSQL local y se
reaplicó la corrección, comprobando los permisos privados.

Para una recuperación efectiva y coherente del constructor en staging: (1)
mantener MANUAL, interruptor apagado y fuentes vacías y obtener un respaldo
nuevo; (2) crear una migración compensatoria con número nuevo que restaure la
definición verificada de `context-before.sql` sin borrar datos ni entradas del
historial; (3) probarla primero en una base aislada con las mismas migraciones
y comparar funciones, permisos, huellas y configuración; (4) solicitar
autorización para aplicarla al proyecto staging; y (5) si se requiere volver a
la versión corregida, usar otra migración incremental con número nuevo. No
ejecutar el respaldo directamente sobre staging ni reparar o borrar el
historial para fingir una reversión. No se ha aplicado esa compensación en
staging y requerirá autorización separada.

La migración `202612010004` está instalada únicamente en staging. Su respaldo
previo `b2-before-Npih5q` contiene tanto `context-before.sql` como
`evaluator-before.sql` y sus permisos en la instantánea. Ambas definiciones se
restauraron y la migración se reaplicó en PostgreSQL local aislado. Para una
reversión real, usar el procedimiento de migración compensatoria versionada
descrito arriba, incluyendo ambas funciones; no borrar la entrada de historial.
Esa compensación no se ha aplicado en staging y requiere autorización aparte.
