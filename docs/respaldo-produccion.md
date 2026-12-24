# Respaldo propio de producción (sin Supabase Pro)

Procedimiento para ejecutar **juntos**. Nada de esto se ha ejecutado contra
producción. La contraseña no se ha restablecido.

- Scripts: `scripts/backup/`.
- Ensayo local completo: `scripts/backup/test-local.sh` (10 pruebas), en
  verde el 2026-12-08.
- **Un respaldo completo al día.** `launchd` solo comprueba cada hora; si el
  respaldo está al día, la comprobación no usa red ni Docker.
- Análisis de impacto: `docs/control-economico.md` § 4.2–4.3.

## 0. Qué cubre cada mecanismo

| Mecanismo | Contenido | Nota |
|---|---|---|
| `pg_dump` (`db.dump`) | Esquema y datos de `public`, `private` y `supabase_migrations`: funciones, RLS, políticas, ACL e índices | Una instantánea exportada única (REPEATABLE READ READ ONLY) |
| `pg_dump --data-only -n auth` (`auth-data.dump`) | Usuarios, identidades y hashes de contraseña | En un proyecto nuevo, `auth` ya existe y solo se cargan los datos |
| `pg_dump --schema-only -n auth` (`auth-schema.dump`) | Esquema de `auth` | Solo para la restauración aislada de prueba |
| **`pg_dumpall --roles-only --no-role-passwords`** (`roles.sql`) | Roles globales (`radarrisas_automation`, `radarrisas_verifier`, etc.) con sus atributos y membresías | **No forma parte de `pg_dump`.** Sin contraseñas, porque Supabase no permite leerlas: los roles con `LOGIN` se recrean y se les asigna una contraseña nueva |
| Manifiesto (`meta.txt`) | Versión, extensiones, trabajos `pg_cron` (huella del comando), roles propios, y recuento y huella md5 por tabla | Tomado en la misma instantánea; con él la restauración se verifica |
| `cron-jobs.tsv` | Definición de los trabajos `pg_cron` | Para recrearlos; también conviene versionarlos (rama E) |
| **No cubierto por volcados** | Configuración de Auth (URL y proveedores), claves de API, ajustes del proyecto, red, Vault/pgsodium (hoy 0 secretos), secretos de GitHub, variables de Vercel, Worker y Healthchecks | Lista de comprobación del § 7 |

## 1. Comprobaciones previas (el propietario, 10 min)

1. Docker Desktop instalado y configurado para **abrirse al iniciar sesión**.
2. En Vercel, *Settings → Environment Variables* del proyecto `risas-rm`:
   confirmar **por nombre** que no existe ninguna variable con una URL de base
   de datos (`DATABASE_URL`, `POSTGRES_*`, `SUPABASE_DB_*`). No abrir valores.
3. En GitHub, *Settings → Secrets*: confirmar lo mismo **por nombre**. Hoy
   solo hay claves de la API y el usuario técnico [C].
4. Elegir un momento **fuera de los minutos :13, :17 y :41** UTC, en que
   corren los ciclos.
5. Ejecutar la exportación previa con `prod-copy`. Requiere el token de la
   CLI: si sigue restringido por el incidente OAuth, se omite y se deja
   constancia.

## 2. Instalar claves y configuración (sin tocar la base)

```bash
scripts/backup/install.sh keys
```

```bash
scripts/backup/install.sh config
```

- `keys` genera un par RSA-4096. La clave privada queda cifrada con una frase
  de paso aleatoria guardada en el Llavero (`radarrisas-backup-key`), que
  entra por stdin y nunca aparece en `ps`.
- La misma frase deriva la clave del **HMAC-SHA256** que autentica cada
  archivo cifrado. Se comprueba antes de descifrar: un archivo alterado, sin
  `.mac` o fabricado con el certificado público se rechaza. El openssl de
  macOS solo ofrece AES-256-CBC, sin autenticación.
- **Kit de recuperación** (obligatorio, en un disco externo):

  ```bash
  scripts/backup/install.sh recovery-kit /Volumes/DISCO/RadarRisas
  ```

  Copia `key.pem` (cifrada), el certificado, la CA y los scripts. Se niega a
  escribir en el disco interno. **La frase de paso NO va en ese disco:**
  guardarla en la app Contraseñas o en papel.
- `config` pide:
  - el host del *Session pooler*: `aws-1-us-west-2.pooler.supabase.com`
    [C: metadatos del enlace de la CLI; confirmar en *Connect*];
  - la **segunda ubicación**, una carpeta que ya exista. Recibe solo archivos
    cifrados y autenticados. Opciones sin contratar nada:
    - **Disco externo o memoria USB** (recomendado). Si no está montado, no
      se escribe en el disco interno; la copia pendiente se completa en la
      siguiente comprobación horaria con el disco conectado.
    - **iCloud Drive**, dentro de la cuota gratuita de 5 GB (unos 0,6 MB por
      archivo; menos de 20 archivos con la retención). Está fuera del Mac
      pero depende de la cuenta de Apple.
    - Lo ideal es usar ambas: el disco como ubicación configurada y copiar
      de vez en cuando la carpeta a iCloud.

## 3. Restablecer la contraseña de PostgreSQL (juntos)

1. Generar la contraseña **directamente en el Llavero**, sin mostrarla ni
   pasarla como argumento (va por stdin a `security -i`):

   ```bash
   printf 'add-generic-password -a postgres -s radarrisas-prod-db -w %s\n' "$(openssl rand -hex 24)" | security -i
   ```

2. Copiarla al portapapeles para pegarla una sola vez:

   ```bash
   security find-generic-password -s radarrisas-prod-db -w | pbcopy
   ```

3. Supabase → proyecto **`risas-rm` (`jfvvawackvodlvhrcndl`)** →
   *Database* → *Settings* → *Database password* → *Reset database password*
   → pegar → guardar.
4. Vaciar el portapapeles:

   ```bash
   pbcopy < /dev/null
   ```

5. Según Supabase, el cambio no produce interrupción y sus servicios
   gestionados se actualizan solos.

## 4. Validación posterior (inmediata)

| Comprobación | Cómo | Esperado |
|---|---|---|
| Sitio | `https://www.radarrisas.cl/`, una ficha y `/locales` | 200 y cartelera visible |
| Panel | Iniciar sesión en `/admin` | Acceso y candidatas visibles |
| API pública | La cartelera carga datos (usa la clave publicable) | Sin errores |
| Automatización | Siguiente ciclo comercial programado (:13 o :41) en Actions | Correcto y ping en Healthchecks |
| RPC administrativas | Ninguna acción: no cambian | `anon` sigue rechazado |
| Conexión de respaldo | Paso 5 | Respaldo correcto |

Si algo falla: el sitio y los workflows no usan esta contraseña. Un fallo
apunta a otra causa y se investiga antes de nada. Como último recurso se
vuelve a restablecer la contraseña (no hay forma de recuperar la anterior,
pero nada depende de ella).

## 5. Primer respaldo cifrado y restauración aislada

```bash
scripts/backup/radarrisas-backup.sh --force ~/RadarRisas-backups/production/selfbackup/backup.conf
```

```bash
scripts/backup/install.sh status
```

- Hace el volcado de solo lectura por `verify-full` con PostgreSQL 17. La
  contraseña entra al contenedor por stdin: no aparece en `ps`, en
  `docker inspect` ni en los registros (ensayado).
- Cifra, autentica (HMAC), copia y verifica en la segunda ubicación y aplica
  la retención.
- La primera ejecución incluye automáticamente la **restauración aislada**:
  descifra, verifica `SHA256SUMS`, restaura en Docker `--network none` y
  exige que coincidan el recuento y la huella de **todas** las tablas con el
  manifiesto.
- Contrastar `public.events` y `event_candidates` con los recuentos de
  `prod-copy` (28 y 25 el 2026-12-08, o los vigentes).

## 6. Automatización diaria (Mac apagado o suspendido)

```bash
scripts/backup/install.sh launchd
```

- El agente **comprueba** al iniciar sesión y cada hora.
  - Si el último respaldo correcto tiene menos de 20 h: no respalda; solo
    completa la copia pendiente en la segunda ubicación.
  - Si tiene más (el Mac estuvo apagado o suspendido, o falló): respalda en
    ese momento. Ensayado: un respaldo de hace 30 h se recupera en el
    primer intento.
- **Aviso local:** con más de 26 h sin respaldo correcto, o ante un error,
  aparece una notificación de macOS como mucho cada 6 h. No requiere ningún
  servicio.
- **Concurrencia:** un candado con PID. Con el proceso vivo, el segundo
  intento se omite; si quedó huérfano (apagón), se retira. Los restos de
  texto plano de una ejecución interrumpida se borran en la siguiente.
- Sin Docker en marcha, sale con el código 75 y reintenta en la hora
  siguiente.
- **Restauración de prueba automática cada 7 días.**
- **Healthchecks (opcional, gratuito; 1 monitor más de los 20):**
  - crear el monitor «Production - Backup» (periodo de 1 día, gracia de 6 h);
  - guardar su URL en el Llavero:

    ```bash
    security add-generic-password -a radarrisas -s radarrisas-backup-healthcheck -w
    ```

  - el script avisa con `/fail` ante un error; si el Mac pasa más de un día
    apagado, Healthchecks avisa por correo.
- **Retención:** 7 diarias, 4 semanales y 6 mensuales, en el Mac y en la
  segunda ubicación.
  - Nunca elimina el más reciente ni el último que superó la restauración
    de prueba (`state/last-verified`).
  - Mientras ningún respaldo haya superado la restauración de prueba, no
    elimina nada.
- **Costo:** 0.
- **Volumen:** unos 0,6 MB por respaldo con datos del tamaño de staging.

## 7. Recuperación ante fallos

**A. Pérdida o corrupción de datos en el mismo proyecto**

1. Poner `RADARRISAS_WRITE_ENABLED=false` (detiene los workflows) y anotar
   que `pg_cron` sigue activo.
2. Elegir un respaldo y validarlo con `restore-test.sh CONFIG ARCHIVO`:
   comprueba el HMAC, descifra, verifica `SHA256SUMS` y restaura sin red.
   No descifrar a mano un archivo sin verificar antes su `.mac`.
4. Restaurar **solo las tablas afectadas** con `pg_restore --data-only -t …`
   en una transacción, tras un `prod-copy` previo. Nunca hacer un `DROP`
   masivo.

**B. Proyecto perdido: proyecto Supabase nuevo (Free)**

1. Crear el proyecto. Requiere autorización: es un segundo proyecto activo y
   staging tendría que pausarse.
2. Restaurar en este orden (ensayado):
   1. `roles.sql`, solo los roles `radarrisas_*`, y asignarles contraseñas
      nuevas;
   2. `db.dump --section=pre-data`;
   3. `auth-data.dump`;
   4. `db.dump --section=data`;
   5. `db.dump --section=post-data`.
3. Recrear los trabajos desde `cron-jobs.tsv`.
4. Comprobar la huella con el manifiesto.
5. Rehacer la configuración fuera de la base (lista siguiente) y rotar las
   claves y secretos de GitHub y Vercel hacia el proyecto nuevo.

**Lista de configuración fuera de la base** (sin valores):
- Auth: Site URL, URL de redirección y proveedores.
- Usuario administrador y usuarios técnicos (`radarrisas_*_principals`).
- Secretos de los entornos `production`, `staging` y `staging-verifier` de
  GitHub.
- Variables de Vercel (`NEXT_PUBLIC_SUPABASE_URL` y la clave publicable).
- Monitores de Healthchecks.
- Worker y GitHub App del programador externo.

**C. Pérdida del Mac**
- Los archivos cifrados siguen en la segunda ubicación.
- Para descifrarlos hacen falta el kit de recuperación del disco externo
  (`key.pem`) y la frase de paso, guardada aparte. Instrucciones en
  `LEEME.txt` del kit:
  1. guardar la frase en el Llavero del Mac nuevo;
  2. instalar Docker;
  3. ejecutar `restore-test.sh`.
- Si se perdieron también, **el respaldo es irrecuperable**: por eso se
  guardan fuera del Mac.

**D. Fallo del script durante varios días**
- Avisa la notificación local (y Healthchecks, si se configuró).
- Ejecutar a mano:

  ```bash
  scripts/backup/install.sh status
  ```

- Revisar `~/RadarRisas-backups/production/selfbackup/logs/`.

## 8. Riesgos residuales

- La contraseña de `postgres` en el Llavero da acceso total a la base. Se
  mitiga con la protección del Llavero, sin copias en archivos y con
  rotación anual.
- Alternativa futura: un rol de solo lectura propio para el respaldo. Exige
  una migración en producción, con autorización.
- El ejecutor depende de que el Mac se encienda al menos una vez al día.
  - Con el Mac apagado no hay aviso local; solo Healthchecks, si se
    configuró, avisa por correo.
  - El aviso local llega en cuanto el Mac vuelve.
- Quien tenga acceso a la sesión del Mac desbloqueada puede leer el Llavero.
  Es el mismo límite de confianza que la contraseña de la base.
- Dentro del contenedor la contraseña está en el entorno de `pg_dump`. Solo
  la ve un proceso del mismo contenedor, efímero y sin otros servicios.
- Los respaldos no protegen frente a un error de datos que pase
  desapercibido más tiempo que la retención (6 meses en las mensuales).
