# Respaldo mínimo para el MVP (diciembre de 2026)

Procedimiento **manual**, sin costo y sin código nuevo. Usa los scripts de
`scripts/backup/` tal como están. El procedimiento completo, con agente
horario, Healthchecks, kit en disco externo y restauración periódica
automática, sigue en `docs/respaldo-produccion.md`: **se aplaza, no se
elimina**.

Nada de esto se ha ejecutado contra producción. Cada paso que toca
producción lo ejecuta el propietario, con su autorización expresa.

## Qué se hace y qué se aplaza

| Se hace ahora | Se aplaza |
|---|---|
| Contraseña de `postgres` nueva, generada directamente en el Llavero | Agente `launchd` (`install.sh launchd`) |
| Respaldo cifrado (clave pública RSA-4096 + HMAC) | Monitor de Healthchecks del respaldo |
| Restauración de prueba aislada (Docker `--network none`) en cada respaldo | Restauración de prueba automática cada 7 días |
| Segunda copia cifrada en iCloud Drive | Kit en pendrive (`install.sh recovery-kit`) |
| Clave de descifrado recuperable desde iCloud, la app Contraseñas y papel | Ajuste de la retención (queda la del script; ver § 6) |
| Respaldo semanal y antes de cada migración importante, a mano | Rol propio de solo lectura para el respaldo (exige una migración) |

## 1. Preparación única

### 1.1 Claves de cifrado (hecho)

`install.sh keys` ya creó `key.pem` y `cert.pem` en
`~/RadarRisas-backups/production/selfbackup/keys/` y guardó la frase de paso
`radarrisas-backup-key` en el Llavero local.

### 1.2 Carpetas de iCloud Drive

Dos carpetas distintas: una para los respaldos y otra para las claves.

```bash
mkdir -p "$HOME/Library/Mobile Documents/com~apple~CloudDocs/RadarRisas-respaldos" "$HOME/Library/Mobile Documents/com~apple~CloudDocs/RadarRisas-claves"
```

### 1.3 Configuración

`config` es interactivo: hay que ejecutarlo en Terminal (no con `!` desde
el chat).

```bash
scripts/backup/install.sh config
```

Responde a las dos preguntas:

- **Host:** el del *Session pooler* de producción, que se ve en Supabase →
  *Connect* → *Session pooler*. Según la CLI, es
  `aws-1-us-west-2.pooler.supabase.com`.
- **Segunda ubicación:**
  `/Users/<usuario>/Library/Mobile Documents/com~apple~CloudDocs/RadarRisas-respaldos`.

### 1.4 Hacer recuperable la clave de descifrado (sin pendrive)

Para descifrar hacen falta **`key.pem` y su frase de paso**. `key.pem` ya
está cifrada con esa frase. Se guardan por separado:

1. Copiar `key.pem`, `cert.pem` y los scripts a la carpeta de claves de
   iCloud. Los scripts se copian porque `scripts/backup/` aún no está en
   GitHub.

   ```bash
   cp ~/RadarRisas-backups/production/selfbackup/keys/key.pem ~/RadarRisas-backups/production/selfbackup/keys/cert.pem scripts/backup/*.sh "$HOME/Library/Mobile Documents/com~apple~CloudDocs/RadarRisas-claves/"
   ```

   Hay que repetir la copia de los scripts si cambian, al menos hasta que
   `scripts/backup/` esté versionado en GitHub.

2. Guardar la frase de paso en la app **Contraseñas**, que se sincroniza
   con el Llavero de iCloud con cifrado de extremo a extremo:
   1. Copiar la frase al portapapeles:

      ```bash
      security find-generic-password -s radarrisas-backup-key -w | pbcopy
      ```

   2. En Contraseñas, crear una entrada nueva «RadarRisas – frase de
      respaldo» y pegar la frase en el campo de contraseña.
   3. Vaciar el portapapeles:

      ```bash
      pbcopy < /dev/null
      ```

3. **Recomendado:** copiar también la frase en papel y guardarlo en casa.
   Sin esa copia, la recuperación depende por completo de la cuenta de Apple.
4. **Recomendado (gratis):** activar la *Protección de datos avanzada* de
   iCloud. Con ella, iCloud Drive también queda cifrado de extremo a
   extremo.

La contraseña de `postgres` **no** necesita copia: si se pierde el Mac, se
vuelve a restablecer en Supabase. Nada más depende de ella (comprobado el
2026-12-08: ni la web, ni los workflows, ni Vercel, ni el Worker la usan).

## 2. Restablecer la contraseña de producción (requiere autorización)

Hacerlo fuera de los minutos :13, :17 y :41 UTC, en los que corren los
ciclos.

1. Generar la contraseña en el Llavero, sin mostrarla:

   ```bash
   printf 'add-generic-password -a postgres -s radarrisas-prod-db -w %s\n' "$(openssl rand -hex 24)" | security -i
   ```

2. Copiarla al portapapeles:

   ```bash
   security find-generic-password -s radarrisas-prod-db -w | pbcopy
   ```

3. En Supabase, en el proyecto `jfvvawackvodlvhrcndl`: *Database* →
   *Settings* → *Reset database password* → pegar → guardar.
4. Vaciar el portapapeles:

   ```bash
   pbcopy < /dev/null
   ```

5. Comprobar que la web, `/admin` y la cartelera siguen bien (§ 4 de
   `respaldo-produccion.md`).

## 3. Respaldo (semanal y antes de cada migración importante)

Requiere que Docker Desktop esté abierto. Solo lee la base: abre una
transacción `READ ONLY` y ejecuta `pg_dump`.

1. Hacer el respaldo:

   ```bash
   scripts/backup/radarrisas-backup.sh --force ~/RadarRisas-backups/production/selfbackup/backup.conf
   ```

2. Revisar el resultado:

   ```bash
   scripts/backup/install.sh status
   ```

   Debe mostrar lo siguiente:

   - `last-success` con la fecha y hora actuales;
   - `last-restore-test` con la fecha de hoy;
   - la segunda ubicación con un archivo más.

3. Si `last-restore-test` no es de hoy, comprobar la restauración a mano:

   ```bash
   scripts/backup/radarrisas-backup.sh --restore-test-only ~/RadarRisas-backups/production/selfbackup/backup.conf
   ```

   El script ya restaura en el primer respaldo y cuando han pasado 7 días
   desde la última prueba, así que con una cadencia semanal casi siempre
   lo hace solo.

**Recordatorio:** una alarma semanal en la app Recordatorios y un punto
«respaldo + restauración correctos hoy» en la lista previa a cada
migración productiva.

## 4. Recuperación

- **Error de datos en producción:** ver el § 7 A de
  `respaldo-produccion.md`. En resumen: `RADARRISAS_WRITE_ENABLED=false`,
  descifrar, validar con `restore-test.sh` y restaurar solo las tablas
  afectadas. Requiere autorización.
- **Pérdida del Mac:**
  1. En un Mac nuevo, instalar Docker Desktop y clonar el repositorio.
  2. Descargar `RadarRisas-claves` y `RadarRisas-respaldos` de iCloud
     Drive.
  3. Guardar la frase de paso en el Llavero desde Contraseñas o desde el
     papel. Se introduce de forma interactiva:

     ```bash
     security add-generic-password -a radarrisas -s radarrisas-backup-key -w
     ```

  4. Crear un `backup.conf` mínimo con una sola línea,
     `KEY=<ruta>/key.pem`.
  5. Validar el respaldo con los scripts copiados en `RadarRisas-claves`:

     ```bash
     bash RadarRisas-claves/restore-test.sh backup.conf RadarRisas-respaldos/ARCHIVO.tar.p7m
     ```

     El script verifica el HMAC, descifra y restaura en Docker sin red.

  Cada respaldo es un **par**: `ARCHIVO.tar.p7m` y `ARCHIVO.tar.p7m.mac`.
  El `.mac` es un HMAC-SHA256 derivado de la frase de paso. Si se copian a
  mano, deben ir juntos, porque `restore-test.sh` rechaza un `.p7m` sin su
  `.mac`. Con la segunda ubicación configurada, la copia de los dos es
  automática y se verifica.

  Solo en último recurso, sin scripts, se puede descifrar a mano:

  ```bash
  openssl smime -decrypt -binary -inform DER -in ARCHIVO.tar.p7m -inkey key.pem -out b.tar
  ```

  `openssl` pedirá la frase de paso. Este descifrado no comprueba el HMAC.

## 5. Limitaciones aceptadas para el MVP

1. **Pérdida de datos de hasta 7 días.** Un fallo grave a mitad de semana
   pierde lo ocurrido desde el último respaldo. Hoy el volumen es pequeño
   (28 eventos y 25 candidatas) y casi todo se puede rehacer desde las
   fuentes con el descubrimiento.
2. **Depende de la disciplina.** Si se olvida el respaldo, nadie avisa:
   sin `launchd` no hay aviso local de respaldo omitido, y sin
   Healthchecks tampoco hay correo.
   - La frase de paso sirve para descifrar **y** para autenticar: sin ella
     no hay recuperación.
3. **Un solo proveedor fuera del Mac.** Los respaldos y `key.pem` están en
   iCloud, y la frase en el Llavero de iCloud. Quien controle la cuenta de
   Apple podría acceder a las tres cosas. Se mitiga con la doble
   autenticación de Apple, la Protección de datos avanzada y la frase en
   papel. Si se pierde la cuenta de Apple sin el papel, los respaldos son
   irrecuperables.
4. **La contraseña de `postgres` da acceso total** desde el Llavero de este
   Mac. Se mitiga con el bloqueo del Mac y del Llavero. Aplazado: crear un
   rol de solo lectura para el respaldo.
5. **iCloud con «Optimizar almacenamiento»** puede quitar del disco local
   los archivos de la segunda ubicación. El script vería que faltan y los
   volvería a copiar, lo que no causa daño. La restauración de prueba usa la
   copia local de `selfbackup/archive/`.
6. **Retención.** Queda la del script: conserva los 7 respaldos más
   recientes, 4 semanales y 6 mensuales, y no borra nada mientras no haya
   una restauración correcta. A ritmo semanal equivale a unos 2 meses de
   historial más los mensuales. Ocupan unos 0,6 MB cada uno.
7. **No cubre la configuración fuera de la base:** Auth, claves de API,
   secretos de GitHub, variables de Vercel, Worker y Healthchecks. Hay que
   mantener su inventario sin valores (§ 7 de `respaldo-produccion.md`).
8. **Docker Desktop** es gratuito para uso personal y empresas pequeñas
   [I: según sus condiciones vigentes; confirmar antes de facturar].

## 6. Cuándo pasar al procedimiento completo

Cuando ocurra cualquiera de estas cosas:

- se olvida un respaldo semanal;
- llegan editores externos o datos que no se pueden reconstruir;
- hay ingresos que justifiquen menos de 7 días de pérdida posible.

Entonces se activan, en este orden, `install.sh launchd`, Healthchecks y el
kit en disco externo.
