# Corrección compensatoria de artista y espectáculo (solo staging)

**Estado:** desarrollada y probada en una base desechable con datos sintéticos. **No autorizada** para ejecutarse contra
staging ni producción. Aplicarla exige autorización expresa del propietario, que la ejecuta él mismo (ver `AGENTS.md`).

## Para qué existe
Las RPC de ingesta (`radarrisas_ingest_*`) devuelven `existing_candidate` cuando la identidad ya existe y **nunca
actualizan** `comedian` ni `show`. Tras ampliar `data/comedians.json`, las candidatas ya creadas conservan los campos
vacíos. Este script calcula, con datos ya capturados, qué filas pueden corregirse con seguridad y emite SQL controlado.

## Alcance cerrado
- Solo `comedian` y `show` (y `updated_at`). Nunca precios, fechas, recintos, enlaces, notas ni estado de publicación.
- Una lista cerrada de IDs (UUID) entregada por el propietario; una fila fuera de la lista se rechaza.
- Solo filas `pending`, sin `published_event_id`, con artista vacío y espectáculo vacío (o ya igual al objetivo).
- No publica ni aprueba nada. `editorial_notes` no se toca: se conservan alertas de duplicado, historial y conflictos.

## Cuándo una fila es corregible
Todas las condiciones, o queda **bloqueada** (con motivo) o **no reproducible**:
1. Existe en los datos capturados una función con la misma URL normalizada, fecha y hora → si no, `no_reproducible`.
2. El `source_record_id` de la fila es igual al ID de origen de esa entrada (una URL compartida entre fuentes no prueba identidad).
3. Recinto y comuna de la fila coinciden con los de la entrada (si derivaron, se bloquea: no se corrige el recinto aquí).
4. La entrada no tiene observaciones (`issues`) y el título original que guardó la fila es el mismo que publica hoy la fuente.
5. La identificación del artista es `confirmed` por `catalogue_alias` y sus nombres igualan el artista propuesto.
6. El espectáculo es el genérico «Stand-up comedy» o un título que la propia fuente publicó con procedencia.
7. Dos filas de una misma función no pueden recibir artistas distintos.

## Uso (todo local; nada se conecta a una base)
```bash
# 1) SQL de SOLO LECTURA para exportar el respaldo/instantánea (lo ejecuta el propietario)
node scripts/compensate-comedian-show-staging.mjs --scope ids.json --print-snapshot-sql
# 2) Dry-run (por defecto): informe antes/después por registro, sin escribir nada
node scripts/compensate-comedian-show-staging.mjs --scope ids.json --snapshot snapshot.json --normalized normalized-candidates.json --catalogue data/comedians.json
# 3) Emitir SQL (sigue sin ejecutar nada); termina en ROLLBACK salvo --commit-sql
node scripts/compensate-comedian-show-staging.mjs ... --out-dir <carpeta 0700 fuera de git> --emit-sql
# 4) Verificación independiente del generador, ANTES de ejecutar cualquier SQL
node scripts/compensate-comedian-show-staging.mjs --check-sql <carpeta>/aplicar.sql --plan <carpeta>/plan.json
```

## Protección contra producción en capas (no depende solo del generador)
1. **Generador/CLI:** rechaza el ref de producción y cualquier ref distinto de staging (`--project-ref`).
2. **Verificador independiente (`--check-sql`):** revisa el archivo ya emitido: sin ref de producción, declara staging, transacción
   explícita, timeouts, preflight, bloqueo de filas, sello de concurrencia, un único `UPDATE` que solo toca `comedian`/`show`/`updated_at`,
   sin sentencias ajenas, IDs iguales a los del plan, hash igual al registrado en `plan.json` y cierre `ROLLBACK`/`COMMIT`. Sale con código 3 si algo falla.
3. **Preflight dentro del SQL:** si el destino no contiene exactamente las filas esperadas, aborta antes de escribir. Un entorno distinto
   (p. ej. producción) no contiene esas filas ni sus sellos.
4. **Sello de concurrencia por fila** (md5 de campos clave incluido `updated_at`): cualquier diferencia respecto a la instantánea aborta todo.

Límite reconocido: ningún SQL puede identificar por sí mismo el proyecto de Supabase. La capa 3 es una huella de datos, no una identidad
de proyecto; por eso el procedimiento exige además que el propietario confirme el proyecto en el cliente antes de ejecutar.

## Paquete de ejecución (staging)
`scripts/build-compensation-package-staging.mjs` genera, sin conectarse a nada, una carpeta 0700 con: prevalidación de solo lectura, respaldo
actualizado de solo lectura, ensayo (se aborta a propósito con un mensaje `ENSAYO OK: n de n …`), aplicación con COMMIT, reversión con COMMIT,
verificación posterior de solo lectura, respaldo original completo, plan, instrucciones (`LEEME.md`) y `SHA256SUMS.txt` (verificable con
`shasum -a 256 -c`). Se niega a generar el paquete si el plan difiere de las cifras autorizadas (`--expect corregible=38,…`) o si la carpeta
de salida no está vacía. Las consultas de lectura devuelven una sola tabla de comprobaciones (`OK` / `DETENER` / `INFO`).

Protecciones añadidas al SQL de escritura: (a) **marca de staging** — aborta si falta la migración `202612010001` (presente en staging, ausente
en producción); (b) **invariante de columnas ajenas** — dentro de la transacción compara una huella de todas las columnas salvo
`comedian`, `show` y `updated_at`, de modo que cualquier efecto de un trigger sobre la propia tabla aborta y revierte todo; (c) los triggers
de `event_candidates` (`event_candidates_guard_legacy_url`, `radarrisas_b3_guard_candidate_approval`) son `BEFORE` y solo se disparan al
actualizar columnas distintas de las tres autorizadas; la prevalidación vigila su nombre, estado y huella.

## Garantías del SQL
Una transacción con `lock_timeout` y `statement_timeout`; `SELECT … FOR UPDATE` por fila; comparación-y-cambio con el sello; si cualquier
fila no actualiza exactamente 1 fila se revierte **todo**; las filas que ya tienen el valor objetivo se omiten (idempotente). `revertir.sql`
restaura artista, espectáculo y `updated_at` originales solo si la fila sigue en el estado corregido y sus notas no cambiaron.

## Prueba en base desechable (Docker, sin red, datos sintéticos)
```bash
node scripts/verify-compensation-disposable-db.mjs --report <ruta>/resultado.json
```
Levanta `postgres:17-alpine` local con `--network none --pull=never`, sin puertos ni volúmenes, y lo destruye al terminar. Cubre ensayo con
ROLLBACK, aplicación, idempotencia, reversión (y su protección), preflight, cuatro escenarios de concurrencia, fallo inyectado a mitad de
camino, sesión terminada a la fuerza y `statement_timeout`. `MUTANTE=sin_sello` quita el sello a propósito: las pruebas de concurrencia deben fallar.
No forma parte de `npm test` porque depende de Docker.

## Fuera de alcance / no autorizado
Escrituras en staging o producción, integración, push, despliegue, renovación de fuentes, Fases 1 y 2. El motor permanece MANUAL|false|{}.
