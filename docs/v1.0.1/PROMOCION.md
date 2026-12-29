# v1.0.1 — preparación de la promoción

Candidato congelado: **`96868be`**. `release/v1.0.1` remota en `7ea6455`: difiere de `96868be` solo en `STATUS.md` y `docs/v1.0.1/README.md` (comprobado con `git diff`).
Nada de este documento se ha ejecutado en producción.

## 1. Comprobación del código congelado (25-12, Node 22.23.5, Linux, copia limpia de `96868be`)

| Prueba | Resultado |
|---|---|
| `npm test` sin red | 754: 752 correctas, 2 omitidas, 0 fallos |
| `npm run lint` | 0 errores, 15 avisos |
| `npx tsc --noEmit` (tras el build) y `npm run build` | correctos (con red: fuentes de Google; base de staging) |
| SQL `tests.sql`, `tests_sightings.sql`, `tests_trusted.sql` | correctos, también tras revertir las tres migraciones y reaplicar |

## 2. Bloqueo HTTP 403 de La Comedia y Ticketpro

- Desde GitHub Actions, `lacomedia.cl` (17 solicitudes) y `ticketpro.cl` (2) respondieron **HTTP 403** ([corrida 51825707465](https://github.com/SebaFloresFuentes/risas-rm/actions/runs/51825707465)). Desde otro equipo responden 301/200 dentro de su dominio. `comediaticket.cl` responde bien.
- No se sabe la regla que aplican (dirección de origen o cliente); no se investigó esquivarla ni se esquivará.
- Efecto: la sombra retiene 18 fichas como `redirect_not_verified`. No afecta a la web publicada ni a la aprobación manual.
- Para resolverlo: pedir a ambas ticketeras que admitan la comprobación, o ejecutarla desde un entorno autorizado.

## 3. Requisito obligatorio antes de activar la publicación automática

**Los duplicados entre fuentes deben quedar detectados en los dos candidatos y bloquear la publicación de ambos.** Hoy, dos candidatos pendientes de la misma función traídos por fuentes distintas no siempre llevan el aviso en los dos (ejemplo: Fuente Carrasco, 13-01). Se cumple cuando:

1. La evaluación marca un motivo de duplicado en ambos, comparando también candidatos pendientes entre sí (fecha, hora, recinto con alias, comediante/título), sin fusionar ni borrar.
2. La base lo impide en el momento de publicar, también con publicaciones simultáneas.
3. Hay pruebas de ambos casos y se repite el modo sombra.

Es la condición 1 de activación; las demás protecciones siguen vigentes.

## 4. Q2 (27-12, entre las 00:50 y las 15:00 de Santiago)

Con Docker abierto (lee la contraseña de producción del Llavero; solo lectura):

```bash
bash ~/RadarRisas-backups/production/v101/q2.sh
```

Captura el archivado, lo añade a una copia del paquete de compuerta y evalúa; termina en `GO` o `NO-GO`. La captura que hace por dentro es:

```bash
cd ~/RadarRisas-work/v1.0-node22 && PROD_POOLER_HOST=aws-1-us-west-2.pooler.supabase.com P0_PROD_BRANCH=local/v1.0-node22 bash supabase/drafts/production-application/prod-phase.sh archive-evidence 601d5ad
```

- Ensayo del 25-12 (`q2.sh --ensayo`): P1–P6 y Q1 `OK`; falta solo Q2.
- No ejecutar otro postcheck antes de evaluar: dejaría el archivado fuera del criterio.
- El postcheck vigente vence el 27-12 a las 15:16 y el respaldo a las 15:17.

## 5. Respaldo de producción

`~/RadarRisas-backups/production/prod-copy-20261224T181635Z`

- Integridad comprobada el 25-12 (`production.sha256`: 4 de 4 `OK`), sin contraseñas de roles.
- Creado el 24-12 18:17Z; vigente para la compuerta hasta el **27-12 a las 15:17**.
- No se ha probado su restauración (solo que el archivo se lee entero).
- **No sirve para desplegar**: antes de migrar hace falta uno de menos de 1 hora, con su ensayo.

## 6. Despliegue (cada paso, con autorización del propietario)

Requisitos: Q2 en `GO`. Docker abierto. Ejecutar fuera de los ciclos programados.

Qué se activa al desplegar, sin ninguna variable: panel nuevo, Comedy Pass con ritmo y recuperación, y las canceladas de Palermo dejan de entrar como candidatos nuevos. `RADARRISAS_STRUCTURED_IDS`, `RADARRISAS_RECORD_SIGHTINGS` y `RADARRISAS_SHADOW_PUBLISH` no están en el workflow de producción: quedan apagadas. La publicación automática sigue sin existir.

1. Pausar escrituras y esperar que no haya corridas:

```bash
gh variable set RADARRISAS_WRITE_ENABLED -R SebaFloresFuentes/risas-rm --body false
```

2. Respaldo nuevo (anota el directorio que imprime en `respaldo|ok|…`):

```bash
cd ~/RadarRisas-work/v1.0-node22 && PROD_POOLER_HOST=aws-1-us-west-2.pooler.supabase.com P0_PROD_BRANCH=local/v1.0-node22 bash supabase/drafts/production-application/prod-phase.sh backup 601d5ad
```

3. Ensayo sobre ese respaldo, sin conexión:

```bash
bash ~/RadarRisas-backups/production/v101/aplicar-v101.sh ensayo <DIRECTORIO_DEL_RESPALDO>
```

4. Aplicar las tres migraciones (una transacción; menos de 1 hora después del respaldo):

```bash
P0_PROD_AUTORIZADO=si-v101:96868be PROD_POOLER_HOST=aws-1-us-west-2.pooler.supabase.com bash ~/RadarRisas-backups/production/v101/aplicar-v101.sh aplicar <DIRECTORIO_DEL_RESPALDO>
```

Debe terminar en `aplicar|OK`, con los mismos eventos y candidatos, motor `MANUAL|false`, tres migraciones más y `true`.

5. En una rama desde `release/v1.0.1`, declarar las tres migraciones en el inventario productivo y la compuerta (`supabase/production-migrations.json`); PR a `main`, comprobaciones y fusión. Es un cambio de registro, no de código.
6. Validación:
   - Vercel: despliegue `Ready`; anota el despliegue anterior para volver.
   - Web pública: portada, una ficha y el sitemap, en escritorio y móvil.
   - Panel: entrar, listar candidatos y funciones, sin publicar nada de prueba.
   - Acceso anónimo rechazado en las RPC nuevas.
   - `discover-events.yml` y `verify-commercial.yml` manuales en dry-run; revisar que Comedy Pass no deje pendientes.
7. Reactivar y observar el primer ciclo:

```bash
gh variable set RADARRISAS_WRITE_ENABLED -R SebaFloresFuentes/risas-rm --body true
```

## 7. Reversión

1. Pausar escrituras (paso 1).
2. Código: en Vercel, volver al despliegue anterior; revertir la fusión en `main`. El código anterior funciona con la base nueva, así que esto suele bastar.
3. Solo si el problema está en la base:

```bash
P0_PROD_AUTORIZADO=si-v101:96868be PROD_POOLER_HOST=aws-1-us-west-2.pooler.supabase.com bash ~/RadarRisas-backups/production/v101/aplicar-v101.sh revertir
```

Aparta los datos nuevos en tablas `radarrisas_v101_backup_*`; las funciones canceladas quedan ocultas. Requiere antes haber revertido el código.

4. Comprobar recuentos y campos editoriales, y no borrar historial comercial.

## Límites de esta preparación

- `aplicar-v101.sh` se probó sobre una base local con el esquema productivo y **sin datos**: aplicar, rechazar una segunda aplicación, revertir, reaplicar, rechazar sin autorización y el modo ensayo. No se ha ejecutado contra producción ni sobre un respaldo real; el paso 3 cubre esto último.
- Los guiones están en `~/RadarRisas-backups/production/v101/`, fuera de git.
