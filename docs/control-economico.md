# Control económico y respaldo de producción

Fecha: 2026-12-07; precisiones del propietario y verificación oficial: 2026-12-08.
Directriz permanente, registrada también en `AGENTS.md` y `STATUS.md`.

Leyenda:
- **[C]** comprobado en esta sesión: repositorio, consulta de solo lectura o
  página oficial vigente leída el 2026-12-07/08.
- **[I]** informado por terceros o por inferencia, pendiente de
  verificación.

Las condiciones de los proveedores cambian: revisar este documento cada mes
y antes de cualquier cambio de plan.

## 1. Estrategia económica permanente

- **Objetivo:** costo operativo mensual de **USD 0** durante el lanzamiento,
  sin contar el dominio.
- **Contrataciones:** ninguna sin autorización expresa del propietario. Esto
  incluye servicios, suscripciones, complementos, dominios y planes de pago.
  Nunca cambios automáticos de plan; los límites de gasto, siempre activos.
- **Planes gratuitos:** se mantienen mientras sean compatibles con el uso
  real **y** con las condiciones de cada proveedor. Ambas cosas se verifican
  y no se suponen.
- **Ingresos y elegibilidad:** no tener ingresos **no garantiza por sí solo**
  que un plan gratuito admita el proyecto. Caso concreto: Vercel Hobby
  (§ 3.1).
- **Evaluación de costos:** en función del tráfico y de los ingresos reales
  (registro mensual en el § 6).
- **Eficiencia:** evitar dependencias con costo y optimizar consultas,
  almacenamiento, transferencia y ejecuciones.
- **Límites del ahorro:** nunca a costa de la seguridad, la estabilidad o la
  recuperación de datos.
- **Simplicidad:** soluciones sencillas y mantenibles.
- **Publicidad:** AdSense es posterior al lanzamiento. GA4 y Search Console
  sí entran en el MVP (`docs/plan-analitica-monetizacion.md`).

## 2. Inventario de servicios

Costo mensual actual: **USD 0** en servicios, más el dominio (anual).

| Servicio | Uso | Plan actual | Costo | Límites gratuitos relevantes | Consumo actual | Restricción comercial |
|---|---|---|---|---|---|---|
| **Vercel** | Sitio público y `/admin` (proyecto `risas-rm`); sitio sintético `radarrisas-c2-synthetic` | Hobby [I: equipo personal; la API consultada no devuelve el plan] | 0 | 100 GB de Fast Data Transfer, 10 GB de Origin Transfer, 1 M de peticiones CDN, 1 M de invocaciones, 4 h de CPU activa y 5.000 transformaciones de imagen al mes [C]. Al superarlos, la cuenta **se pausa** sin facturar y puede esperar 30 días [C] | Sin consultar (panel *Usage*) | Hobby solo admite uso «personal o no comercial» (Términos, §4, actualizados el 2026-10-19) [C]. «Comercial» no se define en las páginas oficiales consultadas [C]. Ver § 3.1 |
| **Supabase** | Producción `jfvvawackvodlvhrcndl`, staging `stckxqupsgcaifpwpshv` y un tercer proyecto inactivo `deoqflcefuqpqfqysoro` | Free (organización `tier_free`) [C] | 0 | 500 MB de base, 5 GB de egress, 1 GB de archivos, 50.000 MAU y 2 proyectos activos [C]. **Sin respaldos automáticos ni PITR** [C]. Pausa tras una semana de inactividad [C]. La conexión directa es solo IPv6; el *pooler* de sesión admite IPv4 [C] | Producción mínima: 28 eventos, 25 candidatas y 709 observaciones (2026-12-08) [C]. MB sin consultar | Ninguna restricción comercial encontrada en precios ni guías [C] |
| **GitHub** (repositorio público y Actions) | Código, CI, descubrimiento y verificación comercial programados, entornos y secretos | Free [I] | 0 | Ejecutores estándar **gratuitos en repositorios públicos** [C]; 500 MB de artefactos, compartidos con Packages [C]; 10 GB de caché por repositorio [C]; 6 h por job y 20 jobs simultáneos [C] | Artefactos con 90 días de retención (M1 de C.3) [C]: vigilar los 500 MB | Ninguna conocida. Descargar artefactos exige acceso de lectura al repositorio [C], y en un repositorio público lo tiene cualquiera [I]: **nunca subir respaldos ni datos sensibles como artefactos** |
| **GitHub App** `radarrisas-scheduler` | Despacho de workflows desde el programador externo | Gratuita | 0 | — | Instalada solo en `risas-rm` | — |
| **Cloudflare Workers** | Programador externo (sin Cron Triggers, que siguen desactivados) | Free [I] | 0 | 100.000 peticiones al día, 10 ms de CPU por invocación y **5 Cron Triggers por cuenta** [C] | 0 cron; el diseño usa 3 expresiones [C] | El acuerdo de autoservicio no restringe el uso comercial; sí la reventa del acceso [C] |
| **Healthchecks.io** | Monitores de los ciclos | Hobbyist [I] | 0 | 20 monitores y 100 entradas por monitor; prohíbe varias cuentas para eludir límites [C] | Unos 5 monitores [I] | Ni Términos (2026-11-19) ni precios mencionan el uso comercial [C] |
| **Ticketmaster Discovery API** | Fuente opcional (`TICKETMASTER_API_KEY`) | Clave gratuita [I] | 0 | Cuotas de la API: revisar en su portal [I] | Una ejecución diaria | Revisar sus términos antes de monetizar [I] |
| **Dominio `radarrisas.cl`** | `www.radarrisas.cl` | NIC Chile [I] | Prorrateo anual | — | — | — |
| **Google Search Console** | Metaetiqueta de verificación en `app/layout.tsx` [C] | Gratuito | 0 | — | Confirmar la propiedad [I] | — |
| **Google Analytics 4** | Preparado en local, **desactivado** sin ID de medición (§ 2 del plan de analítica) | Gratuito | 0 | Límites de la versión estándar [I] | — | — |
| **Fuentes de Next.js** | `next/font/google`: se sirven desde el propio sitio | — | 0 | — | — | — |

No se usan Supabase Storage, Edge Functions, Vercel Analytics ni servicios de
correo [C: sin dependencias ni llamadas en el código].

## 3. Riesgos económicos y decisiones previstas

### 3.1 Vercel Hobby: elegibilidad incierta incluso sin ingresos

- **Texto oficial [C]:** Hobby es para uso «personal or non-commercial».
  Vercel puede cambiar las condiciones o retirar despliegues de Hobby.
  - Ni los Términos ni las Fair Use Guidelines definen «comercial» ni
    mencionan publicidad, afiliación o enlaces a ticketeras.
  - La antigua guía «what is commercial usage» devuelve 404.
- **Situación de RadarRisas:** sitio público, sin ingresos, sin anuncios y
  sin comisiones por los enlaces a ticketeras. Aun así está pensado como
  proyecto con monetización futura. Que se considere «personal o no
  comercial» **no está confirmado**, y la falta de ingresos no basta para
  afirmarlo.
- **Acción recomendada, gratuita y sin cambios:** antes del lanzamiento, el
  propietario consulta por escrito a Vercel. Describe el sitio: cartelera
  pública, sin ingresos, sin afiliación, con AdSense previsto después. La
  respuesta se archiva.
- **Si Vercel lo considera comercial, o al activar AdSense:**
  - **Vercel Pro:** USD 20 al mes, con USD 20 de crédito incluido [C]. Sin
    migración.
  - **Cloudflare (OpenNext):** sin restricción comercial en sus términos
    [C], pero con límites de 10 ms de CPU y de tamaño del Worker. Exige una
    migración ensayada en staging.
  - **Netlify Free:** su blog y su soporte lo admiten para proyectos
    comerciales [I]. También exige migración.
- **No migrar antes del lanzamiento** salvo que Vercel lo exija.

### 3.2 Otros riesgos

1. **Supabase Free no tiene respaldos.** Es el riesgo operativo más alto
   (§ 4).
2. **Pausa de Supabase por inactividad.** Producción tiene actividad
   continua [C]. Si staging se pausa, reactivarlo es gratuito.
3. **Dos proyectos activos.** No se puede crear un tercer proyecto de
   restauración sin pausar staging: las restauraciones de prueba se hacen en
   Docker sin red.
4. **Artefactos de GitHub.** Con 90 días de retención y dos workflows
   frecuentes pueden acercarse a los 500 MB.
5. **Cron Triggers de Cloudflare.** El diseño usa 3 de 5.

## 4. Respaldo de producción gratuito

### 4.1 Situación actual [C]

- Supabase Free no incluye respaldos automáticos ni PITR. Supabase
  recomienda a los proyectos Free exportar con regularidad mediante la CLI y
  conservar copias fuera de la plataforma [C].
- Solo existe la exportación parcial `scripts/dev/prod-copy.mjs`
  (2026-12-08). **No es un respaldo integral** (ver `STATUS.md`, «Copia de
  producción sin contraseña»).
- No hay credencial de base de datos de producción localizada.

### 4.2 Análisis de impacto del restablecimiento de la contraseña de PostgreSQL

**No se restablece todavía.** Requiere autorización del propietario.

**Quién usa conexiones directas a PostgreSQL de producción [C, por el código
y los workflows]:**

| Componente | Conexión | ¿Depende de la contraseña de `postgres`? |
|---|---|---|
| Sitio y `/admin` en Vercel | `@supabase/ssr` y `supabase-js` por la API (PostgREST/Auth), con `NEXT_PUBLIC_SUPABASE_URL` y la clave pública | **No** |
| `discover-events.yml` y `verify-commercial.yml` | API, con la clave publicable y el usuario técnico (`SUPABASE_AUTOMATION_*`) | **No** |
| Programador externo (Worker y GitHub App) | Solo la API de GitHub | **No** |
| Trabajo `pg_cron` `radarrisas-archive-expired-events` | Dentro de la base | **No**: lo gestiona Supabase |
| `prod-copy.mjs` y comandos `supabase db query --remote` | Management API, con el token de la CLI | **No** |
| `scripts/test-b3-same-candidate-staging.mjs` | `psql` con `RADARRISAS_STAGING_DB_PASSWORD` | Solo **staging** |
| Variables de Vercel o secretos de GitHub con una URL de base | Ninguna referencia en el código ni en los workflows [C] | Confirmar en los paneles, por nombre y sin leer valores [I] |

**Diferencias con las claves de API [C, documentación de Supabase]:**
- Las claves `anon`/publicable y `service_role`/secreta autentican ante la
  API y no son la contraseña de `postgres`.
- Cambiar esa contraseña «no produce interrupción», y Supabase actualiza
  automáticamente PostgREST, el *pooler* y sus servicios gestionados.
- La documentación no dice expresamente que las claves de API no cambien
  [C]. Que sigan siendo válidas es una inferencia razonable [I], así que se
  comprueba después del cambio.
- Lo que sí se rompe son las conexiones externas que usen la contraseña
  anterior [C]. Hoy no hay ninguna conocida en producción.

**Posibles interrupciones:** ninguna prevista para el sitio, los workflows
ni el programador [I, basado en lo anterior].
- Riesgo residual: un servicio externo no inventariado con la contraseña
  antigua (por ejemplo, un cliente SQL del propietario).
- Mitigación: ejecutar el cambio fuera de los minutos `:13`, `:17` y `:41`
  de los ciclos y comprobar el siguiente ciclo comercial.

**Alternativa sin restablecer la contraseña [I, a validar primero en
staging]:**
- La CLI 3.4.0 acepta `supabase db dump --remote` sin `--password`.
  Entonces puede iniciar sesión con un rol temporal creado por la Management
  API.
- Si funciona, permite un volcado integral sin tocar la contraseña. Pero:
  - crearía un rol en la base, lo que es una escritura en producción;
  - depende del token `LEGACY` de la CLI, ya señalado como riesgo residual.
- Requiere un ensayo en staging y una autorización separada antes de
  considerarla para producción.

**Procedimiento seguro de restablecimiento (borrador; no ejecutar sin
autorización):**
1. Hacer una exportación previa con `prod-copy` y registrar la huella.
   Confirmar en Vercel y en GitHub, solo por nombres, que no existe ninguna
   variable de conexión a la base.
2. Generar una contraseña aleatoria **en el Llavero** sin mostrarla:

   ```bash
   security add-generic-password -a postgres -s radarrisas-prod-db -w "$(openssl rand -base64 36)"
   ```

   El propietario la copia del Llavero al panel de Supabase (*Database* →
   *Reset database password*). Nunca se escribe en el terminal, en un
   archivo, en Git ni en un chat.
3. Comprobar después:
   - el sitio responde 200;
   - `/admin` inicia sesión;
   - el siguiente ciclo comercial programado sale correcto;
   - Healthchecks recibe el ping;
   - la API rechaza a `anon` en las RPC administrativas.
4. El script de respaldo lee la contraseña solo en tiempo de ejecución
   (`security find-generic-password -s radarrisas-prod-db -w`) y la pasa a
   `pg_dump` por `PGPASSWORD`, dentro del proceso. Nunca la pasa por
   argumentos ni la escribe en registros.
5. Rotación: anual, o inmediata si hay sospecha de exposición. Revocación:
   un nuevo restablecimiento.

### 4.3 Qué se puede respaldar y qué no

| Componente | Mecanismo | Clasificación |
|---|---|---|
| Esquemas `public` y `private` (tablas, funciones, restricciones, índices, disparadores, RLS, políticas y ACL) y sus datos | `supabase db dump` (esquema) + `--data-only --use-copy` | **Respaldable** con el volcado |
| Registro de migraciones (`supabase_migrations`) | Volcado de datos | **Respaldable** |
| `auth.users` e identidades (incluidos los hashes de contraseña) | Volcado de datos del esquema `auth` | **Respaldable**. Restaurarlo exige la misma versión de GoTrue; plan B: recrear el único administrador |
| Roles personalizados (`radarrisas_automation`, etc.) | `--role-only` | **Parcial**: el volcado no lleva las contraseñas de los roles con `LOGIN`, que hay que fijar de nuevo [C]. Los roles reservados de Supabase y los globales no se recrean con `pg_dump` |
| Privilegios por defecto y valor de la secuencia | Incluidos en el volcado de esquema y datos [I] | **Respaldable**; verificar en el ensayo |
| Trabajo `pg_cron` | Volcado del esquema `cron` [I] o versionarlo en una migración | **Mecanismo adicional**: versionarlo (pendiente) |
| Vault / pgsodium | La clave raíz nunca va en los respaldos [C]; hoy hay 0 secretos [C] | **No recuperable con el volcado** (irrelevante mientras no haya secretos) |
| Objetos de Storage | No se usa Storage [C]; el volcado solo copiaría metadatos [C] | No aplica |
| Configuración de Auth, claves de API, Realtime, ajustes de base y extensiones, integraciones, red y complementos | No migran con el volcado [C] | **Mecanismo adicional**: lista de comprobación versionada, sin valores |
| Secretos de GitHub, variables de Vercel, Worker de Cloudflare y Healthchecks | Fuera de Supabase | **Mecanismo adicional**: inventario por nombres en `STATUS.md` y procedimientos de carga existentes |
| Contraseñas del usuario técnico y del verificador | Llavero / secretos de GitHub | **No respaldables por diseño**: se rotan |

### 4.4 Respaldo diario automatizado sin costo

- **Ejecutor:** el Mac del propietario con `launchd`, una vez al día. Es
  gratuito y mantiene la credencial fuera de la nube.
  - Si el Mac está apagado, `launchd` ejecuta la tarea al despertar.
  - Un ping a un monitor nuevo de Healthchecks (21 de 20 en el plan gratuito
    → **reutilizar o consolidar** antes) avisa si falta un día.
- **Volcado:** `pg_dump` de la imagen Docker `postgres:17`, como en los
  scripts de staging (no hay `pg_dump` local). Conexión al *pooler* de
  sesión IPv4 [C].
  - Tres archivos: roles, esquema y datos (incluidos `auth` y
    `supabase_migrations`).
  - Después, sumas SHA-256 y una huella de datos comparable con `prod-copy`.
- **Cifrado sin instalar nada:** `openssl smime -encrypt -aes256 -binary`
  (LibreSSL 3.3.6, incluido en macOS) con un certificado propio.
  - El job diario solo necesita la parte pública.
  - La clave privada se guarda fuera del Mac de uso diario (por ejemplo, en
    una memoria externa) y en el Llavero, protegida.
  - Alternativa equivalente: `age`, si se autoriza instalarlo con Homebrew.
- **Destino:** `~/RadarRisas-backups/production/daily/` (`0700`/`0600`) y una
  copia **cifrada** en un almacenamiento personal que ya tenga el
  propietario (iCloud Drive o Google Drive). Nunca en GitHub ni en
  artefactos de Actions.
- **Retención:** 7 diarias, 4 semanales y 6 mensuales, del orden de KB a pocos
  MB.
- **Restauración de prueba:**
  - Semanal automática: descifrar en memoria temporal y restaurar en Docker
    `--network none`, reutilizando la reconstrucción y la comparación de
    huellas de `prod-copy`.
  - Mensual con informe: recuentos, huella de datos, catálogo y `auth`.
  - **Un respaldo que no se ha restaurado no se da por válido.**
- **Objetivos:** RPO de 24 h y RTO de unas horas sobre un proyecto nuevo.
  Recrear la configuración se hace con la lista de comprobación.
- **Alternativa en la nube, sin costo:** el mismo job en GitHub Actions, en
  un repositorio **privado** separado (con minutos incluidos [I]), con la
  contraseña como secreto de entorno y cifrado a clave pública. Solo si el
  Mac no resulta fiable, y con una autorización aparte por la exposición de
  la credencial.

### 4.5 Orden propuesto (cada paso con autorización)

1. **Ahora, sin credenciales nuevas:** programar `prod-copy` a diario en el
   Mac como **exportación provisional** (solo lectura).
2. **Staging:** ensayar el volcado integral y la restauración aislada, y
   probar si `db dump` sin contraseña crea un rol temporal.
3. **Decisión** entre restablecer la contraseña (§ 4.2) o usar el rol
   temporal.
4. **Producción:** primer volcado integral cifrado y su restauración aislada
   comparada. Desde ese momento hay respaldo integral.
5. Versionar el trabajo `pg_cron` y la lista de configuración fuera de la
   base.
6. Activar el job diario y las restauraciones periódicas.

## 5. Condiciones que justificarían un plan superior

| Servicio | Contratar cuando… | Alternativa previa gratuita o más barata |
|---|---|---|
| Vercel Pro (USD 20 al mes) [C] | Vercel considere comercial el proyecto; se active cualquier ingreso; el uso supere ~70 % de un límite Hobby durante dos meses; o haya una pausa | Optimizar imágenes y caché; migración ensayada a Cloudflare o Netlify |
| Supabase Pro (desde USD 25 al mes) [C] | La base supere ~400 MB o el egress ~4 GB al mes; los ingresos lo cubran; o el respaldo gratuito falle en dos simulacros seguidos | Archivar observaciones antiguas; respaldo de § 4.4 |
| PITR de Supabase (USD 100 al mes por 7 días, sobre Pro) [C] | Solo con un volumen y unos ingresos muy superiores | Respaldo diario |
| Healthchecks Supporter (USD 5 al mes) [C] | Más de 20 monitores o más historial | Consolidar monitores |
| Cloudflare Workers Paid [I] | Más de 5 Cron Triggers o más de 10 ms de CPU | Agrupar ciclos |
| Almacenamiento de GitHub | Más de 500 MB de artefactos | Reducir la retención o el tamaño |

Regla general: un plan de pago se propone solo cuando los ingresos de los
últimos meses lo cubran, o cuando la seguridad, la estabilidad, la
recuperación o las condiciones del proveedor lo exijan sin alternativa
gratuita razonable. Siempre requiere autorización expresa.

## 6. Revisión mensual

El primer día hábil de cada mes:

1. **Consumo:** anotar en el § 2 las cifras de Vercel (*Usage*), Supabase
   (tamaño y egress), GitHub (artefactos), Cloudflare y Healthchecks.
2. **Condiciones:** revisar precios y términos de cada proveedor. Hay que
   volver a verificar la elegibilidad de Vercel Hobby.
3. **Tráfico frente a ingresos y costos:** registrarlos en la tabla del § 5
   del plan de analítica.
4. **Respaldo:** fecha del último volcado y de la última restauración de
   prueba correcta.

## 7. Verificación de fuentes oficiales (2026-12-08)

| Tema | Resultado | Fuente |
|---|---|---|
| Vercel Hobby, uso comercial | [C] «personal or non-commercial use». «Comercial» no se define y ni los anuncios ni la afiliación se mencionan. La guía de uso comercial devuelve 404 | [Términos](https://vercel.com/legal/terms) (actualizados el 2026-10-19), [Fair Use Guidelines](https://vercel.com/docs/limits/fair-use-guidelines), [Hobby](https://vercel.com/docs/plans/hobby), [precios](https://vercel.com/pricing) |
| Supabase Free | [C] Límites del § 2; sin respaldos ni PITR; pausa semanal; IPv6 directa e IPv4 por el *pooler* | [Precios](https://supabase.com/pricing), [respaldos](https://supabase.com/docs/guides/platform/backups), [conexiones](https://supabase.com/docs/guides/database/connecting-to-postgres), [backup y restauración con la CLI](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore), [roles y contraseña](https://supabase.com/docs/guides/database/postgres/roles) |
| GitHub Actions, repositorio público | [C] Ejecutores estándar gratuitos; 500 MB de artefactos; 6 h por job; 20 jobs simultáneos; 90 días de retención por defecto | [Facturación](https://docs.github.com/en/billing/managing-billing-for-your-products/managing-billing-for-github-actions/about-billing-for-github-actions), [límites](https://docs.github.com/en/actions/reference/limits), [artefactos](https://docs.github.com/en/actions/managing-workflow-runs-and-deployments/managing-workflow-runs/downloading-workflow-artifacts) |
| Cloudflare Workers Free | [C] 100.000 peticiones al día, 10 ms de CPU y 5 Cron Triggers | [Precios](https://developers.cloudflare.com/workers/platform/pricing/), [límites](https://developers.cloudflare.com/workers/platform/limits/), [acuerdo](https://www.cloudflare.com/terms/) |
| Healthchecks.io | [C] Hobbyist gratuito con 20 monitores; los Términos no tratan el uso comercial | [Precios](https://healthchecks.io/pricing/), [Términos](https://healthchecks.io/terms/) |
| Ley 21.719 | [C] La Ley 21.855 (publicada el 2026-11-23) sustituye la entrada en vigor por el **15 de octubre de 2027**. Hasta entonces rige la Ley 19.628. El alcance concreto de las obligaciones para RadarRisas **no se ha evaluado jurídicamente** | [Ley 21.855, BCN](https://www.bcn.cl/leychile/navegar?idNorma=1230520), [Ley 21.719, BCN](https://www.bcn.cl/leychile/navegar?idNorma=1209272) |
| Netlify Free, uso comercial | [I] Admitido según su blog y su soporte; términos vigentes no leídos | [Blog](https://netlify.com/blog/introducing-netlify-free-plan), [soporte](https://answers.netlify.com/t/can-we-use-netlify-free-plan-for-commercial-purposes/41545) |
