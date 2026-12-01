# Recuperación del motor en staging

Proyecto permitido: `stckxqupsgcaifpwpshv`. Este procedimiento no autoriza
operaciones en producción.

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

La migración local `202612010002_shared_informational_evaluator.sql` aún no
ha sido aplicada a staging. Antes de aplicarla en un futuro, verificar respaldo
y configuración cerrada, historial y definición exacta de la RPC. Para una
recuperación futura, mantener `MANUAL` y `enabled=false`, y preparar una
migración compensatoria revisada que restaure la definición de la RPC previa
de `202612010001`; probarla primero en otra base aislada. No repetir la
migración completa `202612010001` (crea tablas y triggers existentes), no
eliminar registros ni alterar el historial sin un procedimiento validado. El
retroceso de esta migración aún no se ha ejecutado ni verificado en staging.
