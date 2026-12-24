# Procedimiento exacto del ensayo definitivo — lunes 21-12-2026

Estado: PROCEDIMIENTO PREPARADO, NO EJECUTADO. Lo ejecuta el propietario, desde su terminal, con autorización independiente para el respaldo. Nada de esto crea evidencia por sí solo:
P4 y P5 existirán únicamente si el ensayo y el respaldo se ejecutan de verdad y terminan sin fallos.
Etiquetas: [C] comprobado en esta sesión; [I] inferido, a confirmar.

## 0. Congelar el commit (obligatorio)
- Commit de trabajo: el HEAD de `local/integracion-con-main` que apruebes (el último commit local que apruebes; no es válido ninguno anterior a la corrección de pruebas `922eb5e`). **El mismo hash debe usarse el 21-12 y el 22-12**: `prod-phase.sh` exige HEAD igual al hash indicado, árbol limpio y la autorización lleva sus 7 primeros caracteres. No hagas commits entre el ensayo y la ventana.
- `production-migrations.json` no cambia en todo el proceso (no declara nada como aplicado hasta Q1 y tu decisión).
```bash
cd ~/RadarRisas-work/integracion-con-main
git status --short            # debe estar vacío
git rev-parse HEAD            # anota el hash; HASH=<ese hash>
shasum -a 256 -c supabase/drafts/production-application/prod-sha256.txt   # 23 líneas OK
node scripts/check-production-promotion.mjs | sed -n 1,12p               # P1,P2(55),P3,P6 OK; P4,P5 FALTA; BLOQUEADA
npm ci --prefer-offline && npm test | grep -E '^ℹ (pass|fail)'          # 673 / 0
docker info >/dev/null && docker image inspect public.ecr.aws/supabase/postgres:17.12.0.000 >/dev/null && echo imagen-local-ok
security find-generic-password -s radarrisas-prod-db >/dev/null 2>&1 && echo llavero-ok   # solo comprueba que existe; no imprime nada
gh auth status 2>&1 | head -2 ; gh run list --status in_progress --json databaseId -q length   # 0
```
Variables de la sesión (en la misma terminal):
```bash
export P0_PROD_BRANCH=local/integracion-con-main
export PROD_POOLER_HOST=aws-1-us-west-2.pooler.supabase.com
HASH=$(git rev-parse HEAD); P=supabase/drafts/production-application
```
Si `llavero-ok` no aparece, detente: el procedimiento lee la credencial del servicio `radarrisas-prod-db`; no la crees ni la cambies sin decidirlo aparte.

## 1. Horario recomendado (Santiago = UTC−3 en diciembre; los minutos son iguales en UTC)
Tomar el respaldo **y** el preflight entre los minutos :21 y :37 (o :47–:59) de una hora, para evitar los ciclos comerciales (:13 y, cada 3 h, :41). Si aparece «Producción cambió durante el volcado», espera a que termine la ejecución en curso y repite fuera de :10–:20 y :38–:46.
Sugerido: 21-12 a las 10:21 (≈ 35 min en total). No hace falta coordinar con el 22-12; sí conviene que el ensayo no se haga a menos de 1 h de otra operación remota.

## 2. Pasos, tiempos estimados, resultados y abortos
| # | Qué | Comando | Tiempo | Resultado esperado | Aborto |
|---|---|---|---|---|---|
| 1 | Línea base de producción (solo lectura, `BEGIN READ ONLY`) | `bash $P/prod-phase.sh preflight $HASH` | 1 min | `estado\|P0\|migraciones=6\|...\|motor=absent`, `preflight\|ok` | estado ≠ P0, motor ≠ `absent`, error de TLS/CA |
| 2 | **Respaldo fresco** (requiere tu autorización independiente) | `bash $P/prod-phase.sh backup $HASH` | 2–5 min | `respaldo\|ok\|$HOME/RadarRisas-backups/production/prod-copy-<UTC>` con `production.dump`, `roles.sql`, `cron-jobs.txt`, `preflight.txt`, `production.sha256`, `backup-evidence.json` | «Producción cambió durante el volcado»; roles con contraseñas (`includesRolePasswords:true`) |
| 3 | Integridad del respaldo | `BK=<carpeta del paso 2>; (cd $BK && shasum -a 256 -c production.sha256); stat -f %Lp $BK` | 10 s | 4 × OK y modo `700` | cualquier diferencia |
| 4 | **Ensayo definitivo aislado** (restaura el respaldo en contenedores `--network none` y recorre toda la cadena) | `EVIDENCE_OUT=$HOME/RadarRisas-backups/production/rehearsal-$(date -u +%Y%m%dT%H%MZ).json node scripts/test-prod-apply-local.mjs $BK` | 4–7 min | `RESULTADO: N correctas, 0 fallos` (hoy 128/0 con la copia del 19-12) y se escribe el JSON `rehearsal` | cualquier `FALLO\|`; no se escribe evidencia |
| 5 | Sin residuos | `docker ps -a --format '{{.Names}}' \| grep -E 'prodtest\|sim' ; git status --short` | 10 s | vacío y árbol limpio | contenedores sin red restantes (`docker rm -f <nombre>`: solo los `prodtest-*`) |
| 6 | Evidencia P4/P5 (solo si 2–5 salieron limpios) | ver §3 | 5 min | `check-production-promotion.mjs`: P1–P6 OK, Q1/Q2 FALTA | alguna compuerta distinta de OK |

Aislamiento: el script crea los contenedores con `--network none` y `prod-phase.sh` en modo local verifica `NetworkMode=none` antes de cada fase; ninguna conexión externa se usa entre los pasos 4 y 5. Si quieres una barrera adicional, desactiva la red del equipo mientras dura el paso 4 (la imagen ya está local).
Qué cubre (mismo código que dio 128/0 el 20-12): restauración del respaldo con huellas idénticas; P0 base; consolidada; archivado y cambio del cron `5 * * * *` → `*/15` (regla 119/121 min); cerrojo en MANUAL|false|{}; D5-sync (identidad, concurrencia, URL heredada); **202612200003** (H0–H12, H10b–H10h: administrador conserva la RPC administrativa con PT409, anónima/no administradora/automatización/verificador/service_role sin la RPC directa, cerrojo, archivado y motor sin cambios); permisos y RLS (anon sin RPC `radarrisas_*`); integridad editorial (huellas); reversiones en orden inverso; rechazos por HEAD, rama, árbol, manifiesto, respaldo caducado, ventana, autorización y flujos en curso; delta-export/delta-verify; archive-evidence; recuperación por restauración del volcado previo.

## 2b. Comprobaciones del entorno hechas el 20-12 [C] y garantías del procedimiento
- Docker 27.4.0 disponible; imágenes locales `public.ecr.aws/supabase/postgres:17.12.0.000` y `postgres:17-alpine` presentes (el ensayo no descarga nada).
- Llavero: existe el elemento `radarrisas-prod-db` (se comprobó solo su existencia, sin `-w`, sin imprimir la credencial). `prod-phase.sh` lo lee en memoria y nunca lo escribe en pantalla, archivos ni argumentos de proceso.
- Respaldo con integridad verificable: `production.sha256` + `backup-evidence.json` (huellas por tabla) y comprobación estricta de igualdad con producción en el momento del volcado.
- Restauración y pruebas sin red: contenedores `--network none`; las fases locales verifican `NetworkMode=none` antes de ejecutarse.
- Evidencias solo con todo correcto: `EVIDENCE_OUT` se escribe únicamente con 0 fallos; un fallo deja el archivo sin crear (probado el 20-12: la ejecución con 1 fallo no escribió evidencia).
- Aborto ante desviaciones: HEAD distinto, árbol sucio, manifiesto ≠ 23/23, huellas distintas, ejecuciones de GitHub en curso, minuto fuera de ventana, estado ≠ esperado.

### Salidas esperadas (resumen)
`preflight`: `estado|P0|migraciones=6|…|motor=absent` y `preflight|ok`. `backup`: `respaldo|ok|<carpeta>`. Integridad: 4 líneas `OK`, modo `700`. Ensayo: `RESULTADO: 128 correctas, 0 fallos`, exit 0, evidencia escrita. Residuos: ninguno.

### Q1 no es un requisito previo
Q1 (postcheck) **solo existe después** de aplicar las migraciones el 22-12; no se pide ni se genera el 21-12. El 21-12 solo producen P4 (ensayo) y P5 (respaldo). Detalle en `ciclo-evidencias-y-congelacion.md`.

## 3. Evidencias (solo reales)
`prod-phase.sh` exige el árbol **limpio, incluidos archivos sin versionar**, y `supabase/production-evidence/` no está en `.gitignore`: por eso **no copies las evidencias al
worktree antes de la ventana** (el HEAD de la ventana debe seguir siendo `$HASH`). Guarda los archivos fuera del repositorio y valida el control en un clon desechable; el commit de la evidencia
(decisión tuya) se hace **después** de la ventana. El control solo exige que el commit registrado en las evidencias sea antecesor del HEAD, así que un commit posterior no las invalida.
```bash
EVD=$HOME/RadarRisas-backups/production/evidencia-21-12; mkdir -p $EVD && chmod 700 $EVD
cp "$BK/backup-evidence.json" $EVD/backup.json            # kind=backup     (P5, 72 h; operativa ≤ 1 h por fase)
cp $HOME/RadarRisas-backups/production/rehearsal-<…>.json $EVD/rehearsal.json   # kind=rehearsal (P4, 168 h)
V=$(mktemp -d) && git clone -q . $V && mkdir -p $V/supabase/production-evidence && cp $EVD/*.json $V/supabase/production-evidence/
(cd $V && python3 - <<'PY'
import hashlib,json
d='supabase/production-evidence/'
a=[{'kind':k,'file':f,'sha256':hashlib.sha256(open(d+f,'rb').read()).hexdigest()} for k,f in {'rehearsal':'rehearsal.json','backup':'backup.json'}.items()]
json.dump({'schema':1,'artifacts':a},open(d+'index.json','w'),indent=1)
PY
node scripts/check-production-promotion.mjs | sed -n 1,16p)     # P1–P6 OK; Q1/Q2 FALTA; BLOQUEADA (falta el postcheck)
rm -rf $V
```
Vigencias (política `maxAgeHours`): P4 168 h → vence el 28-12 si se genera el 21-12; P5 72 h; Q1 72 h; Q2 168 h (contada desde la generación de la evidencia). Un solo byte cambiado en migraciones, scripts, política o manifiesto invalida P4/Q1/Q2/P6.
El respaldo del 21-12 sirve de P5 y de base del ensayo, pero **no** sirve para migrar el 22-12 (límite operativo de 1 h por fase; se toma uno nuevo por fase, ver `ventana-produccion-22-12.md`).
No se genera Q1 ni Q2 el 21-12: requieren operaciones reales de producción.

## 4. Recuperación y límites
- Restaurar producción desde un respaldo **pierde todo lo escrito después de él** (candidatas, observaciones comerciales, archivados, cambios de Auth). Antes de cualquier restauración, si la base responde, ejecuta `bash $P/prod-phase.sh delta-export $HASH` (solo lectura: SQL de lo escrito tras el respaldo + 5 huellas esperadas) y, tras restaurar y aplicar el delta, `delta-verify`; solo con `recuperacion|COMPLETA` se reanudan las escrituras.
- El volcado no incluye contraseñas de roles ni la configuración de Auth (JWT, proveedores, plantillas); `auth.users` sí queda en el volcado (con hashes): mantén la carpeta en `0700`, fuera del repositorio y del correo, y cífrala `.p7m` si la guardas. La restauración real se hace en un proyecto limpio y Auth se reconfigura a mano.
- Las carpetas y reconstrucciones sintéticas del 19-12 y los respaldos anteriores quedan como histórico; ninguno vale para migrar (ver inventario en el informe).
- Puntos de aborto generales: cualquier `FALLO|`, `HEAD no es el commit esperado`, `El worktree tiene cambios sin confirmar`, huellas distintas, estado `INCONSISTENT`, incidente OAuth con indicios de compromiso.
