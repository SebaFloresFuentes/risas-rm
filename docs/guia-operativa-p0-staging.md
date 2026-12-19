# Guía operativa: de «nada ejecutado» a «autorizar A1» (staging)

Desarrollo del procedimiento cerrado salvo defectos críticos. Esta etapa es **operativa**. Todo corre desde su Mac, en el worktree `~/Desktop/risas-rm-integracion-conjunta`, con la contraseña del Llavero (`radarrisas-staging-db-password`; nunca se imprime). El respaldo es **solo lectura** sobre staging. Nada de esto instala extensiones ni cambia plan, motor (`MANUAL|false|{}`) ni producción.

## Paso 1. Cron y plan gratuito (panel de Supabase, sin activar nada)
1. Proyecto **staging** (`stckxqupsgcaifpwpshv`): confirme nombre y ref en la cabecera.
2. *Integrations → Cron*: debe mostrar la pantalla de instalación. **No la active.**
3. *Database → Extensions → pg_cron*: v1.6.4, apagado. No lo active.
4. *Organization → Billing*: plan **Free** y *Spend cap* activado. Si aparece cualquier cargo o aviso de plan, deténgase.
Guarde una captura o el texto de los puntos 2–4. Si Cron exige plan de pago, A1 no se ejecuta.

## Paso 2. Requisitos locales
```bash
cd ~/Desktop/risas-rm-integracion-conjunta && git status --short | wc -l && H=$(git rev-parse HEAD) && echo "$H"
```
Debe imprimir `0` y el hash completo del commit de entrega (anótelo).
```bash
docker info >/dev/null 2>&1 && echo "docker ok"; security find-generic-password -s radarrisas-staging-db-password >/dev/null 2>&1 && echo "llavero ok"; df -h ~ | tail -1; gh auth status 2>&1 | head -2
```
Espere `docker ok`, `llavero ok`, al menos 1 GB libre y `gh` autenticado.

## Paso 3. Sin workflows de staging activos
```bash
cd ~/Desktop/risas-rm && gh run list --status in_progress --limit 10 && gh run list --status queued --limit 10
```
No debe aparecer ningún flujo `[staging]` (el respaldo lo vuelve a comprobar y se niega si lo hay). Evite los minutos :13, :17 y :41 UTC (ciclos de producción). No despache nada mientras dura el respaldo.

## Paso 4. Generar el respaldo restaurable
Solo cuando haya completado los pasos 1–3:
```bash
cd ~/Desktop/risas-rm-integracion-conjunta && P0_RESPALDO_AUTORIZADO=si-autorizado-por-el-propietario bash supabase/drafts/staging-application/p0-backup.sh "$(git rev-parse HEAD)"
```
Termina imprimiendo la ruta `~/RadarRisas-backups/staging/p0-respaldo-<FECHA>` (0700, fuera de Git). Anótela.

## Paso 5. Verificar la integridad
```bash
cd ~/Desktop/risas-rm-integracion-conjunta && bash supabase/drafts/staging-application/p0-backup-verify.sh ~/RadarRisas-backups/staging/p0-respaldo-<FECHA>
```
Debe terminar en `INTEGRIDAD OK` (SHA-256, permisos 0700, línea base antes/después idéntica, motor `MANUAL|false|{}` rev54, volcado legible).

## Paso 6. Ensayar la restauración local (contenedor sin red, sin credenciales)
```bash
cd ~/Desktop/risas-rm-integracion-conjunta && bash supabase/drafts/staging-application/p0-backup-rehearse.sh ~/RadarRisas-backups/staging/p0-respaldo-<FECHA> --ensayar-cadena
```
Debe terminar en `ENSAYO DE RESTAURACIÓN OK` (huellas idénticas y cadena A2a→A2b→A3→cerrojo→registro ensayada sobre la copia).

## Paso 7. Revisar antes de autorizar A1
Envíeme: (a) resultado del panel (paso 1); (b) hash completo (paso 2); (c) la ruta y las últimas líneas de los pasos 4, 5 y 6 (sin credenciales; los scripts no las imprimen); (d) `ls -la` de la carpeta del respaldo. Yo reviso las huellas y le indico si procede pedir A1. **A1 requiere su autorización expresa aparte**, igual que A2a, A2b y A3.

Si algo falla: no repita ni borre nada; copie el mensaje y me lo envía. No hay estado remoto que revertir antes de A1.
