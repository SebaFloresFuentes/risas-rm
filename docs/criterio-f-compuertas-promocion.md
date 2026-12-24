# Criterio (f): compuertas de promoción y de lanzamiento (implementación local)

Implementa el criterio (f) del ROADMAP §5.1 en `scripts/check-production-promotion.mjs` + `scripts/lib/promotion-gates.mjs` +
`supabase/production-promotion-gates.json`. **No hay evidencia productiva en el repositorio** (`supabase/production-evidence/` no existe) y
**ninguna migración se declara aplicada**: `production-migrations.json` no se tocó. Sin red: solo lee archivos y ejecuta `git merge-base` local.

## 1. Qué decide el control hoy [C]
```
Promoción a producción: BLOQUEADA     ← análisis estático + compuertas PREVIAS
Lanzamiento: BLOQUEADO                ← además, compuertas POSTERIORES
```
Con `--require-launch` el código de salida refleja el lanzamiento; sin la opción, la promoción (comportamiento anterior). `--migration-set-hash`
imprime el hash de contenido del conjunto de migraciones (lo usa el envoltorio para sellar la evidencia).

## 2. Tres hitos, sin dependencias circulares
| Hito | Qué es | Exige |
|---|---|---|
| **Aplicación de migraciones** | las cinco versiones en producción, por fases | solo condiciones **previas** (P1–P5). No exige nada posterior |
| **Promoción a producción** | despliegue del código de la rama | P1–P5 **y** el análisis estático contra el conjunto efectivo (ver §4) |
| **Lanzamiento** | aprobación pública | todo lo anterior **y** Q1 (postcheck real) y Q2 (archivado real) |

Se puede aplicar la base de datos sin postcheck previo y verificar después; lo que no se puede es promover el código ni lanzar sin la evidencia correspondiente.
**Nota sobre la promoción:** el análisis estático solo reconoce como existentes en producción las migraciones respaldadas por un postcheck real (Q1); por eso
en la práctica la promoción del código también espera a Q1, que es solo de base de datos y no requiere haber promovido el código. Es una consecuencia
deliberada: no se promueve código que dependa de objetos cuya existencia en producción no se ha verificado.

## 3. Compuertas
**Previas (P):** P1 identidad inequívoca del proyecto (`jfvvawackvodlvhrcndl` en la política y en el manifiesto; la referencia de staging está
prohibida); P2 inventario de migraciones reproducible; P3 conjunto de migraciones y procedimiento hasheables; P4 ensayo local vigente vinculado a este
conjunto y a esta versión del procedimiento; P5 respaldo registrado (de producción, ≤ vigencia, sin contraseñas de roles, directorio 0700, con huellas de contenido).

**Posteriores (Q):** Q1 postcheck productivo real favorable; Q2 ejecución real del archivado observada (criterio e).

### Inventario reproducible (resuelve «52 frente a 54») [C]
El control enumera `supabase/migrations/` y exige que **cada archivo pertenezca a exactamente una clase**; cualquier archivo sin clase, en dos clases o
clasificado pero inexistente bloquea (P2):

| Clase | Cuántas | Cómo se obtiene |
|---|---|---|
| aplicadas en producción (manifiesto) | 6 | `production-migrations.json › applied` |
| individuales pendientes | 4 | `production-promotion-gates.json › individual` (190001, 200001, 200002, 200003) |
| absorbidas por la consolidada | 45 | marcadores `-- ===== <archivo> =====` de la propia consolidada |
| · de ellas netas / omitidas | 39 / 6 | las omitidas llevan «omitida (…)» en el marcador |
| **total en el directorio** | **55** | 6 + 4 + 45 |
| borrador fuera del directorio | 0 | 202612200003 se incorporó a `supabase/migrations/` (sin declararla aplicada en producción) |

La cifra de 52 no sale de este árbol (54 − 2): la enumeración reproducible es la de arriba y el control la imprime.

### Ejecutadas individualmente frente a absorbidas
El registro de producción debe tener **exactamente** `{6 aplicadas} ∪ {202612080001} ∪ {190001, 200001, 200002, 200003}`. Si en el postcheck aparece una
versión absorbida registrada por separado, o falta alguna esperada, o hay una no prevista, Q1 falla: nunca se declara como ejecutada una absorbida. Las 6
omitidas tampoco entran en el conjunto efectivo (no se ejecutó nada con ellas).

## 4. Vinculación de la evidencia (sin hash de commit circular)
Un commit no puede conocer su propio hash antes de existir, así que la evidencia **no** se ata al commit que la contiene. Se ata a **contenido**:
- `migrationSetSha256` = SHA-256 de las líneas ordenadas `consolidada|…`, `individual|<versión>|<sha del archivo>`, `reversion|…` y `absorbida|<archivo>|neta/omitida`.
  Cambiar un byte de cualquiera de esos archivos invalida toda la evidencia.
- `procedureManifestSha256` (solo el ensayo) = SHA-256 de `prod-sha256.txt`, que a su vez lista el envoltorio, el control y esta política.
- `commit` (postcheck y archivado) se registra como informativo y debe ser **antecesor o igual de HEAD** (`git merge-base --is-ancestor`): la evidencia
  sigue válida tras añadirla al repositorio en un commit posterior (prueba incluida).
- Conjunto efectivo para el análisis estático: `applied` del manifiesto + (solo si Q1 es válido) las 3 individuales y las 39 absorbidas netas.

## 5. Validación de cada artefacto
Índice `supabase/production-evidence/index.json` → una entrada única por tipo (`rehearsal`, `backup`, `postcheck`, `archive`) con ruta **dentro** del
directorio (sin `..`, sin enlaces simbólicos) y SHA-256 igual al del archivo. Se rechaza: sin índice, entradas duplicadas/incompletas, archivo ausente o alterado,
proyecto distinto del productivo, **cualquier mención de la referencia de staging**, `modo` distinto de `produccion` (un postcheck/archivado/respaldo local
no vale), conjunto o procedimiento de otra versión, commit no antecesor, fecha inválida, futura (> 5 min) o vencida (vigencias en la política: ensayo
168 h, respaldo 72 h, postcheck 72 h, archivado 168 h).
- **Ensayo (P4):** restauración local, ≥ 80 comprobaciones correctas y 0 fallidas.
- **Respaldo (P5):** lo escribe el propio envoltorio (`backup-evidence.json`).
- **Postcheck (Q1):** texto del envoltorio (cabecera `evidencia|…`, `postcheck_ok|true`, `catalogue_ok|true`, `catalogue_parity|true`, motor `MANUAL|false|{}`,
  sin comprobaciones fallidas, registro exacto de versiones).
- **Archivado (Q2):** texto de la fase de solo lectura `archive-evidence`. Exige un Q1 válido y un evento archivado **por el job nuevo**: job `*/15`, activo,
  comando `radarrisas_archive_finished_v1`; el instante de archivado debe estar entre el umbral (inicio + 120 min, America/Santiago) y 20 min después,
  ser posterior al postcheck y coincidir con una ejecución exitosa del job. El job heredado (00:05 del día siguiente) queda fuera de esa ventana.

## 5b. Vigencia de la evidencia frente a vigencia operativa del respaldo
Son dos relojes distintos y ninguno sustituye al otro:
| | Qué protege | Plazo | Dónde se aplica |
|---|---|---|---|
| **Vigencia de la evidencia** (política) | que lo que el control ve sea reciente y trazable: ensayo 168 h, respaldo documental 72 h, postcheck 72 h, archivado 168 h | horas desde la fecha de la propia evidencia | el control (`check-production-promotion.mjs`), al evaluar promoción y lanzamiento |
| **Vigencia operativa del respaldo** | que, al migrar, no se pierdan escrituras posteriores al respaldo | **máximo 1 hora** desde su creación, más igualdad de las 8 huellas de contenido **tras tomar los bloqueos**, dentro de la transacción | el envoltorio, en **cada** fase que modifica (`apply-*`, reversión) |
Que el registro del respaldo siga «vigente» 72 h para el control **no** autoriza a migrar con él: cada fase exige un respaldo de ≤ 1 h y huellas idénticas
en ese instante; si no, aborta. A la inversa, un respaldo operativamente válido no basta si su evidencia está vencida o alterada.

**Invalidación por cambio relevante, sin importar la antigüedad:** la evidencia se ata por contenido (§4). Cambiar un byte de la consolidada, de una individual, de
una reversión, del envoltorio, del control o de la política invalida P4/Q1/Q2 y además P6 (manifiesto) hasta regenerar el manifiesto y repetir el ensayo; una
evidencia de 5 minutos de antigüedad deja de valer si el conjunto cambió (probado para consolidada, individual, reversión, control y manifiesto sin regenerar).

## 5c. Contenido permitido de la evidencia
Cada artefacto se rechaza (sin citar su contenido) si supera 1 MiB o contiene: JWT, hashes de contraseña (bcrypt/argon2/pbkdf2, `encrypted_password`),
claves privadas o certificados, cadenas de conexión con credenciales, claves de API, correos electrónicos (datos personales), marcas de volcado
(`PGDMP`, `COPY … FROM stdin`, `INSERT INTO`, `CREATE TABLE`) o binarios. Las evidencias solo llevan recuentos, huellas, versiones, nombres de
funciones/jobs, identificadores de eventos y fechas.

## 5d. Postcheck Q1 antes de promover; Q2 para lanzar; criterio (e)
- **Promoción** = análisis estático ∧ P1–P6 ∧ **Q1** (no se promueve código cuyos objetos no se verificó que existan en producción).
- **Lanzamiento** = promoción ∧ **Q2**.
- **Una ejecución exitosa del cron sin eventos elegibles no satisface (e):** Q2 exige un evento real que alcanzó el umbral (inicio + 120 min, America/Santiago),
  fue archivado **por el job nuevo** (`*/15`, comando `radarrisas_archive_finished_v1`) dentro de 20 min del umbral, después del postcheck y con una ejecución
  exitosa coincidente. Probado: sin eventos archivados, archivado fuera de ciclo o evento antiguo → Q2 falla.

## 6. Cómo se produce la evidencia real (todo lo hace el propietario tras ejecutar; nada se fabrica aquí)
1. Ensayo: `EVIDENCE_OUT=<ruta> node scripts/test-prod-apply-local.mjs` escribe el JSON `rehearsal` solo si hay 0 fallos.
2. Respaldo: la fase `backup` deja `backup-evidence.json` junto al volcado.
3. Tras aplicar: fase `postcheck` (texto con cabecera) y, tras observar el archivado, fase `archive-evidence` (solo lectura).
4. El propietario copia los archivos a `supabase/production-evidence/`, escribe `index.json` con sus SHA-256 y los confirma (commit con su autorización).

## 7. Límites honestos
- La evidencia sigue siendo producida por el operador: el control comprueba integridad, vínculo, vigencia, formato y consistencia interna, **no** autentica que el
  texto provenga de producción. La barrera real es que el propietario ejecute las fases y revise el resultado. Un SHA-256 es una comprobación de integridad, no de veracidad.
- Quien pueda modificar a la vez el artefacto y `index.json` y el control mismo puede falsificarla; por eso el control y la política están dentro del manifiesto
  del procedimiento y la revisión del commit es del propietario.
- La zona horaria usa `Intl` (`America/Santiago`); las pruebas cubren verano e invierno.

## 8. Plan ordenado de la siguiente etapa (cada paso exige autorización propia del propietario; fecha tentativa de lanzamiento: 30-12-2026, condicionada)
1. **Congelar el procedimiento.** Con el commit local aprobado, regenerar `prod-sha256.txt` si algo cambió. Cualquier cambio posterior repite el ensayo.
2. **Ensayo definitivo** (local, sin red): `EVIDENCE_OUT=<ruta> node scripts/test-prod-apply-local.mjs` sobre una restauración fresca del respaldo de producción. Escribe el JSON solo con 0 fallos; el propietario lo copia a `supabase/production-evidence/` con su `index.json` (SHA-256) y lo confirma en un commit autorizado. Cumple P4 (168 h).
3. **Respaldo definitivo**: fase `backup` (0700, fuera del repositorio) → `backup-evidence.json` (P5, 72 h). Para migrar rige además el límite operativo de **1 h** por fase.
4. **Fases productivas, una autorización por fase** (`si-autorizado-por-el-propietario:<fase>:<hash7>`): `apply-consolidada` → `apply-archivado` → `apply-cerrojo` → `apply-d5sync` → `apply-revocacion`. Cada una exige el respaldo de ≤ 1 h y la comprobación de huellas tras los bloqueos. Debe quedar terminada antes de ≈ 22:30 del 29-12 para que el evento del 29-12 21:00 (umbral 23:00) lo archive el job nuevo, o antes de las 20:30 del 30-12 + 120 min para el evento del 30-12; no se adelanta solo para observar el del 22-12.
5. **Q1**: fase `postcheck` (cabecera de evidencia + paridad de catálogo) → `postcheck.txt`; copiar al directorio de evidencia (72 h). Las diferencias del catálogo gestionado las aprueba el propietario una por una.
6. **Actualizar `production-migrations.json`** con las versiones realmente aplicadas, citando Q1 (modificación hoy NO autorizada).
7. **Promover el código** (PR, merge, despliegue) solo con `Promoción a producción: COMPATIBLE`.
8. **Q2**: tras observar el archivado real por el job nuevo, fase `archive-evidence` → evidencia de 168 h.
9. **Aprobar el lanzamiento** solo con `Lanzamiento: APROBADO` (`--require-launch` con salida 0).
Si en cualquier paso falta evidencia o está vencida/alterada, el control lo bloquea; no se improvisa.
