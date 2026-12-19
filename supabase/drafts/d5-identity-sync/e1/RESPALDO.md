# Respaldo completo de staging antes de E1 — instrucciones para el propietario
Staging `stckxqupsgcaifpwpshv` únicamente. Lo ejecuta el propietario (lee la contraseña del Llavero; Claude no la lee ni la ve). Solo lectura sobre staging; escribe únicamente en `~/RadarRisas-backups/staging/` (0700).

## Verificación previa de compatibilidad (hecha por Claude el 16-12, solo lectura, sin Llavero)
`d5-activation-check.sh before` exige: `read_only|on`, `engine|MANUAL|false|{}`, `allowlist|0`, `hold013|false`, B.3 `…:O,…:O`, RPC administrativas denegadas a anon y `dup_source_id|0`. Se evaluaron las mismas consultas contra staging y **las ocho coinciden hoy** (tras R3b y con D5 activo): motor MANUAL/off/sin fuentes, allowlist 0, hold013 false, B.3 intacta, `dup_source_id|0`, `admin_rpc_anon|…|false` (×2). No depende de expectativas antiguas: la edición del 15-12 (`hold013|false`) está vigente (`d5-activation-check.sh.orig-20261215` conserva la anterior). Su comparación posterior solo mira tablas y campos editoriales (no columnas de identidad), por lo que sirve también antes y después de la sincronización.
Observaciones: (1) el mensaje final «Listo para el despacho» es un texto antiguo de D5: no implica despachar nada. (2) El volcado cubre `public, private, auth, supabase_migrations` (~17 MB de base): **no** incluye roles globales ni servicios gestionados (Storage, etc.); es un respaldo lógico completo de los esquemas relevantes, no de toda la plataforma. (3) Si algún proceso escribe en staging entre el volcado y la huella (la huella se toma justo después), la comparación fallará por una causa benigna: repetir sin procesos en curso.

## Antes de ejecutar
1. Confirmar que no hay despachos ni ciclos de staging en curso (GitHub Actions) y que Docker está activo.
2. Terminal en el equipo del propietario, sin pegar la contraseña en ningún sitio:
```bash
bash ~/RadarRisas-backups/staging/d5-scripts/d5-activation-check.sh before
```
## Resultado esperado
- Aparecen `[1/3] Respaldo completo de staging (0700, sha256)`, `[2/3] Restauración aislada sin red y comparación de huella`, `Restauración idéntica en tablas y campos editoriales`, `[3/3] Estado previo` y `Listo para el despacho. Evidencia: <DIR>` (texto histórico).
- Sale con código 0 y se actualiza `~/RadarRisas-backups/staging/d5-scripts/last-activation-before`. En `<DIR>` (`d5-activation-before-<fecha>`): `staging-before-d5.dump`, `.sha256`, `fingerprint-before.txt`, `fingerprint-restored.txt`, `restore-diff.txt` (vacío), `restore.log`, `state.txt`.
- Si imprime `AVISO: la restauración difiere` o falla una comprobación inicial, NO continuar con E1: informar a Claude.
## Después (sin contraseña)
```bash
D=$(cat ~/RadarRisas-backups/staging/d5-scripts/last-activation-before); ls -l "$D"; (cd "$D" && shasum -a 256 -c staging-before-d5.dump.sha256); wc -c "$D/restore-diff.txt"; grep -c '^table|' "$D/fingerprint-before.txt"
```
Debe verificar el sha256 con `OK`, `restore-diff.txt` con 0 bytes y registrar el número de tablas. Después avisar a Claude para repetir el preflight inmediatamente antes de pedir la autorización de E1.
