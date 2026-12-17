# Informe 5 — Requisitos: respaldo restaurable de producción y ensayo de Cloudflare

Solo diagnóstico; no se ejecutó ningún respaldo ni se tocó Cloudflare, GitHub o Supabase.

## A. Respaldo restaurable (`docs/respaldo-puntual-etapa-e.md`)
Disponible [C]: `cert.pem` y `key.pem` en `production/selfbackup/keys/`, elementos de llavero `radarrisas-prod-db` y `radarrisas-backup-key` (existencia, sin leer valores), CA de Supabase, Docker activo con `postgres:17-alpine`, scripts `scripts/backup/*` (probados en local con `test-local.sh` según documentación previa), 45 GiB libres.
Faltan:
1. Crear `production/pre-e/` y su `backup.conf` (paso 1, no existe).
2. Autorización del propietario para la lectura de producción (solo lectura, `REPEATABLE READ READ ONLY`), fuera de los minutos :13, :17 y :41 UTC.
3. Primera ejecución real: nunca se ha corrido contra producción; la restauración aislada es la prueba de que sirve.
4. Decidir la copia de `key.pem` y la frase fuera de este Mac (hoy única copia: no protege contra su pérdida).
5. Registrar nombre, sha256, tablas y recuentos en `STATUS.md`; el respaldo debe hacerse justo antes de las migraciones de E (no reutilizar el export parcial del 14-12).
Limitación: no cubre Auth gestionado, secretos ni configuración de GitHub/Vercel.

## B. Ensayo del programador externo (`docs/guia-programador-externo.md` §6)
Estado [I/C]: Worker sin cron, App instalada, PR #8 fusionado, escritura externa ausente.
Pendiente:
1. Confirmar estado del check de Healthchecks (informe 4).
2. Etapa 2: despliegue sin efecto y `wrangler dev --test-scheduled` local (requiere `wrangler`, hoy no instalado globalmente; se usaría `npx`).
3. Etapa 3: apuntar `CYCLES` a `staging-discover-events.yml` (solo manual, simulación) y verificar despacho, franja en el título, omisión del segundo disparo y pings. Exige redeploy del Worker: **cambio remoto, requiere su autorización**.
4. Etapa 4 (producción en simulación con `RADARRISAS_WRITE_ENABLED=false` un día) y etapa 5 (escritura): no antes de esta ronda; la etapa 5 con respaldo y control F4.
5. Con R3 y D5 esta noche, no solaparlos con un ensayo de cron para no mezclar mediciones.

## Decisiones pendientes
- Autorización del respaldo de producción (fecha y ventana).
- Autorización de la etapa 2–3 del ensayo (qué se despliega).
