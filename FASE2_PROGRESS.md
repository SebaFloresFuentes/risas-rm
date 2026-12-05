# Fase 2 P0 — avances locales

> Histórico; estado vigente en [STATUS.md](STATUS.md).

Rama: `codex/fase2-p0`. Producción no modificada.

## Comedy Pass

La página regional expuso 15 fichas: una de Comedy Restobar y tres de Palermo.
La tienda general contiene 128 productos únicos en 11 páginas de 12 (la última
con 8). Los productos de Comedy Restobar aparecen también fuera de la categoría
Santiago; filtrar solo por dicha categoría excluiría funciones. Se incorporó el
recorrido de la tienda y la lista regional, con deduplicación por URL y límite
de páginas; la clasificación geográfica posterior sigue siendo obligatoria.
Los años que no aparecen en las fichas permanecen sin confirmar.

La extracción anterior terminó por una interrupción manual de la sesión; no
hay evidencia de timeout como causa. La nueva ejecución guarda cada ficha en
`data/comedypass-checkpoint.json` (ignorado por Git), mediante reemplazo atómico.
Se probó una interrupción tras 24 fichas y la reanudación con
`COMEDYPASS_RESUME=true node scripts/discover-comedypass.mjs`.
`COMEDYPASS_BATCH_SIZE` admite valores de 1 a 20; las solicitudes siguen siendo
secuenciales, con pausa y reintentos acotados. Una ejecución sin RESUME inicia
un checkpoint nuevo. Las fechas de publicación y modificación no son evidencia
del año de la función.

Pendiente: completar el recorrido completo, cuantificar funciones por recinto y
comparar con la cartelera regional, pruebas específicas y evaluar metadatos de
fecha verificables. Los resultados no se han aplicado a staging ni producción.

## Resultado del recorrido completo

Finalizó con 12 páginas (regional y 11 de tienda), 128 fichas únicas y cero
errores de detalle. El feed clasificó 87 en RM, 18 fuera y 23 sin confirmar;
128 fechas quedaron sin año. Recintos identificados: Comedy Restobar 67,
Palermo 4, Distrito 04 4, Happy People 4, Gales 6030 3, Club Suizo 2,
otros identificados 7 y sin identificar 37. La disponibilidad extraída fue 104
`available`, 15 `sold_out` y 9 `unknown`; requiere revisión de evidencia antes
de utilizarse comercialmente. Los 128 precios del checkpoint anterior son nulos.

Se verificaron precios visibles de $12.000 y $15.000 en dos fichas. El selector
anterior omitía el bloque Elementor; se agregó un selector y una prueba unitaria.
No se ha reprocesado el catálogo para medir precios con el nuevo selector. Los
metadatos de publicación/modificación no demuestran el año del espectáculo.
El feed conserva 110 fichas para verificación, pero la auditoría posterior solo
procesa candidatos completos y no las ingresa a la bandeja: es una brecha
pendiente, no una integración terminada. La auditoría dry-run leyó 22 eventos
publicados y no encontró candidatos completos nuevos; no escribió en Supabase.
Pasaron 12 tests existentes/ampliados, ESLint, TypeScript y `git diff --check`.
Faltan pruebas dedicadas a paginación, checkpoint, geografía e idempotencia,
validación de precios sobre todas las fichas y revisión de disponibilidad.

## Inferencia temporal — avance local sin integración

Se agregó `scripts/lib/date-hypothesis.mjs` con pruebas para año explícito,
cambio de año en Santiago, validez de calendario, día de semana y ausencia de
evidencia de cartelera vigente. Devuelve `confirmed`, `inferred` o `ambiguous`;
la hipótesis requiere revisión humana. Todavía no se conecta al feed ni se ha
definido cómo demostrar que una ficha concreta pertenece a cartelera vigente.
La RPC de ingesta actual exige artista, recinto, comuna, fecha y hora: incorporar
incompletos requiere un cambio coordinado de RPC y panel, validado en staging.
El checkpoint guarda datos extraídos pero no HTML, por lo que reprocesar precios
requiere consultar las fichas de nuevo. No se ha ejecutado ese reprocesamiento.
Tras este avance pasaron 15 tests, ESLint, TypeScript y `git diff --check`.

## Conexión de fechas e inicio de actualización comercial

El feed calcula una hipótesis únicamente para una cartelera completa obtenida
en las últimas 24 horas; conserva `dateStatus=inferred`. El normalizador incluye
una advertencia editorial y el plan comercial excluye las fechas inferidas para
evitar asociar observaciones a eventos publicados equivocados. Un ensayo local
de solo lectura produjo 128 fechas inferidas y 50 candidatos completos en
dry-run; 32 registros auditados requieren completar otros datos. No se escribió
en Supabase. La prevención de reaparición de eventos históricos aún requiere
comprobación frente al archivo antes de considerar segura la ingesta automática.

Para el reprocesamiento de precios, `COMEDYPASS_REFRESH=true` utiliza un
checkpoint independiente e ignorado por Git. Reanudar con
`COMEDYPASS_REFRESH=true COMEDYPASS_RESUME=true node scripts/discover-comedypass.mjs`.
El checkpoint original permanece intacto. Pendiente: procesar las 128 fichas,
verificar cobertura comercial y ensayar las nuevas rutas con fixtures.

## Actualización comercial y protección de historial

El checkpoint independiente terminó: 128 fichas, cero errores, 126 precios
detectados; 104 observaciones `available`, 15 `sold_out` y 9 `unknown` (estados
extraídos, pendientes de revisión de evidencia). El checkpoint original se
conserva. Con el catálogo actualizado, el dry-run lee 22 eventos publicados y
genera 50 candidatos completos con año inferido; los 50 quedan bloqueados como
`inferred_date_history_unverified`, porque el lector público no puede contrastar
el archivo ni las decisiones privadas. No se conocen aún los realmente nuevos.
El plan no aplica observaciones comerciales usando fechas inferidas.

La tabla de candidatos admite valores nulos y el panel existente ya permite
editarlos; `publish_event_candidate` exige los campos obligatorios antes de
publicar. Falta una RPC de ingesta segura para incompletos y un control de
historial privado validado en staging. No se ejecutaron migraciones ni
escrituras en producción. El commit sigue pendiente de pruebas de integración.
La prueba PostgreSQL efímera pasó tras iniciar Docker: los rechazos anónimo y
no autorizado se verificaron. También pasaron 16 pruebas unitarias, ESLint,
TypeScript, `git diff --check` y el build Webpack. El bloqueo conservador no
equivale a consultar el historial: la comprobación privada y staging siguen
pendientes antes de habilitar la ingesta de fechas inferidas.

## RPC de clasificación histórica — borrador en staging

`202611260001_classify_candidate_history.sql` crea una RPC restringida que
devuelve únicamente categorías conservadoras al comparar URLs de eventos,
archivo y candidatos. Una URL anterior se deriva a revisión, incluso si cambia
el año. `no_url_match` no demuestra que una función sea nueva: falta comparar
identidades alternativas y conectar la clasificación al pipeline. La RPC no
habilita la ingesta de los 50 candidatos, que siguen bloqueados.

Prueba PostgreSQL local: una URL previamente rechazada permanece bloqueada con
otro año; se rechazó la ejecución anónima. En staging
`stckxqupsgcaifpwpshv` se aplicó el SQL directamente y se comprobó que anon no
tiene EXECUTE, el rol técnico sí y ese rol no tiene SELECT en candidatos. Una
transacción de solo lectura bajo el rol técnico devolvió `no_url_match` para
una URL sintética. **La versión no está registrada en el historial de migraciones
de staging**, pues se aplicó mediante `db query`; reconciliar antes de usar
`db push`. No se ha probado todavía mediante JWT real ni en producción.

Actualización: se comparó la definición instalada con la migración y se
registró `202611260001` como aplicada en el historial de staging; `migration
list` confirma concordancia. No se ejecutó `db push`. La nueva migración local
`202611260002` añade coincidencia conservadora por artista, recinto y día/mes
entre años; no declara nuevo un registro sin coincidencia. Pasó la prueba local
PostgreSQL, pero aún no está aplicada en staging ni conectada al pipeline y no
se ha probado con JWT real. Los 50 candidatos siguen bloqueados; no se ha
realizado ingesta ni verificación del panel de staging para esta entrega.

Pendiente: categorías precisas y comprobación por identificadores alternativos,
pruebas completas, RPC para ingesta incompleta, panel e idempotencia en staging;
no se ha clasificado el historial real de producción ni se debe habilitar la
escritura de fechas inferidas sin completar esa validación.

## Entrega A — resultado parcial de staging

La migración `202611260002` se aplicó mediante `db push` al proyecto de staging
`stckxqupsgcaifpwpshv` después de un dry-run que mostró solo esa versión;
`migration list` confirmó su registro. La RPC v2 respondió usando un JWT real
de `radarrisas_automation`. El pipeline clasifica antes de escribir y conserva
una advertencia editorial; un fallo de clasificación impide esa ingesta.

Con los 50 candidatos ya normalizados, la primera ejecución insertó 50 y la
segunda devolvió 50 `existing_candidate`, sin errores. Consulta de staging:
50 `pending`, 50 con aviso de año inferido, 13 con aviso de posible
coincidencia, 0 con evento publicado. La cuenta administradora de prueba pudo
leer las 50 filas con HTTP 200; no se ha comprobado aún el panel visualmente.
No se consultó ni modificó el historial de producción. Pasaron las 16 pruebas
unitarias actuales, prueba PostgreSQL local, ESLint, TypeScript, build Webpack
y `git diff --check`. Faltan pruebas dedicadas del pipeline de clasificación,
paginación y checkpoint, además de verificar la interfaz real del panel; no
considerar todavía aprobada la entrega ni hacer push.

## Revisión visual y comuna — pendiente de corrección

El panel local conectado a staging mostró 50 pendientes, datos de fecha,
recinto, precio, enlaces y el editor. Las advertencias se ven dentro de las
notas editoriales al desplegar el editor. Se detectó una discrepancia: la
dirección `Providencia, Santiago` se había normalizado como comuna Santiago.
Una consulta de solo lectura encontró 38 candidatos pendientes de staging con
`Providencia` en la dirección y `Santiago` en comuna. Se corrigió la regla
local para preferir una comuna específica frente a la ciudad Santiago; no se
han alterado los candidatos ya insertados ni verificado todos los casos.
Faltan pruebas de la regla, paginación y checkpoint, capturas guardadas de
escritorio/móvil y validación completa antes del commit de entrega A.

Actualización: se verificaron individualmente las 38 direcciones (36 de Comedy
Restobar y 2 de Palermo) y se corrigió solo `comuna` a Providencia en staging,
en una transacción que comprobó los otros campos salvo `updated_at`. Una segunda
ingesta devolvió 50 `existing_candidate`, sin errores; siguen 50 pendientes,
50 notas de año inferido, 13 avisos de coincidencia y 0 publicaciones. El panel
recargado muestra Providencia. Se confirmó que el catálogo contiene 52 comunas.
Quedan pendientes las pruebas específicas de geografía, paginación y checkpoint
y guardar las capturas de escritorio y móvil; no considerar la entrega cerrada.

Actualización de cierre: añadidas pruebas locales con fixtures para geografía,
paginación y recuperación atómica de checkpoint. Pasaron 21 tests, PostgreSQL
local, ESLint, TypeScript, build Webpack y `git diff --check`. La consulta de
staging confirmó 50 pendientes, 50 notas de año inferido, 13 avisos de posible
coincidencia, 0 publicaciones y 0 direcciones Providencia con comuna Santiago.
Se observó el panel móvil y sus avisos en el editor, pero aún no se han guardado
las capturas de escritorio y móvil solicitadas; la entrega sigue abierta.

## Cierre autorizado de entrega A

El administrador autorizó cerrar la entrega A sin capturas guardadas; quedan
como documentación pendiente. El commit local se identifica con
`git log --grep='^feat: integrate Comedy Pass discovery and historical candidate validation$'`.
Antes del despliegue definitivo permanece pendiente auditar la evidencia de
disponibilidad comercial. Este cierre no autoriza cambios en producción.
Commit local de entrega A: `5215a94`.

## Entrega B — en curso

La migración `202611260003` se aplicó exclusivamente en staging tras comprobar
que el dry-run contenía solo esa versión. Añade una RPC restringida para crear
candidatos incompletos pendientes. PostgreSQL local pasó la prueba de inserción,
rechazo de región desconocida e idempotencia. Con JWT técnico real en staging,
una ficha sintética se insertó y la segunda ejecución devolvió el mismo ID;
el administrador la leyó y la RPC de publicación rechazó la ficha incompleta
con HTTP 400. La ficha sintética permanece en staging como pendiente, identificada
como `PRUEBA STAGING NO PUBLICAR`; no se publicó ni eliminó.

Pendiente antes de finalizar: incorporar una verificación histórica y de
deduplicación integral, conectar auditoría/normalización/plan a la RPC, admitir
el guardado parcial desde el panel, comprobar datos geográficos y advertencias,
probar permisos, edición e idempotencia en staging y ejecutar todos los tests y
build. La RPC es un avance, no se considera lista para producción.

### Validación de entrega B

La auditoría incorpora fichas incompletas con evidencia de RM; el normalizador
conserva nulos y título original, y el plan usa clasificación histórica antes
de la RPC restringida. La migración `202611260004` agrega la comprobación en la
frontera SQL; `003` y `004` están registradas en staging, no en producción.
El panel permite guardar parcialmente e indica los campos pendientes de publicar.

Del feed existente, 40 acciones incompletas de Comedy Pass fueron evaluadas:
37 insertadas como pendientes y 3 retenidas para revisión histórica o de URL.
En una segunda ejecución las 40 se retuvieron por historial existente, sin
duplicados ni errores. Siguen 50 candidatos completos anteriores, 37 incompletos
del catálogo, 18 fichas fuera de RM y 23 de región no confirmada en el feed.
Tres coincidencias no se presentan como duplicados confirmados. Las pruebas
sintéticas de staging añadieron candidatos y eventos de ensayo; el registro
`PRUEBA STAGING NO PUBLICAR` permanece pendiente y no publicado.

La prueba con JWT real verificó edición parcial, rechazo de publicación
incompleta y aprobación controlada de una ficha sintética independiente. El
panel local de staging confirmó el guardado parcial tras recargar. PostgreSQL
local probó idempotencia y conservación de correcciones editoriales; la cuenta
anónima y roles no autorizados fueron rechazados. Pasaron 21 tests, ESLint,
TypeScript, build Webpack e integración PostgreSQL y staging. La evidencia de
disponibilidad comercial continúa pendiente antes de cualquier despliegue.
El identificador del commit de esta entrega se consulta con
`git log -1 --format=%h --grep='^feat: support incomplete event candidates and editorial review$'`.
Commit local de implementación de entrega B: `56de8f8`.

## Fuentes restantes

- Palermo: implementar y contrastar su cartelera pública.
- Ticketéalo y Club San Miguel: implementar y contrastar; el sitio de Club San
  Miguel consulta un endpoint público `/api/shows` del proveedor de su web.
- Pendientes integración, cobertura, regresión visual y validación en staging.

## Auditoría comercial Comedy Pass — 27 de noviembre de 2026

Se consultaron 128 fichas, sin fallos, usando un checkpoint local separado.
Antes: 104 `available`, 15 `sold_out`, 9 `unknown`. Después: 0 confirmadas,
128 `unknown`, todas por año de función sin verificar. Las 119 clasificaciones
anteriores son insuficientemente sustentadas; no se afirma que todas fueran
fácticamente incorrectas. Una muestra mostró que el selector antiguo tomaba el
primer sector de un producto agrupado. Los 126 precios observados proceden del
bloque del producto principal, pero ninguno tiene año de función confirmado;
no se aplican a espectáculos publicados sin identificar la función. Los dos
precios restantes no se detectaron con evidencia suficiente.

En staging la prueba sintética `9cea796b-7038-463e-a33c-3df59674ff64`
verificó agotamiento, reposición, errores y conservación editorial. Los 50
candidatos completos y 37 incompletos reales siguieron pendientes. Los registros
sintéticos no deben transferirse a producción. Al momento de la auditoría se
identificaron por `source_url` o `ticket_url` bajo `https://example.com/`:

- Candidatos: `15fca2a0-ed81-4c4e-9f17-e64dc2dd66ac`, `53138f9b-0c9a-4195-8f09-5e5e042c3b67`, `68a3f2ad-4c47-4f84-ba04-d4f38f7cf472`, `99dbf999-3ae1-4d56-88a4-13ce1d709973`, `9a904b3b-40e7-4a4e-b5b6-4ae45f4c4283`, `a6b2e3ba-20cc-4527-96ae-4f98bce0ba99`, `abe6e3f7-f824-4623-9175-197dd144e260`, `c06edcac-891a-4266-8021-3cd43e59c9f2`, `da3b89a4-3a92-4c42-b632-51be8420f638`, `eb6e6694-2357-4994-922b-593e708a5170`.
- Eventos: `21c51df4-2047-4b32-81c4-fc4c4133ffb4`, `263179da-ebbf-462a-9b3e-324d680524f5`, `49a9df3b-8be8-4d2c-9d34-de252a45c42a`, `4f549078-9c4c-4e9e-ae1b-a29e601caff2`, `57cfa8f9-32eb-4169-82bd-f31fd2207618`, `abe54f76-a43c-4c27-b2ba-2b262cd0c2e3`, `be613bb4-d62d-41ac-943c-0dccc81d1442`, `ed9e682b-5b81-4cc1-99df-5aa89be28434`.

Este inventario refleja una consulta puntual, no una autorización para migrar
datos de staging. Los registros sintéticos no se eliminan automáticamente.

## Club San Miguel — integración en curso

El endpoint público usado por la cartelera oficial devolvió 26 registros activos:
25 `Stand Up` y un `Show en Vivo` excluido de la integración. La respuesta es
un arreglo sin paginación expuesta. Las fichas de stand-up quedaron en el feed;
se detectaron una discrepancia entre hora de cartelera y URL y dos precios `$0`
que requieren verificación. La disponibilidad se conserva `unknown`.

El dry-run de staging produjo 4 candidatos completos y 21 incompletos. Una
primera ingesta aislada de Club San Miguel insertó 25 pendientes y la repetición
devolvió 4 existentes y retuvo 21 como coincidencias históricas, sin errores.
Los 87 candidatos pendientes de Comedy Pass se conservaron.

**Bloqueo de calidad:** Mey Zamora aparece como candidata de ambas fuentes para
el 11 de diciembre a las 22:30. En Comedy Pass el recinto quedó nulo, por lo
que la clasificación histórica no detectó la posible duplicidad. Ambos registros
permanecen pendientes; no se eliminó ni publicó ninguno. Debe mejorarse y
probarse la coincidencia entre fuentes con recinto ausente antes de cerrar la
integración o autorizar su despliegue. No se ha realizado commit de esta fase.

Pasaron 26 pruebas unitarias y ESLint. TypeScript encontró duplicados generados
en `.next/types` (`routes.d 2.ts` y `routes.d 3.ts`); se requiere resolverlos
sin perder datos y repetir los controles completos. Faltan validación visual
del panel y pruebas específicas de deduplicación e idempotencia entre fuentes.

### Continuación: coincidencias entre fuentes

La búsqueda de solo lectura por los dos primeros términos del título, fecha y
hora detectó una pareja: Mey Zamora, 11 de diciembre, 22:30. No es una auditoría
exhaustiva de alias. Ambas fichas siguen pendientes, conservan sus IDs y tienen
una advertencia añadida a sus notas; la fecha de Comedy Pass es inferida. La
ficha de Ticketéalo confirma fecha y hora, pero no permite asumir por sí sola
que las dos entradas son idénticas. El panel local conectado a staging muestra
ahora la advertencia junto a las acciones de aprobación.

La migración `202611270001_cross_source_candidate_history.sql` se aplicó y
registró únicamente en staging después de probarla en PostgreSQL local. La
RPC con JWT técnico real devolvió `possible_match` para un caso con recinto
ausente y año diferente. Se conserva el bloqueo ante errores de la consulta.
El criterio de dos palabras es conservador y todavía no resuelve todos los
alias ni garantiza la clasificación general entre fuentes.

La cartelera conserva dos precios cero como desconocidos; Ticketéalo indica
gratuidad para esos casos, pero no se modificaron los candidatos sin revisión.
La hora de Beno continúa en conflicto entre el título de la URL y el detalle.
No se han publicado ni eliminado esas fichas.

Se apartaron 27 copias generadas de `.next/types` en
`/tmp/radarrisas-next-types-o14gjV`; no se observó compilación concurrente y
la causa de las copias no se confirmó. `.next` está ignorado por Git. Pasaron
31 tests, integración PostgreSQL local, ESLint, TypeScript, build Webpack y
`git diff --check`. La modificación visual fue comprobada en el panel de
staging y el build Webpack se repitió después de aplicarla.

En ese momento el cierre estaba pendiente de proteger la publicación, ampliar
las pruebas y repetir las comprobaciones; los resultados posteriores constan a
continuación. Las migraciones aún no se han aplicado a producción.

### Protección de aprobación y validación en staging

La migración `202611270002_guard_candidate_publication.sql` se aplicó solo a
staging tras prueba local y dry-run. Conserva la RPC anterior sin posibilidad
de saltar el control y agrega una confirmación editorial explícita. Una
transacción serializa las aprobaciones, bloquea coincidencias confirmadas y
mantiene como revisión las fechas inferidas y coincidencias inciertas. Los
horarios distintos no se confirman como duplicados. El rol anónimo y la
identidad técnica no pueden aprobar ni invocar la función interna.

La migración incremental `202611270003_shared_ticket_url_is_not_identity.sql`
evita considerar una URL compartida como identidad suficiente sin comprobar
también artista y recinto. Se aplicó exclusivamente a staging.

Las pruebas reales usaron tres lotes sintéticos de staging, con prefijo
`https://example.com/staging-club-qa/`. Cada lote validó aprobación normal,
confirmación explícita, dos solicitudes concurrentes (una publicación y un
duplicado rechazado), otro horario, permisos e idempotencia. El segundo lote
además comprobó que la reingesta conserva una corrección administrativa.
La repetición del plan de Club examinó 25 acciones: 4 candidatos existentes,
21 retenidos por historial, cero errores y ninguna ficha nueva. La huella de
las 112 fichas reales permaneció `3735fd84113c0529d01300f746edf346`; siguen 87
de Comedy Pass y 25 de Club, pendientes.

Inventario sintético exclusivo de staging (nunca transferir a producción):

- Candidatos: `2a3528e3-ba5a-4d0e-817f-e3b3f7af7f02`, `ca980210-6a2a-4784-93f3-96082c1a67be`, `5205daaf-c514-4962-82ba-03811d0709d0`, `9db8a1c8-61ee-46e0-8def-97cf4bba0a64`, `621bfcba-1f26-4981-8d71-900cd7c89bb9`, `029e2b46-ea11-4236-a706-13eb7f0b597a`, `337fb278-71be-4ae0-b858-ee1f176bd23e`, `d915065b-ee5f-43f7-a0d4-77f0e4fc6bce`.
- Eventos: `233324ce-920b-4379-b733-2d77fe78809f`, `9b9cd796-9850-4c1b-b277-598e156d3ecc`, `29b7d623-5f2c-465e-98fa-a152481219f9`, `16033f3b-58eb-48c7-821f-86b987bfe31b`, `e5529442-9d19-4bc8-a5f9-4b6d1bf688a0`, `84b59786-11bb-4fa0-bb3f-c5425681e649`.

Lote adicional tras la migración final: candidatos
`60f0e301-4959-4b9a-9fde-8169ba9c070c`, `357b0366-257b-4a31-95d7-3af520fc6c21`,
`9d2c99ed-3be9-4ba1-bf0a-24367fe75f7b`, `16bb7eeb-e807-4cb4-8d8a-bbad6dca547d`;
eventos `a8276508-4b91-4f7b-93b4-c14ee39a3b86`,
`4fba7278-bc88-4603-bf0a-1e825fffe706` y `a70e9fdc-64ef-4642-b3d6-503e12fc69a0`.

La comparación por día, hora y título normalizado, incluyendo tildes y
puntuación, encontró la pareja de Mey Zamora ya advertida. Una inspección de
las 11 parejas de igual fecha y hora no encontró otra coincidencia evidente;
no hubo URLs de compra iguales para fecha y hora. Los alias no verificados y
las coincidencias de artistas no explícitos continúan siendo una limitación;
ninguna ficha se fusionó ni se eliminó.

La suite final incluye 33 pruebas unitarias, integración PostgreSQL con
aprobaciones concurrentes, ESLint, TypeScript y build Webpack secuencial.
La integración queda preparada y validada en staging; sus migraciones todavía
no están aplicadas a producción y requieren un proceso de despliegue autorizado.
El commit de implementación se identifica con
`git log -1 --format=%h --grep='^feat: integrate Club San Miguel event discovery$'`.
Commit local de implementación: `bac19be`.
Tras el build secuencial reaparecieron cuatro copias `page 2.ts`/`layout 2.ts`
en `.next/types`. Se apartaron sin borrar código en
`/tmp/radarrisas-next-final-EImRq2`; la causa continúa sin confirmar y los
archivos generados no están versionados.

## Ticketéalo — integración y validación en staging

El calendario público entrega un único conjunto React Flight con 38 fichas de
noviembre a enero; la portada muestra las mismas 38 URL. Se procesaron 38 de 38
sin errores. El parser no ejecuta JavaScript remoto ni guarda HTML crudo;
conserva resultados sanitizados en un checkpoint ignorado por Git. La búsqueda
requiere evidencia explícita de comedia en el título o descripción de la
propia función: 10 fichas la proporcionaron, 28 quedaron sin categoría
confirmada, no se consideran descartes definitivos. De las 10, nueve tienen
evidencia de RM y una corresponde a La Serena. Ocho de las diez identifican
Club San Miguel, una Bar Inkubiertos y una tiene recinto sin confirmar.

Funciones con evidencia de comedia por fecha: 27/11: 2 (una fuera de RM),
28/11: 2; 01/12: 1; 02/12: 1; 03/12: 1; 11/12: 1; 19/12: 1; 09/01/2027: 1.
Los nueve casos RM identifican San Miguel mediante dirección o título de la
función; uno no identifica su recinto en los datos estructurados. El primer plan
incluyó ocho acciones y detectó una repetición local. Se ajustó la normalización
para no descartar por URL compartida; el plan final incluye nueve acciones para
clasificación histórica. Cuatro ingresaron a revisión pendiente en staging; la
repetición final retuvo ocho y reconoció una candidata existente, sin crear
duplicados.
No se publicaron candidatos reales. Los 87 de Comedy Pass y 25 de Club siguen
pendientes, con huella íntegra `3735fd84113c0529d01300f746edf346`.

La fuente declara `InStock` en JSON-LD incluso cuando Felipe Avello muestra la
función completamente agotada. La extracción comercial ignora ese estado
genérico y exige la ficha visible de la función, fecha y hora coincidentes y
un formulario y opciones de entrada habilitados, o el texto explícito de
agotamiento de toda la función. Entre las diez fichas de comedia se observaron
nueve disponibles y una agotada. Se observaron siete precios mínimos, dos de
ellos con gratuidad explícita, y diez cargos visibles; la cifra incluye la
ficha de La Serena. Las opciones sin importe impiden confirmar el mínimo.
Pato Baeza ofrece entrada individual de $4.000 y una opción para parejas sin
precio visible: su candidata nueva en staging quedó con precio nulo y nota de
revisión. Beno Espinosa conserva el conflicto entre 22:00 y 22:30 y estado
desconocido. Fallos o evidencia insuficiente conservan el último estado
confirmado; `limited` requiere texto explícito de últimas entradas.

La prueba comercial usó únicamente el evento sintético de staging
`a8276508-4b91-4f7b-93b4-c14ee39a3b86`, ya inventariado arriba, con
observaciones de prefijo `staging-ticketealo-qa-` y fuente
`https://example.com/staging-ticketealo-qa`: agotado, timeout desconocido y
reposición confirmada. Ninguno de esos datos debe transferirse a producción.
La RPC reportó `restocked` y la lectura final confirmó `available`.

Se verificó visualmente el panel local conectado a staging: cuatro candidatas
de Ticketéalo aparecen pendientes con advertencias y edición disponible. Pasaron
43 pruebas unitarias, integración PostgreSQL con concurrencia, ESLint,
TypeScript, build Webpack secuencial y `git diff --check`. No aparecieron nuevas
copias en `.next/types` tras ese build. Limitaciones: el payload Flight y los
selectores de compra pueden cambiar; no se inventan categorías, recintos,
precios de opciones opacas ni disponibilidad ante errores. Las migraciones de
Club y esta integración no se han desplegado en producción.

### Bloqueo de cierre: URL compartida

La integración Ticketéalo **no está cerrada ni tiene commit**. La inspección
final de staging confirmó que `event_candidates_unique_ticket_datetime_idx`
impide guardar dos candidatos con la misma URL, fecha y hora, aunque sus
identificadores de origen u otros datos indiquen funciones distintas. Además,
la clasificación histórica `v1` devuelve `existing_or_review` por URL y la
RPC de candidatos incompletos retiene ese resultado antes de la revisión
editorial. Las pruebas del extractor y la normalización local conservan tales
fichas, pero esto no demuestra que puedan ingresar ambas al panel.

Resolverlo requiere coordinar identidad de origen, índice, RPC de ingesta y
protección histórica/idempotencia con pruebas nuevas en PostgreSQL y staging;
no basta quitar el índice, pues podría debilitar la deduplicación y reactivar
eventos históricos. No se alteró este índice ni se ejecutó una migración para
sortearlo. Los cuatro candidatos nuevos de Ticketéalo continúan pendientes en
staging y las demás validaciones realizadas se mantienen como avance parcial.

### Identidad de origen: preparación transversal, aún sin cierre

Se verificaron las dependencias antes de modificar staging: el normalizador
perdía los identificadores de ficha; el plan utilizaba URL y horario como
clave; la RPC completa también rechazaba una URL y horario ya publicados; la
RPC incompleta aplicaba clasificación histórica por URL; y el índice heredado
impedía dos candidatos con la misma URL y horario. La aprobación tiene su
propia protección serializada, que debe conservarse. La deduplicación de una
función y la identidad del registro de origen no son equivalentes.

En la auditoría de staging había 138 candidatos, todos con `discovery_key`,
ninguna colisión de esa clave y 16 relaciones de publicación. El feed local
contenía 34 fichas de Club y Ticketéalo con identificadores de origen, sin
colisiones por identificador y función. Las 29 fichas pendientes de esas dos
fuentes encontraron una coincidencia única en el feed por proveedor, URL,
fecha y hora; esto es evidencia para revisión, no prueba suficiente por sí
sola para asignar retrospectivamente un ID a un registro heredado.

La librería local `scripts/lib/source-record-identity.mjs` separa la clave de
origen de la fecha y hora de función; URL sin ID es alternativa débil y exige
revisión. Se probó que precio, disponibilidad y título no cambian la clave, y
que dos IDs con una URL y horario comunes siguen siendo distintos. El
normalizador ahora propaga `source_id` solo para Club y Ticketéalo: en Comedy
Pass el campo homónimo anterior identifica al proveedor, no a la ficha.
La clave nueva todavía no se utiliza para autorizar ninguna escritura.

La migración aditiva `202611270004_prepare_source_record_identity.sql` pasó
PostgreSQL local y se aplicó únicamente a staging tras verificar el dry-run.
Añade columnas de origen y un índice único de origen/función, conservando
intacto el índice heredado de URL, las RPC y todos los datos. Una transacción
de prueba revertida en staging comprobó ambos índices, sin registros de prueba
persistentes. La huella de los 112 candidatos previos, calculada excluyendo
las dos columnas nuevas todavía nulas, sigue siendo
`3735fd84113c0529d01300f746edf346`. La estrategia de recuperación está en
`supabase/IDENTITY_MIGRATION_ROLLBACK.md`.

Al contrastar las nueve acciones de Ticketéalo contra staging por URL y fecha
se observan cuatro registros pendientes de la propia fuente y cinco de Club
San Miguel, todos ya accesibles en revisión; esta correlación no demuestra por
sí sola identidad en futuros casos de URL compartida. Las 28 fichas sin
categoría confirmada permanecen sin clasificar.

**Bloqueo abierto:** el índice aditivo solo protege registros a los que se
asigne un ID; no sustituye aún la protección de URL para candidatos heredados
sin ID. Eliminar el índice anterior sin resolver esa transición, las RPC y la
reconciliación de identidades podría crear duplicados o reactivar históricos.
No se han cambiado las RPC ni retirado el índice heredado; no se considera
cerrado Ticketéalo y no se han creado los commits solicitados. Si una URL se
reutiliza con datos indistinguibles y sin ID de origen verificable, no existe
una clave determinista que pueda demostrar cuál es la función: ese caso debe
conservarse explícitamente para revisión, no fusionarse ni inventar identidad.

### Continuación: identidad transversal validada en staging

El bloqueo descrito arriba quedó resuelto localmente y en staging. Se aplicaron
las migraciones `202611270004` a `202611270018` exclusivamente al proyecto
`stckxqupsgcaifpwpshv`. Antes de sustituir el índice de URL se validaron en
PostgreSQL local y staging el índice único de origen/función, la guarda
serializada para registros heredados y la revisión administrativa de
identidades débiles. La migración `010` se aplicó con `db query` y se registró
después en el historial; las restantes se aplicaron mediante dry-run y push
dirigidos explícitamente a staging. Nunca se ejecutó `db push` en producción.

La ingesta con ID verificado usa una RPC restringida e idempotente y la
clasificación distingue registro conocido, URL compartida, URL reutilizada,
función confirmada, posible coincidencia e histórico confirmado. La fecha y
hora originales de la fuente se guardan separadas de los campos editoriales;
corregirlos manualmente no crea otra candidata en la reingesta. Se conserva
la aprobación manual y su bloqueo de duplicados. Las observaciones sin ID
verificable y con historial ambiguo pasan a una bandeja con RLS; solo un
administrador puede resolverlas o convertirlas en una candidata incompleta.
El identificador `revision manual` es interno y no se presenta como ID de una
ticketera. La conversión es idempotente y no publica el espectáculo.
Si un registro con ID ya existe pero su fecha u hora original estaba incompleta,
una observación posterior con horario se deriva a la bandeja editorial en vez
de crear automáticamente otra candidata; la revisión muestra el ID de origen.

Se vincularon en una única transacción 29 IDs verificables de origen a las
25 candidatas de Club y cuatro de Ticketéalo, tras contrastar proveedor,
URL, fecha, hora y título con el feed local; no se modificaron los campos
editoriales. Su huella anterior, excluyendo las cuatro columnas de identidad,
permaneció `3735fd84113c0529d01300f746edf346` para las 112 candidatas
originales de Comedy Pass y Club. Las cuatro de Ticketéalo originales siguen
pendientes. Las otras cinco observaciones retenidas por URL compartida llegaron
como candidatas pendientes con advertencia editorial; hay nueve de Ticketéalo
pendientes en total y ninguna publicada. Repetir la ingesta devolvió nueve
`existing_candidate` y cero inserciones.

Staging: la prueba con JWT reales creó parejas sintéticas con la misma URL,
fecha y hora e IDs distintos; la reingesta concurrente del mismo registro fue
idempotente, se conservó una fecha y hora corregidas, solo una aprobación
simultánea se completó, la otra se rechazó, y el archivo lógico no se reactivó.
Los ensayos de identidad débil verificaron RLS, rechazo de anónimo/automatización
en operaciones administrativas, dos observaciones ambiguas, resolución y
conversión manual idempotente sin publicación incompleta. El panel local de
staging mostró la bandeja de revisión. Las 28 fichas sin categoría confirmada
no se clasificaron automáticamente ni se volvieron a descargar.

Inventario adicional sintético, exclusivo de staging y excluido de producción:

- Candidatos sin ID de ticketera: `2bc1229b-d7fc-4aad-80be-5e1d01f4fd87`, `9c5e9a6a-51df-4c4f-a7a0-32231113f616`.
- Revisiones adicionales: `ee647517-e707-490b-b540-940faad4b937`, `cedccabb-9f97-4b01-be5f-ecfe11b36c65`, `99d734c6-8b38-4ecf-a69c-eb73ecadd88d`.
- Ensayo de origen incompleto: candidatas `7b545186-adca-4f9c-87cd-e05ec1c51835`, `06816f3c-0744-4320-8959-c3314be1fab1`, `7117b687-cc8d-4c0d-87cb-7d10c6cb5b0f`; evento archivado `d1c1cadd-b0b8-44b0-820b-11f795e20b81`; revisión `7ed8b246-52df-4732-89d9-c18d6cd1253c`.
- Candidatos `d3258460-67c9-4f5f-b46a-1342bd386e88`, `2d8e2f61-0072-4b42-979b-cc1d46e6947a`, `3e108518-3b9b-495e-ad76-1f994893eb50`, `79326231-3d30-4eea-a621-1030f3cec57a`, `3cd164ea-cb3c-40dc-966b-83e8f9f0c429`, `3e916373-679e-4e62-8043-4ef517ac25e7`, `3f1dfa5c-bf11-4b65-8f78-80f5f880bacd`.
- Eventos archivados lógicamente `d10fe40c-dd6a-42c2-a26b-768b9a0ba546`, `1c61f39d-2746-49d0-9ddb-2407405de067`, `c0071f35-487b-4030-a8fc-1560f194e1a7`.
- Revisiones débiles `61639fcb-b210-4404-b460-3b2a18be3564`, `0ef36b0b-fedc-47b1-aab0-78727e717724`, `22e548c7-cdc7-4c02-8474-f181a82502ca`, `6b822862-951b-498d-abc4-bfd18c10451e`.

Los respaldos privados de staging están en
`/tmp/radarrisas-staging-identity-K3QYBL` (directorio `0700`, archivos `0600`),
incluido un volcado de datos posterior a la reconciliación. La recuperación
debe seguir `supabase/IDENTITY_MIGRATION_ROLLBACK.md`: si hay URL compartidas,
no se recrea el índice antiguo borrando ni alterando candidatas. La limitación
irremediable de datos idénticos sin ID original se maneja como observación
editorial, no como identidad confirmada ni como descarte definitivo.

La mejora transversal quedó en el commit local `1c3dc1e`
(`fix: strengthen event identity and shared URL handling`). La integración de
Ticketéalo quedó en el commit local `4f3ebc8` y también se identifica con
`git log -1 --format=%h --grep='^feat: integrate Ticketealo event discovery and commercial verification$'`.
La validación final secuencial superó 50 pruebas unitarias, integración
PostgreSQL con ingestas y aprobaciones concurrentes, ESLint, TypeScript,
build Webpack y `git diff --check`. Los cambios siguen exclusivamente en la
rama local; producción no se modificó y no se realizó push.

La protección adicional para registros de origen cuya fecha u hora original
estaba incompleta quedó en el commit local `ffac2b4` (`fix: review incomplete
source performance identity`). Tras aplicar las migraciones `017` y `018`
únicamente en staging, la reingesta de Ticketéalo procesó nueve acciones sin
errores ni inserciones duplicadas. La consulta final confirmó 87 candidatas
pendientes de Comedy Pass, 25 de Club San Miguel y nueve de Ticketéalo, sin
publicaciones automáticas entre ellas. Las pruebas con registros sintéticos
incluyeron la derivación de una identidad incompleta a revisión editorial.

## Palermo Teatro Bar — 29 de noviembre de 2026

La cartelera oficial se sirve en `/` como datos públicos React Flight y expone
`/?page=2`; se reconstruyen sus fragmentos JSON sin ejecutar código remoto.
Ambas páginas se consultaron: 42 fichas, de las cuales 33 eran de categoría
`standup`, tres de teatro y seis de otra categoría. Estas últimas nueve quedan
fuera del feed de comedia, sin afirmar que no puedan ser cómicas. Las 42 fichas
tenían fecha y hora; 40 anunciaban un precio positivo en la cartelera. Los
indicadores de stock y precios de la cartelera no verifican por sí solos precio
mínimo ni disponibilidad en la ticketera: se conservan como evidencia, con
precio y disponibilidad comercial normalizados desconocidos. No se hacen
actualizaciones comerciales de eventos publicados desde esta fuente.

De las 33 funciones stand-up, una ya había comenzado al ejecutar el dry-run y
32 eran futuras: seis candidatas completas y 26 incompletas por comediante no
reconocido. La ficha de Juan Pablo López enumera dos horarios pero proporciona
una sola función identificada: se conservó esa función con advertencia para
revisar el segundo horario, sin inventar otra. La identidad proviene de
`documentId`, separada de URL y función. Los artistas indicados por el recinto
se conservan en notas para revisión, no se convierten automáticamente en un
artista aprobado. La clasificación histórica de staging, antes de la ingesta,
devolvió 28 posibles coincidencias y cuatro revisiones, sin históricos
confirmados. No representa una clasificación del historial de producción.

La ingesta limitada a staging creó 32 candidatas pendientes, sin publicar;
una segunda ejecución devolvió 32 `existing_candidate`, cero inserciones y
cero errores. Se añadió únicamente a la ficha `d31a2b60-f023-4066-876a-f51880ba8af8`
la advertencia del título con dos horarios, preservando las notas originales.
Las huellas completas de las 87 candidatas de Comedy Pass, 25 de Club San
Miguel y nueve de Ticketéalo permanecieron idénticas. En el panel de staging
se verificaron candidatas completas e incompletas, Providencia, enlaces,
advertencias y edición parcial. No se crearon registros sintéticos adicionales.

Se añadieron pruebas del Flight fragmentado, paginación inválida, identidad,
funciones con URL compartida, ubicación, categoría, precio cero, stock no
verificado y horarios múltiples. Resultado: 53 pruebas unitarias; PostgreSQL
local con concurrencia e invocaciones no autorizadas, ESLint, TypeScript y
build Webpack satisfactorios. Docker estaba detenido y se inició localmente
antes de repetir con éxito la integración. La salida de descubrimiento se
excluye de Git; el workflow y el comando de descubrimiento incluyen Palermo.
No se cambió producción ni se hizo push.

Commit local de la integración: `bf7b262` (`feat: integrate Palermo Teatro Bar
event discovery`).

## Automatización de fuentes y verificación — 29 de noviembre de 2026

La rama local ejecuta las seis fuentes por separado, con límite de cuatro
minutos por fuente. El manifiesto distingue error, extracción incompleta,
resultado vacío no verificado y éxito; el feed no reutiliza archivos de una
ejecución previa si una fuente falla. Se procesan las fuentes sanas incluso
cuando falla otra y el workflow finalmente señala cobertura no verificada.
El descubrimiento solo ingiere candidatas; la actualización comercial y el
archivado siguen en su workflow independiente. Ambos producen informes JSON
agregados sin credenciales, adjuntados como artefactos. Se mantienen cron y
concurrencia existentes; el tiempo máximo de descubrimiento subió a 30 min.
Las Actions oficiales checkout/setup-node/upload-artifact v6 declaran Node 24;
su compatibilidad real en GitHub aún requiere prueba remota autorizada.

Las dos ejecuciones locales de descubrimiento observaron 12 fichas Ticketplus,
18 PuntoTicket, 118 Comedy Pass, 24 Club San Miguel, 27 Ticketéalo y 41
Palermo. Ticketealo identificó cinco de comedia y Palermo 32 de stand-up; el
resto requiere clasificación, no se descarta automáticamente. La primera
ejecución tardó aproximadamente 202 segundos solo en Comedy Pass; la segunda
se reanudó parcialmente. En el Mac apareció una copia de conflicto del
checkpoint generada por sincronización; se conserva y excluye de Git. En
GitHub los checkpoints no persisten entre runners: tras interrupción se vuelve
a descubrir y la ingesta idempotente evita duplicados. No se usan resultados
antiguos de una fuente fallida para archivar eventos.

Staging `stckxqupsgcaifpwpshv`: dry-run de 161 acciones sin escrituras;
primera ingesta con 161 acciones, cero errores, 25 candidatas nuevas pendientes
(nueve Ticketplus, 11 PuntoTicket y cinco Comedy Pass) y una observación en
revisión. La reingesta registró 61 candidatas existentes, 99 observaciones
existentes y una revisión existente, sin inserciones. Las huellas completas de
las 153 candidatas de referencia permanecieron idénticas; las 25 nuevas no se
publicaron. La verificación comercial de 36 h no encontró funciones en ventana.
La verificación general consultó 16 URLs y las 16 fallaron; quedaron `unknown`,
sin cambios comerciales ni agotamientos inferidos. La mayoría de registros
publicados en staging son sintéticos, por lo que no representa producción.

Se probó con JWT real restringido de corta duración la ingesta idempotente,
autorización, errores temporales, agotamiento, reposición, concurrencia y
protección editorial sobre registros sintéticos; la renovación antes del
vencimiento se probó con reloj y respuestas simuladas. El antiguo test de
staging se adaptó a la confirmación editorial explícita de coincidencias.
Inventario adicional sintético, exclusivo de staging, no transferir: candidata
pendiente `787a4134-f58a-4c29-b8c9-1e8db821f8d6`; candidatas aprobadas
`50c5101f-ca85-4832-8e8b-11af4e860ab1` y
`9fa3d165-b76b-4c84-a029-a586042c3943`; eventos sintéticos archivados
lógicamente `1002d3de-ce68-4d1b-b134-6f4ec502ef6f` y
`fef6f44d-88ac-4a7d-8ac5-1f967371e4b9`. El archivado de estos dos se hizo con
un `UPDATE` limitado por ID y URL sintética, no mediante la RPC global que
podría modificar otros eventos de staging.

Auditoría de GitHub: los cron activos en `main` coinciden con los de esta rama,
pero el historial mostró huecos y ejecuciones fuera de las ventanas esperadas.
No se ha determinado la causa. GitHub documenta posibles retrasos o descartes
por carga, que no demuestran lo ocurrido aquí. El comando de solo lectura
`node scripts/check-automation-health.mjs` señala ventanas sospechosas con
tolerancia, sin atribuirles certeza: no puede alertar si nadie lo ejecuta y no
distingue inequívocamente cron solapados de ejecuciones retrasadas. Como
mitigación gratuita, revisarlo desde un equipo independiente y relanzar
manualmente primero en dry-run; no se ha instalado un servicio externo ni
modificado la configuración activa. Se requiere autorización para publicar
la rama y probar los workflows y versiones de Actions en GitHub.

Commit local: `90d8fa2` (`feat: integrate and harden scheduled event automation`).
Las validaciones finales superaron 56 pruebas unitarias, integración PostgreSQL
con concurrencia, ESLint, TypeScript, build Webpack, sintaxis YAML y
`git diff --check`. No se ejecutó actionlint ni un workflow remoto de la rama.

## Comprobación previa al push — aislamiento pendiente

La rama `codex/fase2-p0` está dirigida al repositorio correcto y se verificaron
los commits pendientes con búsqueda de patrones de secretos y nombres de
checkpoints, respaldos y volcados; no se detectaron coincidencias. Esta
búsqueda no demuestra por sí sola ausencia absoluta de secretos. `actionlint`
1.7.12, descargado de su release oficial y contrastado con SHA-256, terminó sin
errores. Pasaron 58 pruebas unitarias, integración PostgreSQL local (incluida
la RPC global de archivado sobre fixtures aislados y conservación del historial),
ESLint, TypeScript, build Webpack y `git diff --check`.

La repetición comercial de staging identificó los 16 fallos como HTTP 404 de
`example.com`: son URLs sintéticas; no indican agotamiento ni un fallo general
de conexión. Un contraste de solo lectura de Chiqui Aguayo el 3 de diciembre
en Palermo contra Comedy Pass obtuvo `unknown` y precio no aplicable porque
la ticketera no confirma inequívocamente el año de la función. No se escribió
en Supabase ni se ejecutó el archivado global remoto.

El monitor distingue ejecución fallida de éxito con cobertura desconocida y,
cuando se proporcionan informes JSON nombrados con el ID de ejecución mediante
`RADARRISAS_HEALTH_REPORT_DIR`, reconoce cobertura incompleta o fallo total.
Sin artefactos no atribuye cobertura a un workflow verde. En la consulta real
del historial se observaron 27 ejecuciones programadas terminadas en éxito,
sin artefactos inspeccionados; se marcaron 25 ventanas sospechosas, nueve con
una ejecución posterior compatible con retraso y 16 sin ejecución observada
en la ventana estudiada. Los cron solapados impiden atribuir esas ejecuciones
posteriores con certeza.

**Push detenido:** los workflows de la rama siguen utilizando nombres de
secretos de repositorio también empleados por producción y no existe un
entorno GitHub de staging. No hay sesión de Vercel accesible ni configuración
local enlazada para comprobar si una rama nueva genera preview y qué variables
utilizaría. No se puede garantizar aislamiento ni crear secretos/entorno sin
autorización adicional. Las pruebas remotas y sus enlaces quedan pendientes;
no se ejecutó push, despliegue ni escritura en producción.

### Comprobación de Vercel tras autenticación

La consola del proyecto `risas-rm` confirma que `main` es la rama de
producción. En el entorno Preview está activo Branch Tracking para todas las
ramas no asignadas, y `NEXT_PUBLIC_SUPABASE_URL` y
`NEXT_PUBLIC_SUPABASE_ANON_KEY` figuran compartidas entre Production y Preview.
No se revelaron sus valores. La autenticación estándar de Vercel está activada,
pero no separa por sí sola la base de datos. Por tanto, un preview nuevo podría
usar la configuración de producción y el push sigue bloqueado hasta establecer
una protección específica de la rama y credenciales independientes de staging.
No se modificó la configuración de Vercel.

### Preparación de aislamiento de staging

Con autorización expresa se creó en GitHub el entorno `staging`, restringido
mediante política de ramas a `codex/fase2-p0`. Sus cuatro secretos tienen
nombres `STAGING_SUPABASE_*`, distintos de los secretos de producción, y se
provisionaron desde el llavero de staging sin registrar sus valores. Los
workflows de esta rama solo se ejecutan manualmente desde esa rama, requieren
el entorno y comprueban la URL exacta `stckxqupsgcaifpwpshv` y la presencia de
todas las credenciales antes de procesar datos. Las RPC verifican además el
proyecto esperado antes de cualquier escritura. La verificación comercial se
mantiene en dry-run para no ejecutar el archivado global sobre staging.

`vercel.json` desactiva despliegues Git exclusivamente para `codex/fase2-p0`,
mediante `git.deploymentEnabled`, sin alterar la configuración de `main` ni
otras ramas. Antes de considerar un merge futuro hay que separar nuevamente
los jobs de staging y producción y revisar esta excepción. La configuración
de rama procede de la documentación oficial de Vercel; la ausencia efectiva de
un despliegue solo podrá observarse tras el primer push. Pasaron 59 pruebas
unitarias, integración PostgreSQL, ESLint, TypeScript, build Webpack,
`actionlint` y validaciones de destino incorrecto y credenciales ausentes.

El primer push aislado publicó `11397d3` solo en `codex/fase2-p0`; el historial
de Vercel no mostró un nuevo deployment. Los dos primeros dry-run remotos
([descubrimiento](https://github.com/SebaFloresFuentes/risas-rm/actions/runs/46322072093),
[comercial](https://github.com/SebaFloresFuentes/risas-rm/actions/runs/46322075258))
validaron el entorno de staging pero fallaron antes de la ingesta: una prueba
simulada heredaba la nueva variable de proyecto esperado. Se corrigió el
aislamiento del entorno de esa prueba y se añadieron informes explícitos para
fallos previos al descubrimiento. La nueva prueba de renovación realiza dos
autenticaciones técnicas reales y ejecuta dos RPC de solo lectura; la proximidad al
vencimiento se simula adelantando el reloj del cliente, no esperando una hora.

Validación remota: el [dry-run de descubrimiento](https://github.com/SebaFloresFuentes/risas-rm/actions/runs/46322308370)
finalizó correctamente en 3 min 43 s, procesó las seis fuentes y planificó 161
acciones sin escritura. El artefacto `risas-rm-discovery-14` se descargó y
comprobó. La fuente adicional Passline devolvió dos HTTP 403 y una ficha sin
JSON-LD; las seis fuentes solicitadas continuaron y se completaron.
La [primera ingesta remota de staging](https://github.com/SebaFloresFuentes/risas-rm/actions/runs/46322700266)
terminó en 4 min 9 s: 161 acciones, cero errores, cero candidatas nuevas y una
revisión existente; el artefacto `risas-rm-discovery-15` quedó conservado.
Las huellas de las 178 candidatas pendientes de las seis fuentes anteriores a
la corrida permanecieron idénticas. El [workflow comercial de staging](https://github.com/SebaFloresFuentes/risas-rm/actions/runs/46322438780)
validó PostgreSQL aislado, concurrencia, dos autenticaciones JWT reales con vencimiento
simulado y su artefacto, pero concluyó en alerta por 16 URL sintéticas 404;
no ejecutó escrituras comerciales ni archivado global. El historial de Vercel
consultado tras el primer push no mostró un nuevo deployment de la rama.

La rama usa grupos de concurrencia exclusivos de staging desde `0507cf6`, para
no bloquear las ejecuciones programadas de producción. El workflow comercial
de esta rama permanece deliberadamente en dry-run. Los workflows de staging de
esta rama no deben fusionarse a `main` sin recuperar y revisar por separado los
jobs de producción y sus cron. No se alteraron variables o secretos de
producción ni se realizó merge.

La [reingesta remota](https://github.com/SebaFloresFuentes/risas-rm/actions/runs/46323122204)
finalizó correctamente en 3 min 39 s con 161 acciones, cero errores y cero
inserciones. Se descargó y comprobó el artefacto `risas-rm-discovery-16`.
Después de ambas ejecuciones las 178 candidatas de referencia permanecían
pendientes y con las mismas huellas completas; no se publicaron candidatas
reales automáticamente. Se corrigió en el inventario un dígito del ID de la
candidata sintética `06816f3c-0744-4320-8959-c3314be1fab1`, contrastado con
staging, sin modificar ese registro.

La primera pasada TypeScript encontró copias duplicadas bajo `.next/dev` con un
servidor de desarrollo previo activo. Se detuvo ese servidor y se apartaron
solo artefactos generados a `/tmp/radarrisas-next-generated-99YGqV`; después
se repitieron las validaciones. No se modificaron producción ni sus variables,
no se hizo push y no se cambió la política editorial.

## Política de publicación automática — avance no habilitado

El 30 de noviembre de 2026 se contrastó el esquema y se añadió una simulación
de solo lectura, `scripts/simulate-publishing-staging.mjs`, limitada al proyecto
de staging y a la cohorte fija de 178 candidatas. Al momento de consulta, 20
funciones ya habían comenzado o vencido y 158 requieren revisión: Comedy Pass
78/14, Club San Miguel 24/1, Ticketéalo 6/3, Palermo 30/2, Ticketplus 9/0 y
PuntoTicket 11/0 (revisión/bloqueadas). En los tres modos simulados se marcan
cero elegibles, porque todavía no existe configuración de fuentes autorizadas
ni procedencia estructurada verificada apta para una decisión de publicación.
No es una estimación del potencial de los modos una vez implementados.

Hay 92 notas de año inferido y 115 advertencias de posible coincidencia; esas
advertencias pueden solaparse. La simulación detalla campos faltantes por fuente
y señala que el historial no se ha evaluado en la RPC de publicación; no
interpreta una nota de historial como un conflicto confirmado. Es un diagnóstico
conservador, no una RPC, una decisión editorial ni una autorización de escritura.

La integración real aún está pendiente: crear la procedencia inmutable y
verificable que permita al servidor comprobar comedia, fecha, geografía y
conflictos, la configuración administrativa auditada, una RPC restringida y
serializada, pruebas sintéticas locales y staging, panel, workflow y validación
visual. El rol técnico puede enviar atributos y notas a las RPC de ingesta
actuales; confiar ciegamente en esas afirmaciones para publicar vulneraría el
requisito de que el cliente no pueda omitir comprobaciones. No se ha aplicado
migración ni publicado candidata alguna, ni se ha habilitado un modo automático.

## Evidencia estructurada — avance del 30 de noviembre

El simulador anterior se preservó en el commit local `9cd3594`. Las migraciones
`202611300001` y `202611300002` se aplicaron únicamente en staging
`stckxqupsgcaifpwpshv`; agregan observaciones append-only, relaciones preparadas
para revisión y una RPC restringida, sin tocar candidatas ni publicar eventos.
La base comprueba estructura, fecha de observación, identidad temporal,
permisos e idempotencia. La procedencia y la veracidad de los atributos son
afirmaciones del extractor: la base no consulta ni autentica la página externa.
El hash de versión identifica el archivo principal del extractor, no sus
dependencias. Las asociaciones entre fuentes no se establecen automáticamente.

Una ejecución nueva de las seis fuentes produjo 209 observaciones trazables y
se persistieron 209, sin errores, en staging. Las observaciones no se deben
confundir con candidatas y no son una evaluación de publicación. El cruce
provisional exige misma fuente, URL, fecha y hora, y sigue siendo una posible
asociación, no una identidad confirmada. No hay vínculos revisados aún.

| Fuente | Candidatas pendientes | Vigentes por fecha | Observaciones nuevas | Posibles asociaciones | Sin asociación | Fechas explícitas / inferidas | Comunas explícitas |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Comedy Pass | 92 | 79 | 119 | 79 | 13 | 0 / 119 | 74 |
| Club San Miguel | 25 | 24 | 24 | 24 | 1 | 24 / 0 | 0 |
| Ticketéalo | 9 | 6 | 6 | 5 | 4 | 6 / 0 | 0 |
| Palermo Teatro Bar | 32 | 31 | 31 | 30 | 2 | 31 / 0 | 31 |
| Ticketplus | 9 | 9 | 12 | 9 | 0 | 12 / 0 | 8 |
| PuntoTicket | 11 | 11 | 17 | 10 | 1 | 17 / 0 | 10 |

La vigencia aquí compara fechas, sin afirmar que la hora de hoy siga vigente.
Las cifras de fechas y comunas son afirmaciones del extractor sobre las
observaciones, no cantidades de candidatas corroboradas. Los 119 años
inferidos requieren revisión: aún no existe una clasificación implementada de
respaldo suficiente por día de semana. Ninguna observación declara el recinto
confirmado; no se ha calculado elegibilidad ni existen identidades corroboradas
mediante vínculos revisados. Las ausencias de asociación no demuestran que una
ficha haya desaparecido. Se identificaron conflictos en 53 observaciones; no
equivalen todos a duplicados. El cruce exacto no halló asociaciones múltiples,
pero no sustituye la clasificación histórica ni descarta coincidencias difusas.

Inventario sintético exclusivo de staging, no transferir: observaciones
`1508ba54-bc66-4d8e-bbd5-e5419d692956` y
`b20000a3-ac9b-46cc-9270-06c7a9042839`, con URL `example.com/staging-evidence`.
La prueba real con JWT técnico confirmó inserción concurrente única, rechazo de
payload contradictorio y rechazo anónimo. Las 178 candidatas de la cohorte
siguen pendientes y ninguna tiene `published_event_id`. No hubo modificaciones
de producción, publicación automática ni push.

La segunda ejecución del mismo lote devolvió 209 existentes, cero inserciones
y cero errores. Con el criterio conservador de comedia, fecha, recinto y
comuna expresamente confirmados, las 209 observaciones carecen de al menos un
requisito; esto no significa que los espectáculos sean inválidos. Los registros
del lote anterior a la incorporación de `year_inference_support` se conservan
tal como fueron observados; no se les añade retrospectivamente ese atributo.
En las nuevas observaciones la inferencia sin corroboración suficiente se
etiqueta `review_required`. La asociación revisada entre fuentes y una
evaluación de elegibilidad quedan para trabajo posterior; no se implementó el
motor de publicación ni se modificaron workflows.

Validaciones locales: 67 pruebas unitarias; PostgreSQL con concurrencia,
idempotencia y permisos; ESLint; TypeScript; build Webpack; actionlint y
`git diff --check`, satisfactorios. El acceso anónimo fue rechazado también
mediante la API real de staging. La limitación de corroboración de años y de
identidades impide considerar el informe como una simulación definitiva de
publicación.

Commit local de implementación de evidencia: `fdb5d06`. No se ha hecho push.

## Entrega A.2 — evaluación y asociaciones de origen

La migración incremental `202611300003` se aplicó exclusivamente a staging
`stckxqupsgcaifpwpshv` tras probarla en PostgreSQL local. Su RPC restringida
asocia una observación solo si coinciden proveedor, identificador de origen,
fecha y hora originales, y la candidata de esa identidad es única y pendiente.
No edita candidatas. El identificador y los datos siguen siendo afirmaciones
del extractor, no una verificación independiente de la web. Sesenta vínculos
reales se insertaron y la repetición devolvió los mismos 60 sin duplicados.
Una prueba real adicional con JWT técnico verificó dos llamadas concurrentes,
identidad incorrecta y rechazo anónimo.

Se añadió evaluación E1–E4 por atributo y un catálogo versionado mínimo de
Club San Miguel y Palermo Teatro Bar con fuente oficial y comuna; los alias de
Club San Miguel ya existían en la normalización. La URL y la etiqueta de una
fuente no constituyen autenticación independiente. La resolución conserva
conflictos y no cambia la ubicación editorial. La corroboración entre fuentes
exige atributos compatibles de función y no acepta una bandera de identidad
como prueba. El año inferido sigue siendo inferido incluso si una fuente
independiente aporta respaldo. Una concordancia del día de semana es apoyo,
no confirmación; una contradicción permanece ambigua.

Informe reproducible de solo lectura: `node scripts/report-evidence-staging.mjs`.
En la consulta del 30 de noviembre a las 21:38 de Santiago había 178
candidatas pendientes, 157 futuras según fecha y hora, 60 vinculadas por
identidad de origen y 98 asociaciones débiles por URL, fecha y hora que no se
guardaron como confirmadas; 20 no tenían coincidencia con ese criterio. Hay
67 candidatas cuyo recinto coincide con el catálogo y cuya comuna puede
heredarse con procedencia, sin contradicciones con la comuna existente. Son
60 fechas explícitas en vínculos fuertes. De 119 observaciones de Comedy Pass
con año inferido, 79 se relacionan débilmente con candidatas; ninguna contiene
día de semana en el título ni tuvo coincidencia exacta entre fuentes por
título, fecha, hora y recinto. No se convierte esa ausencia en exclusión.
Las 115 advertencias de posible duplicado son notas editoriales, no prueba de
duplicidad; tampoco se interpretan como conflictos históricos confirmados.

Con datos mínimos completos, función futura y vínculo fuerte hay 11 candidatas
como cota informativa preliminar (6 Palermo, 4 Club San Miguel y 1 Ticketéalo).
No se ha definido una política ejecutable de HYBRID ni EXTENDED, no se ha
reevaluado el historial privado de la cohorte ni corroborado funciones reales
entre fuentes: no se puede convertir esa cota en una estimación de elegibilidad
de ninguno de los dos modos. Las otras 99 candidatas tienen al menos un campo
editorial obligatorio ausente. La cobertura reducida también refleja los
identificadores de origen ausentes en tres fuentes, no solo falta real de
información. No se ha fusionado, eliminado ni publicado ninguna candidata.
Una consulta adicional de solo lectura no encontró candidatas pendientes con
el mismo identificador, fecha y hora de origen que otra candidata rechazada o
marcada duplicada; no es una auditoría completa de eventos archivados ni de
identidades sin identificador verificable.
Tampoco aparecieron coincidencias exactas con archivados por artista, título,
recinto, fecha y hora entre candidatas sin año inferido. Esta consulta no
detecta alias ni aproxima tildes: el rol de consulta no tiene permiso para la
función interna de normalización, y no se ampliaron permisos para el informe.

Inventario sintético adicional, solo staging y prohibido transferir a
producción: candidata `a1729df3-4322-4d81-b0b4-698aaf812e30`, observación
`b87c9bdb-f72b-4b36-8f93-80eb4bc7a0ff`, ejecución
`c85d3cbf-c390-42cc-b217-d64bc7dd5183`, URL `example.com/staging-association`.
Corroboración sintética adicional de dos fuentes, sin transferencia a
producción: ejecución `fa220c17-9048-42f0-b77b-8eb91d124739` y observaciones
`bc997144-55f1-476a-85c2-da3509c6ad9e`,
`56701b01-7ee5-4e2d-b0ef-bd10ee15e850`. Son datos fabricados para prueba,
no representan eventos reales ni demuestran consultas a los sitios señalados.
La lectura real de staging permitió comprobar E2 y respaldo E3 sin convertir
el año inferido en explícito.

Validaciones: 71 pruebas unitarias, integración PostgreSQL, permisos y
concurrencia, ESLint, TypeScript, build Webpack, actionlint y `git diff --check`
superados. Pendiente antes de declarar la entrega completamente cerrada:
evaluar el historial de archivados y coincidencias entre fuentes de toda la
cohorte sin tratar las coincidencias débiles como identidad confirmada, y
definir con el administrador los requisitos informativos de HYBRID y EXTENDED.
No se ha ejecutado ni implementado el motor de publicación.

## Entrega A.2 — simulación informativa de cierre

El administrador definió los requisitos de MANUAL, HYBRID y EXTENDED después
del informe anterior. Están implementados en
`scripts/lib/informational-eligibility.mjs`; el módulo no tiene acceso de
escritura ni capacidad de publicación. La simulación explícitamente hipotética
considera competentes las seis fuentes solo para sus atributos documentados.
HYBRID exige año explícito; EXTENDED admite inferencias respaldadas o, con
evidencia específica de cartelera oficial activa y reciente, la próxima
ocurrencia dentro de 180 días. Una fecha inferida no pasa a confirmada, un
botón genérico no prueba vigencia, y precio o disponibilidad desconocidos no
son por sí solos impedimentos. Las fuentes no quedaron habilitadas para
publicación real.

El comando de solo lectura `node scripts/simulate-evidence-staging.mjs`
consulta candidatas, observaciones, vínculos, eventos publicados, archivados y
candidatas históricas exclusivamente en `stckxqupsgcaifpwpshv`. Con
`RADARRISAS_EVALUATED_AT` se puede fijar el instante de la evaluación; la
reproducción presupone que los datos de staging no hayan cambiado. Distingue
vínculos de origen y coincidencias débiles, compara fecha, hora, artista,
título, alias verificados y URL, y conserva como ambiguas las coincidencias
no resueltas. No fusiona ni elimina registros. La comparación no demuestra
ausencia de alias desconocidos ni equivale a una consulta a producción.

Resultado del 30 de noviembre de 2026, 21:56:53 en Santiago; cada celda es
elegibles / revisión / bloqueados:

| Fuente | MANUAL | HYBRID | EXTENDED |
| --- | --- | --- | --- |
| Comedy Pass | 0 / 77 / 15 | 0 / 77 / 15 | 0 / 77 / 15 |
| Ticketéalo | 0 / 6 / 3 | 0 / 6 / 3 | 0 / 6 / 3 |
| Palermo Teatro Bar | 0 / 30 / 2 | 1 / 29 / 2 | 1 / 29 / 2 |
| Club San Miguel | 0 / 24 / 1 | 3 / 21 / 1 | 3 / 21 / 1 |
| Ticketplus | 0 / 9 / 0 | 0 / 9 / 0 | 0 / 9 / 0 |
| PuntoTicket | 0 / 11 / 0 | 0 / 11 / 0 | 0 / 11 / 0 |
| Total | 0 / 157 / 21 | 4 / 153 / 21 | 4 / 153 / 21 |

Los 21 bloqueados habían iniciado o vencido; cero inferencias satisfacían los
requisitos de EXTENDED. Entre los 178 candidatos, 174 conservaban identidad
desconocida o ambigua, 123 carecían de evidencia explícita de comedia, 116 de
recinto identificado mediante las reglas actuales y 99 de año admisible en
HYBRID; los motivos se solapan. Parte de estas brechas es una limitación de
asociación o de extracción, no prueba de que el espectáculo carezca de esos
atributos. Los cuatro son candidatos informativamente elegibles en staging,
no autorizaciones de publicación; no se declara una cifra de funciones únicas
porque no puede descartarse toda identidad alternativa desconocida.

La compilación generó nuevamente duplicados ignorados de `.next/types` en el
entorno sincronizado. Se apartaron solo esos artefactos a
`/tmp/radarrisas-next-duplicates-FI1hee` antes de repetir las comprobaciones;
no se modificó código fuente por ese incidente.

El cierre pasó 78 pruebas unitarias, integración PostgreSQL, permisos y
concurrencia, ESLint, TypeScript, build Webpack, actionlint y `git diff --check`.
La evaluación es informativa: no se creó RPC de publicación, no se cambió la
configuración productiva y no se alteraron las decisiones editoriales.

Commit local de cierre de A.2: `8133ea1`. No se ha hecho push.

## Entrega B — controles instalados, motor bloqueado

La migración `202611300004_automatic_publishing_controls.sql` se probó en
PostgreSQL local y se aplicó únicamente a staging `stckxqupsgcaifpwpshv`, tras
un dry-run explícito. Crea configuración con RLS y consulta administrativa,
historial de sus cambios y estructura para decisiones. El estado inicial
comprobado es `MANUAL`, interruptor apagado, política `a2-v1` y ninguna fuente
autorizada. Solo un administrador puede modificarlo mediante una RPC, que
comparte el cerrojo transaccional de la aprobación manual. El rol técnico no
puede modificar la configuración ni escribir directamente en estas tablas.
La puerta restringida `radarrisas_automatic_publication_gate_v1` es de lectura
y devuelve bloqueado incluso si se habilitara la configuración; **no existe
una RPC de publicación automática ni un motor de evaluación efectivo**.

Existe un impedimento real de seguridad para completar B: la RPC
`radarrisas_record_event_evidence_v1` permite al mismo usuario técnico enviar
el proveedor, URL, fechas, valores y estados de confirmación de la observación.
La base valida su estructura y relación, pero no verifica el contenido de la
fuente. Las pruebas sintéticas de A.2 ya demostraron que se aceptan afirmaciones
con URLs de dominios oficiales sin haber consultado esas páginas. Una segunda
RPC en la base que solo compare dichos campos no distinguiría una observación
genuina de un payload manipulado; autorizar publicaciones con ella incumpliría
el requisito de no confiar en una clasificación o evidencia fabricada por el
cliente. Se necesita una frontera de verificación de servidor independiente y
una identidad con capacidad de atestar únicamente evidencia comprobada, antes
de implementar la decisión, publicar o declarar paridad con A.2. No se ha
elegido ni instalado una arquitectura de firma o un servicio adicional.

Las pruebas locales validan los defaults, los tipos y nombres admitidos, la
revisión, el historial, el bloqueo incluso con configuración temporalmente
activada y los permisos. La prueba real de staging usó únicamente la candidata
sintética ya inventariada `a1729df3-4322-4d81-b0b4-698aaf812e30`: la puerta
bloqueó, anónimo fue rechazado y el usuario técnico no pudo cambiar la
configuración. La variable `RADARRISAS_WRITE_ENABLED=true` se usó únicamente
en el proceso local de pruebas para permitir la llamada HTTP; no se modificó
ninguna variable de GitHub ni de producción. La cohorte sigue con 178 pendientes
y cero `published_event_id` entre ellos; no se creó ningún registro sintético
nuevo en esta fase.

Recuperación de staging: como no existe camino de publicación, conservar o
restablecer `MANUAL`, `enabled=false` y `{}` de fuentes mediante la RPC de
configuración desde una sesión administrativa autorizada; confirmar el estado
mediante lectura. No borrar auditorías ni tablas. Antes de cualquier futura
migración o rollback de producción, se requiere respaldo verificado y un plan
de migración independiente; esta migración aún no está autorizada allí.
Quedan pendientes el evaluador de servidor, la RPC de publicación, la paridad,
el registro efectivo de decisiones y pruebas de publicación y desactivación
concurrente. No se debe presentar el bloqueo de la puerta como paridad con A.2.

En una lectura de los 178 candidatos de referencia mediante el JWT técnico
real, la puerta bloqueó los 178 por configuración desactivada, modo MANUAL,
fuentes no autorizadas y ausencia de verificación de evidencia en servidor.
El comando reproducible, limitado a staging, es
`scripts/report-automatic-publication-gate-staging.mjs`; requiere habilitar
las llamadas HTTP solo en su proceso local. En paralelo, el simulador
informativo A.2 volvió a dar MANUAL 0/157/21, HYBRID 4/153/21 y EXTENDED
4/153/21 (elegibles/revisión/bloqueados) al 30 de noviembre, 22:16 en Santiago.
No hay equivalencia funcional ni prueba de paridad: la puerta efectiva es
intencionadamente más restrictiva y no autoriza ninguna publicación.

La validación de este avance superó 78 pruebas unitarias, integración
PostgreSQL (incluidos valores iniciales, configuración ausente o inválida y
permisos), ESLint, TypeScript, build Webpack, actionlint y `git diff --check`.
Las pruebas de publicación automática, paridad real y apagado concurrente con
publicación quedan pendientes porque todavía no existe ese mecanismo. El
estado final de staging se volvió a consultar: MANUAL, apagado, fuentes `{}`,
revisión 1. Los cambios locales no están commiteados: no se ha cumplido el
criterio para el commit de cierre de la entrega B.

## Entrega B — verificador independiente en preparación

El administrador autorizó una frontera de verificación independiente, sin
exigir garantía absoluta de veracidad externa. Se preparó y aplicó únicamente
en staging la migración `202611300005`, después de probarla localmente. Añade
el rol restringido `radarrisas_verifier`, un registro privado de sus
principales, adaptación del hook de autenticación y observaciones de
verificación vinculadas a la huella de la observación. El hook rechaza una
cuenta habilitada simultáneamente como ingestor y verificador. Las verificaciones
caducan tras 24 horas; esta ventana inicial limita la antigüedad de una
comprobación y no garantiza la veracidad de la fuente. No se creó todavía un
usuario de verificación, credencial remota ni entorno de GitHub.

El rol de ingesta no puede leer mediante la RPC del verificador ni registrar
verificaciones; el verificador no puede cambiar la política ni usar las RPC de
ingesta. En PostgreSQL local se probaron rol, autenticación, registro
idempotente, huella, caducidad, datos contradictorios, redirección no
autorizada, permisos y rechazo de un principal no registrado. La llamada con
JWT real del rol de ingesta en staging fue rechazada al intentar acceder a las
RPC de verificación. Aún no se ha probado un JWT real de verificador ni la
separación efectiva entre credenciales y entornos GitHub.

El cliente `scripts/verify-independent-source-staging.mjs` requiere credenciales
exclusivas, rechaza credenciales de ingesta en el entorno y es dry-run por
defecto. La red solo admite HTTPS y dominios permitidos, sin parámetros de
consulta, DNS IPv4 público fijado por conexión, redirecciones limitadas y
revalidadas, tamaño máximo y timeout. Para Club San Miguel primero consulta su
sitio oficial, comprueba que referencia la API pública concreta y solo después
consulta dicha API. La muestra real pudo consultarse, pero no expone comuna y
región explícitas en la respuesta de la función: se mantuvo `unavailable`.
Posteriormente se añadió la herencia explícitamente trazada del catálogo de
recintos ya verificado en A.2; una nueva consulta independiente de la misma
muestra devolvió `verified` sin conflictos, con geografía atribuida al catálogo
y no a la respuesta de la API. Es una prueba local de lectura: no se registró
como verificación autenticada en staging y no autoriza publicación.
Los adaptadores independientes de las otras cinco fuentes todavía devuelven
`unavailable`; no se consideran verificados por provenir de la ingesta.

El entorno GitHub actual `staging` tiene restricción de rama, pero no hay un
entorno independiente para el verificador. Se necesita autorización específica
para crear la cuenta técnica de Supabase staging y un entorno
`staging-verifier` con secretos exclusivos, rama restringida y aprobación
requerida; mezclar ambos conjuntos en el entorno de ingesta no demostraría
aislamiento. No se han cambiado secretos ni entornos remotos. Supabase valida
permisos y consistencia; el verificador consulta y compara la fuente. La
separación reduce el riesgo desde ingesta, pero una fuente incorrecta o un
verificador comprometido siguen siendo riesgos residuales.

La puerta de publicación sigue cerrada. Continúan pendientes el motor y su
paridad con A.2, la RPC transaccional de publicación, los adaptadores restantes,
la validación de credenciales reales independientes y las pruebas de
publicación y apagado concurrente. No se debe declarar cerrada la entrega B.

La comprobación final de staging mostró 178 candidatas de referencia pendientes,
cero verificaciones persistidas, modo MANUAL, interruptor apagado y fuentes
`{}`. Las consultas de privilegios confirmaron que ingesta no puede registrar
verificaciones y que el verificador no puede ingerir ni cambiar la política.
Se aprobaron 85 pruebas unitarias, integración PostgreSQL, ESLint, TypeScript,
build Webpack, actionlint y `git diff --check`. La prueba de aislamiento real
de credenciales, paridad de motores y las pruebas de publicación siguen sin
ejecutarse: no existe aún la cuenta independiente ni el motor. Los cambios
locales se conservan sin commit de cierre y no se ha hecho push.

## Verificador independiente — cuenta real de staging

Con autorización expresa se creó una cuenta técnica exclusivamente en
`stckxqupsgcaifpwpshv`, principal `d0c13514-ed46-4c6d-bd33-4432271e2c75`,
separada de la ingesta. La creación se efectuó mediante una operación
administrativa puntual de staging; el proceso verificador usa únicamente su
propio JWT `radarrisas_verifier`, nunca una clave administrativa. La contraseña
se custodia en el llavero local y en secretos específicos del entorno; no se
incluyen valores en Git. La renovación real mediante `refresh_token` emitió un
nuevo JWT con el rol restringido; no se guardó el token.

Se creó el entorno GitHub `staging-verifier`, restringido a
`codex/fase2-p0`, con aprobación requerida del propietario, sin bypass de
administradores y cuatro secretos propios de staging. La autoaprobación está
permitida para que el único revisor disponible pueda autorizar un workflow que
él mismo dispare. El workflow manual preparado no hace fallback a variables de
ingesta, verifica la URL exacta y el `sub` del verificador, y no programa cron.
Las reglas se verificaron mediante la API; todavía no se han probado mediante
una ejecución remota. El aislamiento se refiere a estos workflows y entornos:
un administrador que pueda modificar workflows o secretos sigue siendo un
riesgo y no existe aislamiento absoluto frente a ese nivel de acceso.

El verificador registró una consulta independiente para la observación
`333fbf77-6087-4f67-89e3-609e0fda6598`, ejecución
`058a8be4-4a3b-4d79-a986-a3e14e897b3c`: resultado `verified`, huella
coincidente y vigencia de 24 horas. El JWT real de verificador fue rechazado
por las RPC de ingesta y configuración; el de ingesta fue rechazado por las
RPC de verificación. Las pruebas reales rechazaron una observación distinta,
un dato modificado, una fecha de verificación antigua y acceso anónimo, y la
repetición fue idempotente. Ninguna de estas pruebas habilitó publicación.

Los seis adaptadores ahora realizan o intentan una consulta independiente,
con comparación conservadora y checkpoint local por lotes de hasta 20. Una
muestra por fuente arrojó: Club San Miguel `verified` con geografía heredada
del catálogo; Ticketplus `unavailable` por geografía no corroborada;
PuntoTicket `unavailable` por campos específicos ausentes; Comedy Pass y
Ticketéalo `unavailable` por identidad primaria no suficientemente determinada;
Palermo `unavailable` por función no hallada en la paginación consultada.
Estas son muestras, no un informe exhaustivo de cobertura. Ningún fallo se
interpretó como agotamiento o evidencia positiva.

Continúan pendientes la RPC transaccional de publicación, la paridad efectiva
con A.2, las pruebas de publicación sintética y desactivación concurrente, y
la prueba remota con aprobación. La configuración efectiva debe permanecer en
MANUAL, apagada y sin fuentes hasta que la entrega B esté validada.

El avance del verificador se conservó en `3380b80` y se publicó únicamente en
`codex/fase2-p0`. El remoto conservaba `vercel.json` con previews desactivados
para esa rama; no se modificó `main`. El intento de lanzar el workflow nuevo
mediante GitHub Actions devolvió HTTP 404: GitHub exige que su archivo exista
en la rama predeterminada. No se ha modificado esa rama ni se ha hecho merge;
se solicitó dirección antes de cualquier excepción, pues un cambio en `main`
también podría activar Vercel. No existe todavía ejecución remota ni aprobación
del entorno para este workflow.

Se prepara localmente `supabase/drafts/202612010001_automatic_publication_engine.sql`,
fuera de la carpeta de migraciones y no aplicada en staging, con un fixture
PostgreSQL sintético. El primer test local
demostró bloqueo en MANUAL, publicación sintética HYBRID sin precio ni estado
comercial conocido, revisión de año inferido en HYBRID, publicación sintética
EXTENDED con verificación de respaldo e idempotencia. Se añadió un vínculo de
compra atestado por el verificador: el borrador no publica si falta o difiere
del enlace de la candidata. Esas comprobaciones se ejecutaron solo en una
transacción local que terminó en rollback. No demuestran todavía paridad
completa, protección de todos los históricos ni condiciones de carrera; la
RPC es un borrador y no debe desplegarse o considerarse apta para producción
hasta que dichas pruebas y revisiones se completen.

El borrador se amplió para exigir un enlace de compra atestado por separado,
vinculado a la verificación y a la URL exacta de la observación. En PostgreSQL
local aislado se probaron idempotencia del enlace, rechazo de un enlace
manipulado, verificación ausente o vencida, contradicción simultánea,
protección de eventos ocultos o archivados, candidatas rechazadas y funciones
vencidas. Dos procesos automáticos simultáneos produjeron un solo evento; una
carrera entre aprobación manual y automática produjo un solo evento; y una
desactivación que tomó primero el cerrojo impidió la publicación posterior.
La comparación directa con el evaluador informativo coincidió en dos fixtures
no triviales: HYBRID con año inferido deriva a revisión y EXTENDED con
verificación independiente vigente resulta elegible. Son pruebas sintéticas
locales, no validación completa de paridad ni una ejecución en staging.

La lectura independiente de un evento real con el código actual pudo obtener
su enlace de compra, pero el registro de este vínculo y la RPC automática
siguen únicamente en el borrador local. Staging mantiene el esquema hasta
`202611300005`, configuración MANUAL apagada, ninguna fuente autorizada y
178 candidatas reales pendientes. No se han publicado candidatas reales.

El entorno `staging-verifier` y sus secretos permanecen separados del entorno
de ingesta; el `sub` de la cuenta está fijado en el workflow. La comparación
local confirmó que correo y contraseña de ambos principales son distintos. Las
pruebas con JWT reales incluyeron renovación por `refresh_token`. GitHub no
registró deployments para el SHA `3380b80`; no se realizó una comprobación
directa adicional mediante la API de Vercel. El borrador sigue fuera de
`supabase/migrations`, sin aplicar a staging, y no representa el cierre de B.
La última batería local superó 91 pruebas unitarias, PostgreSQL con los casos
sintéticos y las dos carreras indicadas, ESLint, TypeScript, build Webpack,
actionlint y `git diff --check`. La prueba real de renovación se repitió usando
el flujo de `refresh_token`; el lote local reutilizó su checkpoint sin volver
a consultar la ficha. El código de paridad reconoce una verificación
independiente vigente como respaldo de un año inferido, sin convertirlo en año
explícito ni cambiar la política HYBRID. Aún faltan la validación integral de
paridad, pruebas sintéticas de publicación en staging y el workflow remoto.
Posteriormente se ejecutaron el borrador y su fixture sobre la base real de
staging dentro de una sola transacción con `ROLLBACK`, con límites de espera y
sin confirmar la configuración temporal. Pasaron los casos sintéticos del
fixture, incluidos HYBRID, EXTENDED, idempotencia, verificación vencida y
contradictoria, enlace de compra, histórico, rechazo y función vencida. Una
lectura posterior confirmó que no quedaron la tabla del borrador, el usuario,
las candidatas ni los eventos sintéticos de esa prueba; staging permaneció en
MANUAL, apagado y sin fuentes. Esta prueba usó cambios de rol dentro de la
transacción administrativa; la autenticación JWT real se probó por separado.
Las carreras se verificaron en PostgreSQL local aislado, no mediante sesiones
con configuración temporal confirmada en staging. Sigue pendiente la paridad
integral y la ejecución remota del workflow protegido.
El procedimiento quedó reproducible mediante
`RADARRISAS_STAGING_DRAFT_TEST=true node scripts/test-automatic-draft-transaction-staging.mjs`:
verifica el destino y el estado seguro antes y después, aplica borrador y
fixture únicamente dentro de una transacción y exige rollback. Se volvió a
ejecutar satisfactoriamente tras los últimos cambios del borrador.
Commits posteriores al push: `dfdaa88` (endurecimiento del verificador),
`75e0f78` (borrador local y pruebas sintéticas del motor) y `a08b5d6`
(protección adicional de identidades ambiguas). Ninguno constituye un cierre
de la entrega B; el remoto permanece en `3380b80`.
En una repetición posterior, la sincronización volvió a generar copias ` 2`
en `.next/types` y TypeScript detectó un identificador duplicado. Se apartaron
únicamente esos archivos generados a `/tmp/radarrisas-next-duplicates-H4Wlyk`;
TypeScript, actionlint y `git diff --check` pasaron después. No se modificó
código fuente para resolver el incidente.
Se ampliaron las pruebas directas de paridad en PostgreSQL aislado a seis
escenarios: función válida, categoría inferida, contradicción de comuna,
función pasada, año inferido en HYBRID y año inferido respaldado en EXTENDED.
Los resultados informativos y del borrador coincidieron en esos fixtures. Esto
no sustituye una auditoría exhaustiva de todos los criterios ni habilita la RPC.
La batería posterior, incluyendo el runner de rollback de staging y los seis
fixtures de paridad, pasó 92 pruebas unitarias, integración PostgreSQL,
ESLint, TypeScript, build Webpack, actionlint y `git diff --check`.

## Continuación sin cambios en main

Se conservó la prohibición de modificar `main`. El commit `7086ca3` añadió un
disparador `push` limitado a la rama y al archivo del workflow; el job exige el
entorno `staging-verifier` con aprobación y ejecuta solo dry-run. Tras la
aprobación del administrador, la [ejecución remota](https://github.com/SebaFloresFuentes/risas-rm/actions/runs/46635633514)
terminó correctamente. El artefacto descargado confirmó `verified`,
`dryRun=true` y cero conflictos para la muestra de Club San Miguel. No se
activó cron ni publicación. La excepción de Vercel para esta rama seguía en la
referencia remota; no se verificó por separado mediante la API de Vercel.

### Motor instalado y comprobaciones reales adicionales en staging

La migración `202612010001_automatic_publication_engine.sql` se aplicó a
`stckxqupsgcaifpwpshv` después del respaldo descrito en
`STAGING_MOTOR_RECOVERY.md`. La configuración sigue en `MANUAL`, con el
interruptor apagado y sin fuentes autorizadas. La cohorte consultada conserva
178 candidatas pendientes; todavía falta reproducir y comparar su huella
editorial completa tras esta fase.

Se crearon dos candidatas sintéticas, identificadas expresamente como
`SYNTHETIC STAGING FIXTURE — NEVER TRANSFER TO PRODUCTION`, con IDs
`3ea64a0f-b361-4fe6-8999-0e7b9794329f` y
`599f9d4b-8828-4705-a719-85d3a7d06a10`. Permanecen pendientes en staging,
junto con sus observaciones y verificaciones sintéticas; no deben migrarse a
producción ni confundirse con verificaciones reales de fuentes. No hay eventos
publicados con sus URLs. No se eliminaron registros.

Un helper temporal restringido a esos dos IDs, al principal verificador y a
staging permitió invocar la RPC instalada con un JWT real. Sus subtransacciones
se revirtieron: doce escenarios cubrieron HYBRID y EXTENDED positivos, modo
manual, interruptor, fuente, verificación vencida o contradictoria, evidencia
ausente, rechazo, fecha vencida, histórico oculto y año inferido en HYBRID.
También se verificaron idempotencia dentro de la transacción, rechazo de un
ID ajeno y acceso anónimo. El helper temporal se retiró después de las pruebas;
no se eliminó ningún candidato. Las carreras y la desactivación concurrente
siguen probadas en PostgreSQL local, no con publicaciones confirmadas en
staging. Falta probarlas allí con aislamiento que impida inequívocamente
publicar candidatas reales, además de verificar la paridad integral y los
casos adicionales exigidos. Por ello la entrega B **no está cerrada**, no
existe autorización para activar el motor y esta migración no debe aplicarse a
producción.

En esta continuación pasaron 92 pruebas unitarias, la integración PostgreSQL
local (incluidas carreras y seis vectores de paridad), ESLint, TypeScript,
build productivo Webpack y `git diff --check`. `actionlint` no estaba en el
PATH de esta sesión, por lo que no se volvió a ejecutar; los resultados
anteriores no sustituyen esa repetición. La consulta final de staging confirmó
que el helper temporal ya no existe y que el motor sigue cerrado.

Antes de cualquier instalación del motor se respaldaron esquema y datos
públicos de staging fuera de Git, con permisos restringidos. El procedimiento y
las limitaciones del respaldo están en `STAGING_MOTOR_RECOVERY.md`. La cohorte
de 178 candidatas tenía huella editorial `b92909694e6f8ab87be5bf7009108cf5`
al iniciar esta fase. La lista de migraciones de staging coincidía con el
repositorio hasta `202611300005`.

## Continuación: preservación editorial y actionlint

Se comparó el respaldo `motor-BCiaMB/public-data.sql`, anterior a instalar el
motor, con staging mediante `scripts/compare-staging-editorial-backup.mjs`.
Los 178 IDs estaban presentes y no hubo diferencias en los 15 campos cotejados:
identidad, artista, título, fecha, hora, recinto, dirección, comuna, precio,
proveedor, URLs, estado editorial, notas y evento publicado asociado. La nueva
referencia SHA-256 de esos campos es
`7974930a9b0ef6cebbd09fdc104d55ea9999d76834288a22423405b7d8d07a67`.
No se cotejaron campos de eventos no asociados, decisiones históricas fuera de
la cohorte ni atributos no incluidos en la lista; esta huella no reproduce la
huella anterior de otro procedimiento. Una nueva extracción de respaldo
mediante la CLI falló por falta de IPv6; la comparación se hizo con lectura
remota explícita y el respaldo privado ya disponible.

La simulación informativa de solo lectura de los 178 candidatos, con 209
observaciones y referencia `2026-12-01T15:23:25.890Z`, produjo MANUAL: 0
elegibles, 157 revisión y 21 bloqueados; HYBRID y EXTENDED: 3 elegibles, 154
revisión y 21 bloqueados cada uno. Elegibilidad informativa no implica
verificación independiente ni autorización efectiva. No es una comparación de
paridad con la RPC instalada. Se encontró el ejecutable previo
`/private/tmp/radarrisas-actionlint-yB1jED/actionlint` versión 1.7.12 y pasó
sobre los workflows sin cambios.

La segunda lectura editorial produjo exactamente la misma huella SHA-256 y
cero diferencias. Pasaron nuevamente 92 pruebas unitarias, integración
PostgreSQL local, ESLint, TypeScript, build Webpack, actionlint y
`git diff --check`. Al final staging seguía MANUAL, apagado y sin fuentes;
no existía el helper temporal ni eventos con las URLs sintéticas de la prueba.
La paridad integral y las carreras reales con sesiones independientes de
staging siguen pendientes: las pruebas locales y las subtransacciones con
rollback no demuestran esos criterios. La entrega B permanece abierta y no se
creó el commit de cierre.

## B.2: impedimento de interfaz de paridad

La inspección de `pg_proc` en `stckxqupsgcaifpwpshv` identificó como único
evaluador del motor a `public.radarrisas_publish_verified_candidate_v1(uuid,uuid)`,
una función PL/pgSQL VOLATILE. Los requisitos informativos están incrustados
en esa RPC junto a la validación del principal, la configuración efectiva, la
verificación independiente y las escrituras de decisiones y eventos. No se
encontró una función interna de elegibilidad que se pueda invocar desde un
auxiliar de solo lectura; la RPC tampoco acepta un instante o modo hipotéticos.
Una copia de sus reglas no cumpliría el criterio de reutilizar el motor real y
llamar la RPC sobre los 178 registros no sería una evaluación de solo lectura.

La solución mínima es extraer los criterios informativos a una función pura
reutilizada directamente por la RPC y por un evaluador de diagnóstico, con
entradas explícitas de contexto, instante y modo; exige revisar y validar en
staging el cambio a la RPC y sus permisos antes de comparar. No se efectuó esa
refactorización ni se creó un auxiliar que copiara reglas. No se dispone de
resultados de paridad por candidato, ni procede un commit de cierre B.2.

La diferencia agregada de cuatro a tres elegibles corresponde a una candidata
de Palermo al comparar los informes registrados; hubo cambios del evaluador y
del instante de referencia entre ambas mediciones, sin evidencia suficiente
para atribuir causalidad a uno de ellos. La consulta de catálogo del motor
funcionó, pero las consultas posteriores de verificación de configuración y
huella recibieron HTTP 502 de la API administrativa de Supabase. La última
huella verificada anteriormente sigue siendo
`7974930a9b0ef6cebbd09fdc104d55ea9999d76834288a22423405b7d8d07a67`;
en esta continuación no se realizaron escrituras en staging.

## B.2: política temporal autorizada, avance local

Staging volvió a responder y se confirmó MANUAL, apagado, sin fuentes; la
comparación editorial volvió a coincidir en los 15 campos de las 178 fichas
con la huella `7974930a9b0ef6cebbd09fdc104d55ea9999d76834288a22423405b7d8d07a67`.
No se escribió en staging ni se alteró la migración aplicada. La política del
propietario consta en AGENTS.md. Se corrigió el normalizador para que un día de
semana contradictorio no desplace una fecha al año siguiente y se ajustó el
evaluador local para que HYBRID y EXTENDED acepten la próxima ocurrencia con
evidencia de función próxima, sin límite de 180 días. Las contradicciones
horarias siguen requiriendo revisión.

Este avance no es la refactorización de la RPC: el SQL instalado conserva la
política anterior, por lo que existe una divergencia conocida y **no debe
habilitarse el motor ni aplicarse este avance en producción**. Faltan la nueva
migración con función compartida, la evaluación integral comparativa, pruebas
de la RPC y su validación en staging. B.2 y B siguen abiertas; no se creó el
commit solicitado.

### B.2: avance SQL aislado

Se añadió el borrador no instalable automáticamente
`supabase/drafts/202612010002_shared_informational_evaluator.sql`, con contexto,
modo e instante explícitos y sin escrituras. Se ejecutó en un PostgreSQL local
efímero junto con `supabase/tests/database/informational-evaluator-draft.sql`:
pasaron los casos de próxima ocurrencia en ambos modos, función iniciada,
ausencia de evidencia de cartelera próxima y antecedente histórico. El
contenedor de pruebas se detuvo. Este borrador todavía no reproduce todos los
criterios de A.2 ni está conectado a la RPC: no constituye una migración lista,
no demuestra paridad y no se ha aplicado a staging. Persisten como tareas
necesarias completar el contexto y las reglas, conectar la RPC sin perder
protecciones, validar permisos y regresiones, y solo entonces preparar la
migración versionada y el diagnóstico contra la cohorte. No activar el motor.

### Continuación local del borrador

Se corrigió una contradicción documental en AGENTS.md: HYBRID y EXTENDED no
requieren año explícito ni horizonte de 180 días por la sola falta de año. Se
amplió el fixture SQL del borrador con MANUAL, fecha inválida, año bisiesto,
identidad ambigua, contradicción y recinto desconocido; pasó en PostgreSQL 17
aislado. No se modificó la RPC ni se creó una migración lista para staging.
El borrador acepta un contexto con booleanos suministrados por el llamador;
la RPC efectiva todavía necesita construirlo exclusivamente desde sus datos
persistidos y conservar las comprobaciones de verificación y autorización.
Hasta implementar y probar esa integración no se debe llamar este borrador
desde la publicación ni considerarlo paridad, y no procede el commit de cierre.

### Prototipo local del contexto persistido

El borrador incluye ahora `private.radarrisas_evaluation_context_draft_v1`,
que lee candidato, verificación vinculada, observación e historial desde
PostgreSQL; el diagnóstico restringido y un prototipo de la RPC llaman al mismo
evaluador. El prototipo conserva las comprobaciones anteriores como salvaguarda
adicional y no es una migración preparada. Con
`RADARRISAS_TEST_SHARED_EVALUATOR_DRAFT=true npm run test:supabase` se comprobó
en un contenedor local la conexión real del evaluador, denegación de EXECUTE
directo a las funciones privadas y publicación sintética con año explícito.
La batería terminó con fallo real en el caso de inferencia HYBRID: A.2 devuelve
`eligible` y la RPC prototipo devuelve `review` con `year_inferred` e
`informational_review`. La primera razón proviene de la comprobación antigua
de la RPC; la segunda refleja que el contexto del fixture carece de fecha
original y evidencia de cartelera activa. No es seguro eliminar la protección
anterior hasta unificar el tratamiento de evidencia independiente y anuncios
próximos y repetir la regresión. Falta también eliminar la duplicación de
criterios, comprobar la semántica de toda la evidencia e historial y completar
las pruebas. No se ha modificado staging ni producción; no procede migración ni
commit de cierre.

### Inferencia anual: regresión del prototipo local

Se eliminaron del prototipo local de RPC las cuatro comprobaciones anteriores
que exigían año confirmado o respaldo temporal adicional en HYBRID/EXTENDED;
la evaluación compartida sigue exigiendo contexto de función próxima y conserva
las demás comprobaciones de autorización, verificación e historial. El fixture
de inferencia ahora representa explícitamente día y mes originales y una
cartelera oficial de próximas funciones, con procedencia sintética. Antes el
fixture omitía ambos campos; no se modificaron evidencias reales.

La integración local del prototipo pasó publicaciones sintéticas de año
inferido en HYBRID y EXTENDED, revisión si falta evidencia de función próxima,
rechazo de parámetros hipotéticos en la RPC y permisos privados, además de
los fixtures existentes de concurrencia y seguridad. El diagnóstico utiliza
el mismo constructor y evaluador. Se añadió una comprobación de contradicción
de horario explícito. Todavía no se ha demostrado la paridad completa del
constructor ni se ha eliminado la duplicación de todos los criterios de la RPC;
siguen pendientes pruebas específicas exhaustivas de contradicciones y de
inferencias históricas. El archivo sigue en `supabase/drafts`: no se ha aplicado
en staging ni debe tratarse como una migración validada para producción. B.2
continúa abierta y no se ha hecho commit de cierre.

La batería posterior pasó 93 pruebas unitarias, integración PostgreSQL local
tanto con la RPC anterior como con el prototipo, ESLint, TypeScript, build
Webpack, actionlint y `git diff --check`. Estas comprobaciones no sustituyen
los casos pendientes del prototipo indicado arriba.

### Continuación de regresiones y centralización parcial

Sobre la RPC prototipo pasaron nuevas regresiones locales para modo MANUAL,
interruptor apagado, fuente no autorizada, candidato rechazado, coincidencia
ambigua, función vencida, verificación contradictoria y vencida, evento oculto
y archivado, contradicción de horario e identidad, y conservación de una
corrección editorial. Las pruebas existentes también cubren idempotencia de
ingesta y dos identidades con URL compartida. El control por notas editoriales
y las consultas duplicadas de identidad e historial se trasladaron al
constructor compartido; se conservaron los códigos de motivo existentes y la
protección por histórico inferido. La batería de integración local pasó tras
el cambio, incluidas carreras y permisos.

No se declara definitiva la migración: todavía quedan criterios informativos
en la RPC además de los del evaluador compartido y no se ha demostrado la
equivalencia completa de las comprobaciones retiradas ni los casos específicos
de URL reutilizada y reingesta tras una corrección a través de esta RPC.
Permanece como borrador local; no se aplicó en staging y no se creó el commit
de cierre. La activación del motor sigue prohibida.

### Migración local del evaluador compartido

La siguiente continuación convirtió el borrador en
`supabase/migrations/202612010002_shared_informational_evaluator.sql`. La RPC
usa el constructor persistido y el evaluador compartido con configuración y
reloj del servidor; el diagnóstico restringido usa las mismas funciones y
acepta modo e instante hipotéticos solo para lectura. Se trasladaron las
comprobaciones de título, categoría y recinto procedentes de la observación al
evaluador; la RPC conserva por separado el contraste de esos atributos contra
la verificación independiente, además de permisos, cerrojo y auditoría.

Sobre PostgreSQL local con las migraciones previas se comprobaron también una
URL reutilizada para una fecha distinta (publicación sintética permitida), la
misma URL con un evento archivado en un año anterior (revisión) y la reingesta
tras una corrección editorial (mismo candidato y corrección conservada). Se
comprobaron las firmas, el acceso restringido a funciones internas y el rechazo
de parámetros hipotéticos en publicación. No se instaló la migración en
staging ni se realizó la comparación de los 178 candidatos. B.2 y B siguen
abiertas. El procedimiento de recuperación local está descrito en
`STAGING_MOTOR_RECOVERY.md` y todavía no se ha probado como rollback en staging.

## Instalación controlada de 202612010002 en staging

Se verificó `codex/fase2-p0`, `f77dc1d` y árbol limpio antes de comenzar.
Solo en `stckxqupsgcaifpwpshv`, con MANUAL, interruptor apagado y fuentes `{}`,
se respaldaron RPC, permisos, roles, configuración, 218 candidatos, 216
observaciones, 3 verificaciones y asociaciones; la instantánea privada anterior
quedó en `b2-before-RlKsLx` (SHA-256
`1132be8c25bdffcc1eab04b8518671fdece7ae6a77f2d184f7043e3cd5e4bd8f`). La
RPC anterior se restauró con éxito en PostgreSQL local aislado y allí se
reinstaló la nueva migración. No se verificó una restauración completa de la
base ni un rollback confirmado en staging.

El dry-run anunció exclusivamente `202612010002`, que se aplicó y figura en
el historial remoto. La RPC usa el constructor compartido; el diagnóstico usa
el mismo evaluador. Un JWT real del verificador ejecutó seis diagnósticos
sintéticos y se rechazó acceso anónimo. Un helper temporal de alcance limitado
permitió diez pruebas sintéticas con rollback y JWT real; después se retiró.
Se confirmó MANUAL, apagado, fuentes vacías, ningún evento sintético publicado
y ausencia del helper. Antes y después coincidieron los 218 candidatos, 216
observaciones, 3 verificaciones, 63 vínculos, 2 vínculos comerciales y 1
evidencia anual; la huella editorial de la cohorte de 178 siguió siendo
`7974930a9b0ef6cebbd09fdc104d55ea9999d76834288a22423405b7d8d07a67`.

Se detectó una divergencia real: el constructor SQL de `202612010002` consume
el valor de `original_date` sin exigir que su estado sea `confirmed`, mientras
A.2 sí lo exige. En un fixture local, con estado `inferred`, la RPC publicó el
registro sintético cuando debía derivarlo a revisión. El borrador incremental
local `202612010003_require_confirmed_original_date.sql` corrige ese caso y
pasó la batería PostgreSQL local, pero NO está aplicado ni autorizado en
staging. El motor debe permanecer desactivado y B.2 sigue abierta. La prueba
de rollback confirmado en staging se pospone: restaurar solo la RPC mientras
el historial sigue marcando `202612010002` no es una reversión coherente.
El intento de evaluar directamente la función interna con la conexión de solo
lectura fue rechazado por permisos; no se eludieron esos permisos. Las pruebas
de publicación inferida de la nueva versión quedaron verificadas en PostgreSQL
local, no con una publicación confirmada en staging.

## Corrección incremental 202612010003 en staging

La divergencia identificada era la falta de confirmación del **día y mes
originales**: `original_date.status` se ignoraba en el constructor SQL. No era
la ausencia de una confirmación independiente del año. La migración
`202612010003_require_confirmed_original_date.sql` exige evidencia confirmada
del día y mes, pero no exige que el año inferido sea explícito ni una segunda
fuente. Las pruebas de publicación sintética locales pasaron en HYBRID y
EXTENDED sin crear una atestación anual independiente. La política de próxima
ocurrencia, zona Santiago y protecciones históricas se conserva.

Antes de aplicar la migración se verificaron el proyecto, MANUAL, interruptor
apagado, ninguna fuente y la huella editorial de 178 candidatas. La instantánea
privada `b2-before-ijQ7Ye` contiene el constructor previo, RPC, permisos,
configuración, candidatos, observaciones, verificaciones y vínculos; su
SHA-256 es `f40207498fab65ed268b25c95eb7ed43d15590372cd61999ff49029d207acd28`.
Se restauró el constructor respaldado en PostgreSQL local y se reaplicó la
corrección con permisos restringidos. No se probó una restauración completa del
proyecto ni una reversión confirmada en staging.

El dry-run mostró exclusivamente `202612010003`; se aplicó solo en el proyecto
`stckxqupsgcaifpwpshv` y se verificó su registro en el historial. La prueba
transaccional temporal en staging usó un JWT real del verificador como puerta
de entrada y claims internos sintéticos para crear observaciones ficticias en
la subtransacción. Pasaron seis escenarios: publicaciones sintéticas inferidas
HYBRID y EXTENDED, día/mes no confirmados, falta de evidencia de cartelera
próxima, contradicción horaria y MANUAL. Toda la configuración, observaciones,
verificaciones y publicaciones de prueba se revirtieron; el helper temporal
se retiró. También se comprobaron seis diagnósticos sintéticos con JWT real y
el rechazo anónimo. Estas pruebas no son validaciones de fuentes reales.

Las instantáneas anterior y posterior coinciden en los 218 candidatos, 216
observaciones, 3 verificaciones, 63 vínculos, 2 vínculos comerciales y 1
evidencia anual. La huella editorial de la cohorte sigue siendo
`7974930a9b0ef6cebbd09fdc104d55ea9999d76834288a22423405b7d8d07a67`.
Staging termina en MANUAL, apagado, sin fuentes, sin helper temporal y sin
eventos sintéticos publicados. Pasaron 93 pruebas unitarias, integración y
recuperación PostgreSQL local, ESLint, TypeScript, build Webpack, actionlint y
`git diff --check`. La recuperación efectiva en staging requerirá una
migración compensatoria versionada y autorización separada, tal como describe
`STAGING_MOTOR_RECOVERY.md`; no se alteró el historial para simularla. B.2 sigue
abierta hasta comparar los 178 candidatos en los tres modos; B.3 no se ejecutó
en staging y no se habilitó publicación real.

## B.2: comparación integral de solo lectura

Desde `e702e53`, con staging `stckxqupsgcaifpwpshv` en MANUAL, apagado y sin
fuentes, se ejecutaron 534 diagnósticos con el JWT real del verificador. La
referencia A.2 recibió exactamente el contexto de identidad e historial y la
observación seleccionados por el constructor instalado; el contexto se leyó
mediante una transacción PostgreSQL `READ ONLY`, sin alterar permisos ni datos.
La RPC efectiva se inspeccionó y utiliza el mismo evaluador del diagnóstico.
Resultado: cero diferencias de **clasificación**, pero 531 diferencias de
motivos: en 177 candidatas sin observación seleccionada, el SQL añade
`no_conflicts` y A.2 no considera que la falta de información sea una
contradicción; ambas revisan por otros campos faltantes. Los tres resultados de
la candidata restante no presentan esa diferencia. Los códigos equivalentes en
inglés/español y `funcion_futura` redundante para una función vencida se
normalizaron explícitamente al comparar motivos.

En los tres modos, las cifras por fuente (elegible/revisión/bloqueado) fueron:
Comedy Pass 0/77/15; Palermo 0/30/2; Club San Miguel 0/24/1; Ticketéalo
0/6/3; Ticketplus 0/9/0; PuntoTicket 0/11/0. Total 0/157/21. Se seleccionó
fecha explícita para una candidata de Club y no se seleccionó observación para
las otras 177; esto no prueba que la fuente original carezca de datos. Según
el constructor había 118 identidades ambiguas y 60 desconocidas, y 115 tenían
advertencia editorial de posible coincidencia. Los 21 bloqueos fueron funciones
vencidas. Frente al 3/154/21 anterior, la simulación previa podía utilizar
observaciones descubiertas sin verificación vinculada; la actual reproduce la
selección del motor. No existe evidencia individual anterior suficiente para
atribuir causalmente cada una de las tres diferencias.

En seis comparaciones adicionales de dos registros sintéticos se detectaron
dos divergencias de clasificación, HYBRID y EXTENDED para el mismo registro:
A.2 acepta una verificación independiente vigente que acredita un año explícito,
mientras el SQL instalado exige además la fecha original y revisa. La
verificación es una alternativa, no un requisito para inferir el año. Se
preparó la migración local incremental
`202612010004_support_verified_explicit_year.sql`, sin aplicarla a staging:
acepta la evidencia alternativa vinculada y vigente, conserva revisión ante
un día de semana explícitamente contradictorio, y deja de presentar la mera
ausencia de observación como contradicción. No altera las puertas de
autorización o verificación de publicación. Las regresiones sintéticas y la
integración PostgreSQL local pasaron, pero B.2 no está cerrada hasta aplicar
la migración con autorización separada y repetir los 534 diagnósticos.

Artefacto privado de 534 resultados:
`/Users/sebastianfloresfuentes/Library/Application Support/RadarRisas/Staging Backups/parity-b2-I0s7Ab/parity.json`
(0600, SHA-256 `f297f155ccf04ea990ab37cf06556c3983c2ebb5733eeffde2b5a9e1abed1136`).
No contiene credenciales. `scripts/compare-informational-parity-staging.mjs`
reproduce la comparación usando las credenciales de verificador de staging,
`RADARRISAS_EXPECTED_SUPABASE_PROJECT=stckxqupsgcaifpwpshv` y la URL y clave
pública de staging; `RADARRISAS_PARITY_SYNTHETIC=true` limita el proceso a los
dos registros sintéticos. Los datos crudos se mantienen en memoria, no en el
artefacto. Después de las consultas el snapshot completo seguía con SHA-256
`ac7659931ceaa5baab364931afe96db2d3e3e1e510352ed8a1586557bd383aa5`, 218
candidatas, 216 observaciones y 3 verificaciones; la huella editorial de las
178 no cambió. MANUAL, apagado y fuentes vacías siguen vigentes.

## B.2 cerrada: paridad con 202612010004

Tras autorización expresa se aplicó únicamente
`202612010004_support_verified_explicit_year.sql` en staging y se comprobó su
registro. Antes se generó el respaldo privado `b2-before-Npih5q` (SHA-256
`94f8aee8640a28328c5dc7f5584cacd2bd995ca29964deb9e5e67f505d8a2483`),
incluyendo las dos funciones modificadas y sus permisos. Ambas definiciones se
restauraron y la migración se reaplicó en PostgreSQL local aislado. La
recuperación efectiva de staging continúa requiriendo una migración
compensatoria y autorización separada.

Se repitieron las 534 comparaciones con el mismo instante
`2026-12-01T20:11:14.878Z`, cohorte y contexto que el artefacto anterior:
cero divergencias de clasificación y cero de motivos tras normalizar únicamente
los nombres equivalentes y el motivo redundante de función futura vencida.
En una comparación separada, las seis evaluaciones de dos candidatas sintéticas
también coincidieron en clasificación y motivos: HYBRID y EXTENDED aceptaron
ambas; MANUAL dejó ambas en revisión. En A.2 se corrigió que MANUAL señalara
indebidamente el año inferido respaldado como un motivo adicional; MANUAL sigue
sin autorizar publicaciones. El evaluador A.2 usado tiene SHA-256
`f01952322d84d85a75874407fbed87389ef87e3fe7a44c501897d21328596375`.

El artefacto privado de la cohorte está en
`/Users/sebastianfloresfuentes/Library/Application Support/RadarRisas/Staging Backups/parity-b2-B7nfot/parity.json`
(SHA-256 `97341b7ac18894e665ef139ff6ff0f5a75678111a63ca91971c68df70f724e40`,
modo 0600). El de los seis casos sintéticos está en
`/Users/sebastianfloresfuentes/Library/Application Support/RadarRisas/Staging Backups/parity-b2-mm2HQ1/parity.json`
(SHA-256 `59c22892f913ca7db8d30e47a0e24d65c9dc016f4113b8448e8b6818051efcb8`).
Se conservó el artefacto anterior. Para reproducir, configurar las credenciales
exclusivas del verificador y `RADARRISAS_EXPECTED_SUPABASE_PROJECT`, y ejecutar
`scripts/compare-informational-parity-staging.mjs`; la variable
`RADARRISAS_PARITY_EVALUATED_AT` fija el instante y
`RADARRISAS_PARITY_SYNTHETIC=true` selecciona los dos fixtures.

En cada modo las cifras por fuente son Comedy Pass 0/77/15, Palermo 0/30/2,
Club San Miguel 0/24/1, Ticketéalo 0/6/3, Ticketplus 0/9/0 y PuntoTicket
0/11/0, en orden elegible/revisión/bloqueado. El resultado depende del contexto
seleccionado: hay 60 candidatas con observación vinculada de origen, pero solo
una con verificación vinculada y vigente; por eso 59 observaciones vinculadas
no se seleccionan para el diagnóstico actual aunque puedan informar revisión.
Otras 98 candidatas tienen coincidencia exacta de URL sin asociación de origen;
esa URL sola no prueba identidad ni permite fusionar. No se alteraron enlaces
ni extractores para aumentar cobertura. Este límite de selección queda pendiente
para una tarea posterior, no demuestra ausencia de datos en las fuentes y no
autoriza publicación.

Las instantáneas antes y después coincidieron en 218 candidatas, 216
observaciones, 3 verificaciones, 63 asociaciones, 2 enlaces comerciales y 1
evidencia anual; la huella de la cohorte de 178 sigue siendo
`7974930a9b0ef6cebbd09fdc104d55ea9999d76834288a22423405b7d8d07a67`.
Staging sigue en MANUAL, apagado y sin fuentes. Pasaron 93 pruebas unitarias,
integración y permisos PostgreSQL local, ESLint, TypeScript, build Webpack,
actionlint y `git diff --check`. Se cierra exclusivamente B.2 para la cohorte y
contexto evaluados; B.3, cobertura adicional y recuperación efectiva en staging
siguen pendientes y no se autoriza activación productiva.

## B.3: preparación de aislamiento y fixtures

Se confirmó `4159608`, staging hasta `202612010004`, MANUAL, apagado y sin
fuentes. La línea base previa tiene 218 candidatos, 216 observaciones, 3
verificaciones, 63 asociaciones y 23 eventos; sus huellas de filas MD5 son,
respectivamente, `e4bf6a1f649c2db47639a3f32b137136`,
`605278a2cf84a3d4e46bdeb0d17d4f4f`, `2d130a2da1cd5872dbc68102d45733c2`,
`07e52da45ed978954149aa35e74e876e` y `7150455b08fe6e0ee212b1ee428027a3`.
La huella editorial de 178 sigue siendo
`7974930a9b0ef6cebbd09fdc104d55ea9999d76834288a22423405b7d8d07a67`.

El administrador autorizó una protección temporal de base de datos con lista
explícita de identificadores sintéticos. Se implementaron su instalación,
prueba y retirada locales: el guard bloquea inserciones y aprobaciones ajenas
a la lista y exige etiqueta y URL sintéticas; los roles técnicos no pueden
modificar la lista. En PostgreSQL local se comprobaron bloqueo externo,
publicación y carrera sintética mediante la RPC, permisos y retirada segura.
El guard todavía no se ha instalado en staging. El session pooler de staging
aceptó una conexión administrativa y se observó el cerrojo transaccional; no
se ha probado aún una carrera real de publicación.

Se añadieron únicamente dos fixtures B.3 pendientes y claramente identificados,
con inventario `/tmp/radarrisas-motor-synthetic-hLgTIjic/inventory.json`:
`dedf23e3-a0cf-415b-b840-553ad3b93ec1` y
`6b527e33-3529-486a-8252-7ffb3f891617`. Sus observaciones y verificaciones son
sintéticas, no pruebas de fuentes reales, y jamás deben transferirse a
producción. La segunda ficha tiene año inferido sin atestación anual adicional.
El motor permanece desactivado; no se han publicado fixtures. B.3 sigue
abierta hasta contar con sesiones simultáneas efectivas y recuperación segura.

El inventario persistente se respaldó en
`/Users/sebastianfloresfuentes/Library/Application Support/RadarRisas/Staging Backups/b3-fixtures-ptsGvfxB/inventory.json`
(0600, SHA-256 `0390d66bc269e063c992808c43e31c2e7e93c1e9e4f20c413d26e169567f14db`).
`scripts/test-b3-same-candidate-staging.mjs` prepara la prueba A y el reintento
G con JWT reales, una lista de dos IDs y dos sesiones en espera del cerrojo;
el modo inferido no tiene atestación anual. El guard cierra por defecto la
publicación ajena a los fixtures; al terminar el runner apaga el motor,
archiva lógicamente solo eventos sintéticos de la lista y retira el guard.
Si no puede confirmar el apagado o la limpieza, conserva el guard y registra
la condición; no deben retirarse manualmente los triggers hasta verificar
MANUAL, fuentes vacías y ausencia de eventos sintéticos activos. No se han
eliminado eventos ni auditorías. El runner no cubre aún todos los escenarios
B.3 y su preparación no constituye evidencia de pruebas reales completadas.

La primera pareja recibió una advertencia automática `possible_match`; se
conservó íntegra para el caso ambiguo y no se suprimió la protección. Se creó
una segunda pareja con identidades sintéticas diferenciadas, ambas pendientes y
sin advertencia: `bb287ea2-8d67-4688-b3dc-0d17f0fc8bba` y
`f3a0ea1f-0243-42da-9df2-79c2a3f24754`. Sus observaciones y verificaciones son
exclusivamente sintéticas; la segunda usa año inferido sin atestación anual.
Inventario privado `b3-fixtures-ptsGvfxB/inventory-positive.json` (0600,
SHA-256 `28558d9b42b3554614ff741a0c2daa4084935b73d9796e4256c144b951304992`).
No se han publicado estas fichas ni instalado todavía el guard en staging.

### B.3: primeras carreras reales de staging

Con la protección temporal autorizada y después de probarla localmente, se
ejecutaron dos carreras reales de dos solicitudes automáticas sobre la misma
candidata: una con fecha explícita y otra con año inferido sin atestación anual.
En cada una se observaron dos sesiones esperando simultáneamente el cerrojo;
el resultado fue una publicación sintética y una solicitud bloqueada. El
reintento de la ejecución ganadora devolvió el mismo evento con idempotencia;
ambas decisiones quedaron en auditoría. Se utilizó JWT real de verificador y
administrador; el pooler solo se usó para guardia, barrera y observación.

Al concluir se desactivó el motor, se archivaron lógicamente los dos eventos
sintéticos (`61c7e0e7-8866-49fb-894b-b70b57dc4df0` y
`465ef86d-2d1a-47a7-bfa9-1737cfc10907`, `verified=false`) y se retiró la
protección. La auditoría y los fixtures se conservaron. Se comprobó MANUAL,
apagado, fuentes vacías, cero eventos sintéticos activos y ausencia del guard.
Excluyendo los cuatro fixtures B.3 y los dos eventos sintéticos, los conteos y
huellas de los 218 candidatos, 216 observaciones, 3 verificaciones, 63 vínculos
y 23 eventos preexistentes coinciden exactamente con la línea base anterior.
El artefacto privado `b3-fixtures-ptsGvfxB/same-candidate.json` registra IDs,
esperas, resultados, tiempos de respuesta y auditoría; no contiene tokens.

Esto cubre A y el reintento idempotente G para ambas fichas, pero aún no prueba
la interrupción real ni los escenarios B, C, D, E, F y H. B.3 permanece abierta.

### B.3: manual, apagado, fuente y edición concurrentes

Se repitió dos veces la carrera manual/automática para una misma candidata:
en una publicó el motor y el intento manual fue rechazado; en la otra publicó
el administrador y el motor bloqueó su intento. Se observó solapamiento de
dos sesiones y quedó un único evento sintético por función. Las pruebas de
apagado y desautorización de fuente pasaron dos repeticiones cada una; después
de confirmar cada cambio, una nueva solicitud quedó bloqueada por la nueva
configuración. Una prueba anterior del apagado alcanzó el `statement_timeout`
de PostgREST porque la barrera duraba 12 segundos: se conservó su artefacto
`disable-timeout.json` y se redujo la barrera a 7 segundos antes de repetir.

La prueba editorial pasó dos órdenes con sesiones solapadas. Si la edición se
confirmó primero, las notas quedaron íntegramente conservadas; si la publicación
se confirmó primero, el UPDATE administrativo afectó cero filas porque la
candidata dejó de estar pendiente. La acción del panel comprueba la ausencia de
fila y comunica que no se pudo guardar, por lo que no se presentó como edición
guardada ni se sobrescribieron notas. La primera interpretación del test había
tratado ese rechazo como fallo; se conservó `editorial-first-attempt.json`.
Los eventos sintéticos generados quedaron archivados y no verificados; no se
eliminaron auditorías. Los artefactos `manual-race.json`, `disable.json`,
`deauthorize.json` y `editorial-20261203.json` permanecen en el directorio
privado `b3-fixtures-ptsGvfxB`.

La sesión se reanudó el 3 de diciembre; las dos verificaciones sintéticas del
inventario 008 habían vencido y fueron renovadas con el JWT técnico, sin
atestación anual adicional. Su nuevo inventario es
`b3-fixtures-ptsGvfxB/inventory-008-refresh-20261203.json`. A esta altura,
staging contiene 234 candidatas, 232 observaciones, 21 verificaciones y 79
vínculos: los incrementos corresponden a fixtures B.3 y dos renovaciones
sintéticas, no a cambios de los registros reales. La huella editorial de las
178 candidatas reales seguía coincidiendo. El guard se retiró, MANUAL sigue
activo, el interruptor apagado y no hay fuentes autorizadas. Faltan las pruebas
de dos candidatas de una misma función, interrupción real y concurrencia con
históricos; B.3 continúa abierta.

### B.3: cierre de concurrencia en staging (3 de diciembre)

Se ejecutaron dos carreras adicionales de dos candidatas que representan la
misma función: una solicitud manual con revisión explícita frente a una
automática. En cada pareja hubo dos sesiones simultáneas y exactamente una
publicación sintética; el motor dejó la otra en revisión o bloqueada. Esta
prueba no pretende demostrar que dos solicitudes automáticas publiquen una
función ambigua: el motor las mantiene conservadoramente en revisión.
Artefactos privados: `duplicate-race-001.json` y `duplicate-race-002.json`.

Se probó dos veces una interrupción HTTP real tras observar la solicitud en
espera del cerrojo. Al reintentar el mismo `run_id`, el servidor devolvió el
mismo evento con `idempotent=true`, una sola decisión y una sola publicación
por candidata. Una de las dos observaciones tenía año inferido sin atestación
anual. Las publicaciones sintéticas `3aabcac2-051b-4f6c-9be6-803fed1ae2d1`
y `3bc14b08-ca2-4d1c-8d47-0483cf355696` se archivaron y desverificaron.
Inventario privado `inventory-interruption-20261203.json`; artefacto
`interruption-20261203.json`. Esta interrupción ocurrió mientras la operación
esperaba el cerrojo; no cubre todas las posibles fallas de red o procesos.

Se insertaron exclusivamente para la prueba dos eventos sintéticos archivados y
no verificados: `14c9421f-54c1-47ae-a05b-6f10e408572c` (misma función) y
`dff2ad98-6df5-433d-b44d-70bd50d901c0` (URL reutilizada, año anterior).
Dos solicitudes simultáneas para cada candidata no reactivaron ninguno: el
primer par quedó bloqueado por historial y el segundo en revisión por identidad
e historial ambiguos. Artefacto privado `historical-20261203.json`. Todos los
fixtures y eventos sintéticos B.3 deben excluirse de producción; se conserva
la auditoría y no se han eliminado registros.

Al finalizar se comprobó `MANUAL`, interruptor apagado, fuentes `{}`, cero
eventos sintéticos activos, guard temporal y sus triggers retirados. Las 178
candidatas de referencia mantienen íntegros sus 15 campos y la huella SHA-256
`7974930a9b0ef6cebbd09fdc104d55ea9999d76834288a22423405b7d8d07a67`.
Comparados individualmente con la instantánea previa, permanecen idénticos
218 candidatos, 216 observaciones, 3 verificaciones, 63 vínculos, 2 enlaces
verificados y 1 evidencia anual; ninguno falta. Excluidos los fixtures B.3,
los 23 eventos previos conservan su huella
`7150455b08fe6e0ee212b1ee428027a3`. Hay 240 candidatas y 39 eventos en total;
los incrementos son sintéticos, con auditoría adicional esperada. No se ha
habilitado publicación real ni modificado producción.

Validaciones: 93 pruebas unitarias; integración PostgreSQL local con guard,
permisos y concurrencia; ESLint; TypeScript; build Webpack; actionlint 1.7.12;
y `git diff --check`. La primera ejecución de actionlint no estaba en PATH;
se utilizó temporalmente el binario oficial sin añadir dependencias al proyecto.
Se cierra exclusivamente B.3; la recuperación mediante migración compensatoria
requiere autorización separada y la entrega B completa sigue abierta.

## B.4: preparación local de recuperación (pendiente autorización de staging)

Se comprobó `8dc306d` limpio al inicio, proyecto `stckxqupsgcaifpwpshv`,
historial hasta `202612010004` y configuración MANUAL/apagado/fuentes vacías.
Se generó fuera de Git el respaldo privado `b4-before-a3qVoPKC/staging.dump`
(SHA-256 `85b97d76dda63cc171636511557674fd95f25418f3294570c39d18e6fa5fd316`),
acompañado de manifiesto de conteos, huellas, roles y ACL, y de pertenencias
de roles. Contiene tanto registros reales como sintéticos B.3: no transferir
fixtures a producción. El respaldo no incluye identidades completas de auth,
contraseñas, servicios externos ni configuración completa de Supabase.

El respaldo se restauró en PostgreSQL 17 local sin red, con referencias auth
mínimas sin credenciales. Las huellas y conteos de las 17 tablas incluidas,
incluido el historial, coincidieron con lecturas de staging: 240 candidatas,
39 eventos, 238 observaciones, 29 verificaciones, 85 asociaciones, 27
decisiones y 37 migraciones. La primera restauración reveló que faltaban los
UUID referenciados de `auth.users`; se repitió con referencias mínimas locales
derivadas del mismo dump, tras lo cual se aplicaron todas las claves foráneas.

Se prepararon dos migraciones nuevas, sin aplicar en staging:

- `202612010005_emergency_publish_lockdown.sql`: cierra la RPC de publicación
  mediante un rechazo incondicional, con configuración previamente cerrada.
- `202612010006_restore_validated_publish_engine.sql`: restablece la RPC
  exactamente validada, conservando el evaluador y constructor de `004`.

En cada migración se serializan precondiciones, sustitución y permisos con el
cerrojo compartido en una sola sentencia. Si cambian definiciones o el motor
no está cerrado, se aborta. Se verificó el ciclo completo con el dump y 16
tablas de datos intactas, el historial local 37→38→39, permisos, rechazo de
publicación durante el bloqueo, rechazo de configuración abierta y rechazo de
una restauración fuera de secuencia. El historial local fue simulado en la
misma transacción; la reconciliación real de CLI en staging sigue pendiente.
Las regresiones sintéticas del motor, permisos, identidad e idempotencia y
concurrencia también pasaron después de ejecutar ambas compensaciones en la
base de fixtures. La política temporal permanece en las funciones compartidas
inalteradas y en la RPC restaurada con la misma huella.

Pasaron 93 unitarias, integración PostgreSQL con recuperación y concurrencia,
ESLint, TypeScript, build Webpack, actionlint 1.7.12 y `git diff --check`.
`STAGING_MOTOR_RECOVERY.md` contiene los pasos y límites, incluido el riesgo de
que aplicar SQL y registrar su historial sean operaciones distintas. No se ha
aplicado ninguna migración B.4 en staging ni habilitado publicación real.
B.4 y la entrega B siguen abiertas hasta autorización y prueba efectiva en
staging; no se ha modificado producción ni realizado push.

### B.4 y entrega B: ciclo efectivo de recuperación en staging

Con autorización expresa, se verificó la rama y el respaldo privado
`b4-before-a3qVoPKC`: su SHA-256 coincidió, la restauración en PostgreSQL sin
red pasó, y las 16 tablas, cinco definiciones y ACL, ocho roles, 13
pertenencias y 37 migraciones coincidieron con staging. La huella editorial
de las 178 candidatas seguía siendo
`7974930a9b0ef6cebbd09fdc104d55ea9999d76834288a22423405b7d8d07a67`.
Los 39 eventos coincidían con el respaldo, incluidos los 23 de la línea base;
los fixtures B.3 permanecen identificados y excluidos de producción.

Se aplicó `202612010005` exclusivamente en `stckxqupsgcaifpwpshv`: con JWT
real del verificador, la RPC devolvió el rechazo de emergencia `55000`; el
diagnóstico y la lectura administrativa devolvieron HTTP 200. Se verificaron
datos, permisos y funciones antes de registrar `005`; después se confirmó el
historial con 38 migraciones. Se aplicó y verificó `202612010006`, se registró
y se confirmó el historial con 39 migraciones. La RPC, el evaluador y el
constructor recuperaron sus definiciones y ACL exactas. Ninguna otra migración
se aplicó y las versiones anteriores no se modificaron.

Después se ejecutaron 18 casos sintéticos en dos transacciones revertidas,
usando claims simulados: fecha confirmada, inferencia en HYBRID y EXTENDED,
inferencias contradictorias o sin evidencia, MANUAL, apagado, fuente no
autorizada, verificación vencida, discordante o ausente, rechazado, vencido,
archivado e idempotencia. Las publicaciones de esos fixtures solo existieron
dentro de subtransacciones revertidas. Por separado, con JWT real se comprobó
el bloqueo por motor apagado, reintento idempotente y rechazo anónimo; se
conservó exactamente una decisión sintética bloqueada en auditoría, con
`run_id=05e29820-a8c5-4fa0-b7fd-b89f85eabdf1`. No quedó helper temporal.
Las regresiones de identidad, duplicados, conservación editorial, permisos y
concurrencia se ejecutaron además contra la versión restaurada en PostgreSQL
local; no se representan como nuevas carreras remotas.

Al finalizar, excluida únicamente esa nueva decisión de auditoría, las 16
tablas coinciden íntegramente con la copia inicial; las 178 fichas conservan
sus campos y huella, y los 39 eventos están intactos. Hay 28 decisiones en
vez de 27; no hay eventos sintéticos activos ni permisos temporales. La
configuración es MANUAL, apagada y sin fuentes autorizadas. Pasaron 93 pruebas
unitarias, integración PostgreSQL, regresiones y concurrencia locales, ESLint,
TypeScript, build Webpack, actionlint y `git diff --check`.

Se cierran B.4 y la entrega B dentro del alcance técnico validado. Siguen
pendientes la entrega C, optimización de cobertura, ampliación de verificaciones,
validación comercial y archivado, y validación integral previa a producción.
Este cierre **no autoriza ni acredita preparación para activar publicación
automática en producción**. No se modificaron producción ni `main`, y no se
hizo push. El respaldo SQL no recupera identidades completas de Auth,
contraseñas ni configuración de Supabase.

## C.1: centro de control preparado localmente; staging pendiente

Se inició desde `364a11a` limpio; staging `stckxqupsgcaifpwpshv` mantiene
historial hasta `202612010006`, MANUAL, interruptor apagado y ninguna fuente.
Se creó `/admin/control`, enlazado desde el panel existente, con lectura RLS
del estado e historial, fuentes, formulario administrativo, apagado de
emergencia y simulación informativa. La página identifica como desconocidas
las cifras y preparación no verificables; HYBRID y EXTENDED se describen con
sus criterios informativos actuales equivalentes. Las fuentes se autorizan
individualmente y la activación exige confirmación explícita. Los errores no
se presentan como cambios confirmados.

El diagnóstico instalado solo permite acceso al verificador, y la RPC de
configuración original no admite revisión esperada; por ello se preparó la
migración aditiva `202612010007_admin_control_center.sql`, **no aplicada en
staging**. Contiene una RPC administrativa con control de revisión bajo el
cerrojo transaccional existente, apagado administrativo bajo el mismo cerrojo
y un diagnóstico de lectura para administradores que reutiliza exactamente
el constructor y evaluador compartidos. No altera la política temporal ni
otorga funciones internas a usuarios técnicos; solo admite `a2-v1` en el
adaptador nuevo. El RPC anterior de configuración sigue disponible para
administradores: el control de revisión protege las escrituras del centro,
no prohíbe por sí solo llamadas deliberadas al RPC anterior.

La migración pasó integración PostgreSQL local, incluidos usuario no admin,
roles anónimo y técnico, configuración inválida, dos cambios simultáneos con
la misma revisión, diagnóstico y desactivación. Pasaron 93 unitarias, ESLint,
TypeScript, build Webpack, actionlint y `git diff --check`. La interfaz se
observó con sesión administrativa de staging en escritorio, tablet y móvil;
la consulta simulada mostró el error esperado al faltar la RPC administrativa.
No se probó guardar ni desactivar contra staging, y la simulación real y los
estados de éxito todavía requieren instalar y validar la migración autorizada.
La huella editorial de 178 candidatas permanece
`7974930a9b0ef6cebbd09fdc104d55ea9999d76834288a22423405b7d8d07a67`.

C.1 sigue **abierta**: antes de aplicar `202612010007` en staging se requiere
autorización expresa. No hay commit de cierre, no se han autorizado fuentes,
ni se ha modificado producción o hecho push. Después de la autorización deben
validarse las RPC con sesiones reales, los controles y errores en la interfaz,
la concurrencia y la integridad, sin habilitar publicaciones reales.

### C.1: migración 007 validada parcialmente en staging; conflicto pendiente

El administrador autorizó únicamente `202612010007`; se aplicó y registró en
`stckxqupsgcaifpwpshv`. Las tres RPC añadidas son `SECURITY DEFINER` con
`search_path` vacío y comprueban la identidad administrativa; anónimo, ingesta
y verificador carecen de EXECUTE. Con JWT reales, los tres roles recibieron
401/403 al intentar cada adaptador y el diagnóstico administrativo funcionó;
un modo manipulado fue rechazado. No existe credencial de usuario autenticado
no administrador de prueba disponible: ese caso se comprobó en PostgreSQL local,
no mediante una sesión real de staging.

Se generó el respaldo privado `c1-before-WSR11f0o/staging.dump` (SHA-256
`df015fe0e81f633eb2f4dfefcbbd9f89fb28ca31ac1801142f869b9722dbb5f3`) con
manifiesto de 16 tablas, funciones, ACL y roles. Se restauró en PostgreSQL
local aislado; el script de recuperación se detuvo en su comprobación histórica
porque esperaba la versión `004` y el respaldo ya contenía `006`. La carga de
esquema, datos y constraints se completó antes de esa comprobación; no debe
presentarse como ciclo B.4 completo para este respaldo. No contiene Auth
completo, contraseñas ni configuración completa de Supabase.

El panel local conectado a staging mostró las seis fuentes y el estado real;
el diagnóstico sintético devolvió bloqueo e identidad ambigua sin escribir.
Dos vistas partieron de la revisión 38: una guardó MANUAL/apagado/sin fuentes
y la otra recibió el aviso de revisión obsoleta mediante comprobación previa.
El apagado de emergencia funcionó desde la vista antigua. Los cambios legítimos
de configuración son las revisiones 38–41, todas MANUAL, apagadas y sin fuentes;
las 37 entradas anteriores permanecen intactas. Se corrigió localmente la
pérdida de la confirmación visual al refrescar y se limitó el tiempo de espera.

**Bloqueo de cierre**: una llamada REST directa a la RPC `007` con revisión
obsoleta no respondió antes de 15 segundos, aunque una llamada directa a
PostgreSQL comprobó que rechaza la revisión con SQLSTATE `40001`. La causa
exacta de la espera en la ruta HTTP no está confirmada. La comprobación previa
de la aplicación mitiga el caso habitual pero no elimina la carrera entre esa
lectura y la RPC; por tanto, no se considera validada la respuesta HTTP ante
dos escrituras realmente simultáneas. Se preparó, **solo como borrador local**,
`supabase/drafts/202612010008_admin_revision_conflict.sql`: conserva permisos,
autorización, cerrojo y revisión, y cambia el conflicto de negocio a `PT409`.
PostgreSQL aislado pasó las pruebas de permisos, validación y concurrencia con
ese borrador; no se ha verificado su comportamiento HTTP en staging. Para
aplicarlo se necesita autorización explícita y una migración nueva versionada.

La última comparación confirmó 240 candidatas y 39 eventos preexistentes,
observaciones, verificaciones y asociaciones sin cambios; la huella de las 178
candidatas de referencia no cambió. Hay 41 entradas de historial de
configuración y 28 decisiones comerciales; el estado final es MANUAL, apagado y
sin fuentes. Pasaron 93 unitarias, integración PostgreSQL local, ESLint,
TypeScript, build Webpack y actionlint. C.1 sigue abierta y no se ha hecho
commit ni push; producción no se modificó.

### C.1: corrección 008 aplicada; prueba no administradora pendiente

Se aplicó y registró `202612010008_admin_revision_conflict.sql` exclusivamente
en staging, después de probarla localmente y crear el respaldo privado
`c1-008-before-NJZFgAHm/staging.dump` (SHA-256
`a2d718cc1587de1533a212362c6d775207a7dcea007c99f53981a1ddc931acf9`).
Se conservaron las definiciones del motor, permisos y huellas de las 16 tablas.
El mecanismo usa `PT409` solo para la revisión obsoleta y sigue distinguiendo
un `40001` genuino de serialización. No se confirmó la causa exacta de la
espera HTTP anterior; después de `008` la prueba sí devolvió 409/PT409.

Con dos sesiones JWT administrativas independientes: revisión vigente 200,
revisión obsoleta 409, tres carreras con una respuesta 200 y otra 409 cada
una (197–211 ms), y 409 cuando una segunda sesión cambió la revisión después
de la lectura. El apagado desde una sesión obsoleta devolvió 200. Una respuesta
interrumpida se resolvió mediante dos lecturas consistentes, sin reintentar;
el primer resultado no se asumió cancelado. El registro privado sin secretos
es `c1-008-before-NJZFgAHm/http-results.json`.

En el panel real se verificaron guardado, conflicto, actualización del estado
y conservación de la edición sin guardar; para repetir se exige una nueva
confirmación. La simulación es informativa y no escribe. Se probaron errores
de permisos, validación, serialización, comunicación y espera mediante
pruebas locales, y se observaron las vistas de escritorio, tablet y móvil;
no se guardaron capturas con información privada. Administrador, anónimo,
ingesta y verificador reales se validaron previamente contra `007`; el usuario
autenticado no administrador todavía requiere completar su creación y prueba.

La creación de la cuenta fue autorizada, pero el registro público de Auth
agotó el límite de correo; no se creó usuario. Las contraseñas temporales sin
cuenta asociada se retiraron del llavero. El dashboard de staging requiere
creación manual de la cuenta y entrada segura de la contraseña; no solicitarla
por chat. La redirección de autenticación del dashboard expuso temporalmente
información sensible de sesión en una salida de la herramienta; no incluirla
en archivos ni mensajes. Revisar la revocación focalizada al finalizar, sin
revocar una integración legítima indiscriminadamente.

Se confirmaron las 178 candidatas de referencia sin cambios editoriales, 39
eventos intactos y observaciones/verificaciones/asociaciones sin cambios.
Las 41 entradas anteriores del historial de configuración se conservaron y se
añadieron nueve entradas de pruebas, todas MANUAL, apagadas y sin fuentes.
Estado actual de staging: revisión 50, MANUAL, apagado, sin fuentes. Pasaron
95 unitarias, integración PostgreSQL, concurrencia local, ESLint, TypeScript,
build Webpack, actionlint y `git diff --check`. C.1 sigue abierta hasta probar
la identidad no administradora y revisar la sesión expuesta. No hubo push,
commit ni cambios en producción.

### C.1: HTTP de concurrencia corregido; falta usuario no administrador

Con autorización expresa se convirtió el borrador en
`supabase/migrations/202612010008_admin_revision_conflict.sql`, se probó en
PostgreSQL local y se aplicó y registró solo en `stckxqupsgcaifpwpshv`.
El respaldo previo privado `c1-008-before-NJZFgAHm/staging.dump` tiene SHA-256
`a2d718cc1587de1533a212362c6d775207a7dcea007c99f53981a1ddc931acf9`; su
manifiesto contiene funciones, ACL y huellas. No incluye Auth completo ni
contraseñas. La espera anterior de más de 15 segundos por HTTP con `40001` y
el rechazo inmediato en PostgreSQL son hechos observados; la causa exacta de
la espera no se determinó. `008` usa `PT409` solo para revisión obsoleta y no
transforma fallos reales de serialización `40001` en conflictos de negocio.

Con dos JWT administrativos independientes se obtuvo 200 para una revisión
vigente y 409/PT409 para una obsoleta. Tres carreras dieron exactamente un
200 y un 409, con tiempos aproximados de 197–211 ms; un cambio entre la lectura
previa y la RPC también fue rechazado. El apagado desde una vista obsoleta se
confirmó. Una solicitud con respuesta interrumpida se resolvió mediante dos
lecturas consistentes, sin repetir la escritura. El artefacto privado sin
credenciales es `c1-008-before-NJZFgAHm/http-results.json`.

La interfaz mostró éxito, conflicto y apagado; conserva una edición no
guardada al actualizar el estado tras un conflicto y exige confirmar de nuevo.
La simulación se comprobó sin escrituras. Dos pruebas unitarias distinguen
conflictos, serialización, permisos, validación y tiempos de espera con
resultado incierto. La prueba con anónimo, ingesta y verificador reales rechazó
las tres RPC administrativas, y el diagnóstico administrativo funcionó.

Se autorizó crear una cuenta no administradora real, pero Auth rechazó el
registro público y luego informó límite de envío de correo; no se creó usuario
ni se modificó configuración de Auth. Se retiraron del llavero las cuatro
entradas temporales generadas sin cuenta asociada. El dashboard requiere MFA;
la prueba real no administradora continúa pendiente. Se necesita intervención
del propietario para completar la autenticación administrativa y crear la
cuenta de prueba sin compartir credenciales por chat. Mientras tanto C.1
permanece abierta y no hay commit de cierre.

Las 178 candidatas mantienen su huella editorial y las 16 tablas, salvo la
configuración e historial legítimos de prueba, coinciden con el respaldo;
los 39 eventos, observaciones y verificaciones no cambiaron. Se conservaron
las 41 entradas anteriores del historial y se agregaron nueve entradas de
prueba, todas MANUAL, apagado y sin fuentes. Estado final: revisión 50,
MANUAL, apagado, sin fuentes; ninguna publicación real. Pasaron 95 pruebas
unitarias, integración PostgreSQL local, ESLint, TypeScript, build Webpack,
actionlint y `git diff --check`. Las vistas de escritorio, tablet y móvil se
observaron; no se guardaron capturas con información administrativa. No se
modificaron producción ni `main`, ni se hizo push.

### C.1: cierre funcional y cuenta no administradora

El propietario creó en staging la identidad de prueba independiente
`radarrisas-c1-staging@radarrisas.invalid`, sin asignarle administración.
Con un JWT real de rol `authenticated`, las RPC administrativas de cambio,
apagado y diagnóstico rechazaron las tres solicitudes con HTTP 403. Las rutas
`/admin`, `/admin/control` y `/admin/import` redirigieron a la autenticación;
Next.js emitió HTTP 200 por respuesta transmitida con redirección interna, por
lo que se verificó la redirección en el contenido, no solo el código HTTP.
Las sesiones de la cuenta sintética se cerraron globalmente al terminar. El
script reproducible es `scripts/test-c1-nonadmin-access.mjs`; requiere la
contraseña por entorno y comprueba el identificador de staging antes de actuar.

Se volvió a comprobar el manifiesto: 240 candidatas totales, 39 eventos,
41 migraciones, funciones y ACL conservadas, revisión 50, MANUAL, apagado y
sin fuentes. Las 178 candidatas de referencia permanecen en la huella previa;
no hubo publicaciones reales. Las pruebas finales incluyeron 95 unitarias,
integración PostgreSQL y concurrencia, ESLint, TypeScript, build Webpack y
actionlint. Las capturas no se guardaron por contener información privada;
la revisión visual de escritorio, tablet y móvil ya se realizó.

La sesión del dashboard que mostró información sensible se cerró y el portal
confirmó el cierre. Esto no demuestra la revocación del token OAuth de GitHub
que también pudo exponerse. No se revocó toda la autorización de la aplicación,
pues podría afectar integraciones legítimas. Queda pendiente la revocación
individual mediante el propietario de la aplicación OAuth o un mecanismo de
GitHub apropiado; no se debe considerar ese token revocado sin confirmación.

C.1 queda cerrada funcionalmente; la entrega C completa y el incidente OAuth
permanecen abiertos. No se inició C.2 ni se modificó producción o `main`.

### Incidente de sesión y OAuth: diagnóstico inicial

El contexto registrado indica exposición potencial de datos temporales de la
sesión del dashboard de Supabase y de un token del proveedor GitHub durante la
redirección de autenticación. El dashboard confirmó el cierre de sesión, pero
esto no demuestra la revocación del token GitHub. Su vigencia, permisos y
nombre exacto de la autorización no se verificaron. No se volvió a consultar
ni reproducir la salida sensible. El incidente continúa abierto.

Una búsqueda por patrones comunes en el árbol de trabajo, el historial Git
accesible y el respaldo C.1 no binario no produjo coincidencias. El directorio
de sesiones locales esperado para el 4 de diciembre no estaba disponible y
no pudo examinarse. La comprobación no cubre todos los
formatos, logs de herramientas, archivos binarios ni ubicaciones externas;
no acredita ausencia completa de exposición. No se modificaron evidencias ni
autorizaciones. Una comprobación de solo lectura confirmó staging en MANUAL,
apagado y sin fuentes; las tres ejecuciones comerciales recientes consultadas
en GitHub finalizaron correctamente. No se probó ninguna escritura.

GitHub admite revocación individual de credenciales expuestas mediante su API
si el valor está disponible; la revocación desde Authorized OAuth Apps afecta
la autorización y sus tokens. Debe identificarse primero la aplicación exacta
y evaluar dependencias. No se solicitó ni almacenó el valor comprometido, y
no se ha demostrado su invalidación. La cuenta propietaria debe decidir el
procedimiento y autorizar expresamente cualquier revocación.

La captura facilitada por el propietario muestra una aplicación OAuth llamada
Supabase, desarrollada por supabase, con acceso de lectura a direcciones de
correo. Es coherente con el inicio de sesión utilizado, pero no identifica por
sí sola el token expuesto. El propietario decidió expresamente no revocar
autorizaciones ni modificar credenciales. El incidente sigue abierto: no hay
confirmación de que el token se haya invalidado o haya caducado. No se harán
revocaciones ni cambios de credenciales sin nuevas instrucciones.

Una nueva consulta de solo lectura al proyecto de staging
`stckxqupsgcaifpwpshv` confirmó MANUAL, apagado y ninguna fuente autorizada.
C.1 permanece cerrada funcionalmente en `e9f18d3`; C.2 no se ha iniciado y
queda pendiente de instrucciones específicas del propietario.

### C.2: avance local, integración todavía incompleta

Se verificó staging mediante el manifiesto privado de C.1: 41 migraciones,
última `202612010008`, 240 candidatas y 39 eventos; las huellas protegidas y
ACL coinciden con la referencia. El motor permanece en MANUAL, apagado y sin
fuentes. No se escribieron candidatos ni se cambió la configuración.

El descubrimiento genera ahora una identidad de ejecución y recibos por fuente
con huellas SHA-256 de los archivos obtenidos. La construcción de evidencia
comprueba el recibo cuando existe y puede exigirlo mediante
`RADARRISAS_REQUIRE_PIPELINE_RUN=true`; conserva compatibilidad con ejecuciones
anteriores. `scripts/lib/pipeline-run.mjs` incorpora comprobación de etapas y
selección determinista por lotes, con pruebas para artefactos de otra ejecución,
dependencias incompletas, ambigüedades y reanudación. Estos componentes son
parciales: todavía no enlazan de extremo a extremo el feed, las RPC, el
verificador ni la publicación; el hash de un archivo no prueba la autenticidad
de la fuente ni autoriza una publicación.

La asociación previa `associate-evidence-staging.mjs` usa una cohorte y un
identificador de ejecución fijados, por lo que no es apta para un flujo general.
El verificador existente recibe identificadores explícitos y mantiene una
identidad separada; la selección segura y la entrega de identificadores entre
etapas aún deben conectarse sin permisos administrativos. La separación de
entornos de GitHub y la comprobación transaccional definitiva deben conservarse.
No se modificaron workflows ni cron. El incidente OAuth sigue abierto.

La comparación informativa de 178 candidatas en tres modos terminó con 534
comparaciones, cero divergencias y cero diferencias de motivos: por cada modo,
133 revisión, 45 bloqueadas y cero elegibles. Son resultados informativos a
`2026-12-04T16:56:07.879Z`, no decisiones efectivas de publicación. El artefacto
privado se guardó en `parity-b2-g1lhnv/parity.json`, fuera del repositorio.

Pasaron 97 pruebas unitarias, integración PostgreSQL y concurrencia, ESLint,
TypeScript, build Webpack y actionlint. TypeScript encontró duplicados generados
en `.next/types`; se apartó ese directorio a `/tmp/radarrisas-c2-next-types-Girpox`
y se reconstruyó secuencialmente. C.2 no está terminada ni validada remotamente;
no se creó commit de cierre. Cualquier prueba positiva con escrituras o nuevos
fixtures en staging requiere autorización separada, como indicó el propietario.

### C.2: asociación dinámica local (avance, sin cierre)

La migración local `202612010009_resolve_source_observation.sql` resuelve una
observación persistida de una ejecución concreta contra candidatas pendientes
por fuente, identificador original y fecha y hora originales. Reutiliza la RPC
de asociación existente; no usa la URL como identidad. Rechaza roles no
autorizados o deshabilitados, y devuelve revisión, ausencia o ambigüedad sin
asociar. El script de asociación consume ahora los identificadores devueltos
por la persistencia y exige la misma ejecución; ya no utiliza la cohorte de
178 ni el identificador fijo anterior. El archivo parcial de persistencia queda
incompleto hasta registrar todos los resultados y ambos artefactos están
excluidos de Git. La reejecución utiliza la idempotencia de las RPC existentes.

La migración `009` y su prueba de permisos e idempotencia se aplicaron solo en
PostgreSQL local aislado. No se ha aplicado en staging. Para un eventual
rollback de `009`, previa autorización y comprobación de dependencias y
sesiones, se debe preparar y probar una migración compensatoria que revoque la
ejecución y retire únicamente la nueva función; no revierte ni elimina
asociaciones o candidatas. No ejecutar este procedimiento en producción.

La comparación de las referencias HYBRID de `2026-12-01T20:11:14.878Z` y
`2026-12-04T16:56:07.879Z` muestra 24 cambios de revisión a bloqueo: los 24
añaden `funcion_iniciada_o_finalizada`, conservan identificador de observación
y contexto registrado, y ninguno tenía ese motivo en el resultado anterior.
Esto es consistente con el cambio de instante; no demuestra por sí solo que
no existieran otros cambios externos no reflejados en esos artefactos.

El paso de las asociaciones al verificador y al motor, la prueba integrada
completa desde descubrimiento y las pruebas positivas de publicación sintética
del flujo nuevo aún están pendientes. Las pruebas de motor previas no son
prueba integral de esta conexión. No se ejecutó ninguna escritura en staging,
no se declaró cerrada C.2 ni se creó commit de cierre.

### C.2: coordinador de verificación aún bloqueado preventivamente

Se añadió `scripts/verify-and-evaluate-associated-staging.mjs` para consumir
asociaciones de la ejecución actual, usar exclusivamente la identidad del
verificador y llamar al verificador existente y a la RPC del motor. El modo
de escritura permanece deliberadamente bloqueado: aún falta verificar en el
servidor que la observación del recibo esté asociada al candidato indicado y
que la verificación persistida empleada corresponda a esa asociación. Un
archivo local no proporciona esa garantía. También falta comprobar de extremo
a extremo recuperación, concurrencia y el resultado incierto antes de quitar
el bloqueo. No se ejecutó ninguna publicación mediante este coordinador.

En PostgreSQL local pasaron de nuevo las pruebas existentes del motor, permisos,
concurrencia y asociación `009`; pasaron 97 unitarias. Esas regresiones no son
una demostración integrada desde descubrimiento. No se aplicó `009` ni se
escribió en staging. Los escenarios integrales y la publicación sintética del
flujo nuevo siguen pendientes; C.2 permanece abierta y sin commit de cierre.

### C.2: vinculación transaccional validada con fixture local

Se preparó la migración local `202612010010_publish_bound_verification.sql`.
La RPC nueva valida candidato, observación, enlace persistido, identidad de
origen, verificación, hash, vigencia, conflictos y verificador habilitado.
Usa el mismo advisory lock del motor y bloqueos compartidos sobre tablas de
enlaces, verificaciones y principales durante la transacción; luego delega la
decisión y auditoría en la RPC existente. Estos bloqueos abarcan tablas enteras:
su impacto y riesgo de espera deben evaluarse antes de cualquier aplicación
remota. No se modificaron ni aplicaron migraciones en staging.

La prueba SQL local rechazó observación, verificación y candidato incorrectos,
hash alterado, verificación vencida y una actualización concurrente de hash.
Ninguno creó eventos. Con un fixture previamente preparado se publicó una
función sintética y la repetición devolvió el resultado idempotente: un evento
y una decisión de auditoría. Se verificaron permisos contra anónimo,
authenticated e ingesta. Esto NO constituye la prueba integral desde
descubrimiento; el candidato y la evidencia del fixture se preparan mediante
una ayuda de pruebas. Persisten los escenarios integrales solicitados.

El verificador devuelve ahora el identificador de la verificación persistida;
el coordinador apunta a la nueva RPC, pero su escritura sigue bloqueada hasta
demostrar la integración y recuperación de extremo a extremo. Pasaron 97
unitarias, PostgreSQL local con permisos y concurrencia, ESLint, TypeScript,
build Webpack, actionlint y `git diff --check`. C.2 permanece abierta; no se
ha realizado ninguna escritura en staging ni publicación real. El incidente
OAuth sigue abierto y no se alteraron credenciales.

### C.2: primera cadena sintética local y medición de bloqueos

Con `RADARRISAS_TEST_PIPELINE_E2E=true` el arnés crea una función inexistente a
partir de un payload controlado con formato de Club San Miguel. Ejecuta el
parser real y normalización compartida, ingesta por RPC, registro de evidencia,
asociación `009`, selección por lotes, lectura de la observación mediante RPC
de verificador, comparación independiente del payload mediante el adaptador,
registro de verificación y enlace, y publicación mediante `010` y el motor.
No se insertaron directamente los resultados intermedios. La fuente es un
fixture leído dos veces en memoria, no un servicio HTTP ni una comprobación
de red o DNS; la prueba invoca componentes y RPC desde el arnés, no el script
coordinador operativo, cuya escritura permanece bloqueada.

En la última ejecución local el run fue `61e41cd1-0d99-408f-8d29-e7fc7f4645a2`:
se crearon una candidata, una observación, una asociación y una verificación;
motor apagado, MANUAL y fuente no autorizada bloquearon con sus motivos. La
configuración sintética permitida produjo un evento y una decisión publicada;
la reingesta y repetición conservaron un evento y una decisión. Precio y
disponibilidad del fixture eran desconocidos. Todo ocurrió en PostgreSQL Docker
efímero; no se creó ningún registro en staging.

`010` adquiere primero el advisory lock transaccional `19771024`, después
`SHARE` sobre `event_evidence_links`, `event_source_verifications` y las dos
tablas de principales; luego bloquea la candidata y el motor consulta la
configuración bajo su propia protección. Los bloqueos duran hasta commit o
rollback y `SHARE` entra en conflicto con escrituras `ROW EXCLUSIVE` en esas
tablas. La publicación y la administración que usen el advisory lock también
se serializan; la actualización comercial no toca esas tablas directamente,
pero otros locks o transacciones podrían producir esperas indirectas. Un orden
inverso en otra transacción podría provocar interbloqueo: no se ha descartado
para todas las rutas. En una prueba local la escritura independiente de
verificación esperó 1912 ms mientras se mantuvo abierta deliberadamente la
transacción 2 s. Reejecuciones idempotentes con 250, 1000 y 5000 candidatas
sintéticas adicionales tardaron respectivamente 4.709, 3.825 y 4.052 ms;
no miden una publicación nueva ni permiten estimar producción.

No se sustituyeron los bloqueos por locks de fila, que no impiden inserciones
concurrentes de verificaciones. Su aceptabilidad de rendimiento no está
demostrada y sigue pendiente una alternativa validada o medición más amplia.
No se han cubierto todos los escenarios integrales negativos e inferidos, ni se
ha habilitado el coordinador de staging. Se apartaron duplicados generados de
`.next/types` a `/tmp/radarrisas-c2-types-cZQ8km` y se reconstruyó; no se
eliminó código fuente. Las migraciones `009` y `010` siguen exclusivamente
locales; C.2 y el incidente OAuth permanecen abiertos.

### C.2: HTTP local y coordinación compartida (avance parcial)

El arnés y el script de staging usan ahora la misma función de coordinación
`scripts/lib/associated-coordinator.mjs` para las etapas de verificación y
decisión. La prueba de integración usa callbacks locales y RPC reales en
PostgreSQL aislado; no ejecuta el punto de entrada completo de GitHub Actions,
la autenticación JWT real ni el script operativo de verificación. La escritura
del coordinador de staging permanece bloqueada. No se han preparado workflows
adicionales ni se ha ejecutado ninguno remotamente.

Una fuente HTTP en loopback sirvió un payload de Club San Miguel en lecturas
independientes de descubrimiento y verificación. La prueba local recorrió la
coordinación compartida y produjo un evento, una decisión de auditoría y una
reingesta idempotente; run `b774a912-34ac-42dc-bee5-467edc4ab284`. Motor
apagado, MANUAL y fuente no autorizada bloquearon sin publicar. Una prueba
HTTP separada comprobó 200, 503, timeout, JSON inválido y cambio contradictorio
entre lecturas. Esta infraestructura usa `fetchJson` y `compareClubListing`,
no la ruta de red endurecida `fetchOfficialSource`: no demuestra DNS fijado,
restricciones SSRF ni redirecciones en el entorno sintético. No se debilitaron
las protecciones de red operativas.

Con 5 publicaciones sintéticas nuevas por volumen, en transacciones locales
con los registros de carga insertados y sin concurrencia de publicación, la
mediana/p95/máximo observados fueron 1.406/8.545/8.545 ms para 250 candidatas
adicionales, 1.625/8.297/8.297 ms para 1000 y 2.321/8.189/8.189 ms para 5000.
Solo son cinco muestras por volumen; p95 es el máximo de esta muestra pequeña,
no un percentil estable ni una estimación de producción. Una escritura de
verificación esperó 1919 ms mientras se mantuvo la transacción de publicación
abierta deliberadamente 2 s. No se ha caracterizado todavía todo el tráfico,
el rendimiento de lotes, el orden de todas las rutas ni descartado deadlocks.
No se cambió `010` para relajar los bloqueos.

Siguen pendientes el flujo completo por los puntos de entrada operativos,
workflows, escenarios integrales inferidos y negativos, recuperación y pruebas
de concurrencia exhaustivas. No se aplicaron `009` ni `010` en staging; C.2 y
el incidente OAuth siguen abiertos.

### C.2: seguimiento persistente y protecciones locales adicionales

Se creó `C2_TASKS.md` y se protegió el avance anterior con el commit local
`c0cf3ee`; este commit no cierra C.2. La búsqueda de patrones de credenciales
en los cambios preparados no mostró coincidencias. Se añadieron pruebas del
transporte HTTPS con socket simulado para DNS fijado, tamaño declarado y en
stream, MIME y timeout; junto con las pruebas existentes de dominios, SSRF,
DNS y redirección pasaron las pruebas focalizadas. No equivalen a probar TLS
real o la integración completa por el punto de entrada operativo.

El coordinador compartido guarda `publication_in_flight` antes de invocar la
escritura y clasifica como desconocida una respuesta perdida. Un checkpoint
con resultado en vuelo, desconocido o fallido no se marca completo. Falta la
reconciliación en base de datos y la reanudación integral; la escritura en
staging sigue bloqueada.

Se corrigió una carrera en la migración local `009`: toma el advisory lock de
publicación y después un bloqueo `SHARE` sobre candidatas antes de buscar una
identidad única, evitando inserciones concurrentes mientras crea el enlace. La
prueba con dos candidatas posibles devuelve `ambiguous`, sin asociación. Con
dos sesiones independientes y la transacción retenida artificialmente dos
segundos, una inserción de candidata esperó 1908 ms. Es una nueva contención
global: debe evaluarse antes de staging, junto con todos los órdenes de lock;
no se debe interpretar como validación completa de concurrencia. La prueba
local completa pasó con una publicación sintética y reingesta idempotente.
Las migraciones siguen únicamente locales, el incidente OAuth continúa abierto
y no hubo escrituras en staging.

### C.2: reconciliación inicial local y alcance de locks

La migración local `202612010011_reconcile_publication.sql` añade una lectura
restringida al verificador que consulta la decisión por candidata y run y
comprueba que sus identificadores de observación y verificación coincidan con
el contexto de auditoría. Devuelve `unknown` cuando no hay decisión visible;
esto no afirma que la solicitud original haya terminado ni autoriza reenvío.
El checkpoint conserva ahora el identificador de verificación antes del
intento. `reconcileAssociated` no publica y admite consultas repetidas; el
script de reconciliación de staging está preparado pero no se ejecutó y 011
no se aplicó remotamente.

En PostgreSQL local una sesión publicó y mantuvo la transacción sin confirmar;
una segunda vio `unknown`. Tras confirmar, la consulta encontró la decisión y
una reejecución con la misma identidad no duplicó evento ni auditoría. También
se rechazó una vinculación distinta y se comprobaron permisos. Esto no cubre
todavía la caída y el reinicio completos del proceso ni solicitudes demoradas
que lleguen después de la lectura.

Con `010` manteniendo una transacción abierta artificialmente durante 2 s,
sentencias `UPDATE ... WHERE false` en sesiones separadas esperaron 1935 ms en
verificaciones y 1933 ms en enlaces; el advisory lock de configuración esperó
1929 ms. Las sentencias sin filas afectadas sobre observaciones, candidatas y
eventos tardaron 79, 78 y 80 ms respectivamente. Son pruebas de conflictos de
bloqueo de tabla, no operaciones comerciales o editoriales reales ni muestras
representativas. Sigue pendiente comprobar todas las rutas y deadlocks.

La prueba de coordinación integrada y sus escenarios restantes, workflows y
recuperación completa continúan pendientes. El motor de staging no se modificó;
el incidente OAuth sigue abierto. C.2 no se declara cerrada.

La prueba local posterior conectó `reconcileAssociated` con la RPC 011 real:
antes de enviar y mientras la transacción seguía sin confirmar obtuvo unknown;
tras el commit recuperó la decisión publicada y una nueva reconciliación no
repitió consulta ni escritura. Es una prueba de transacciones y callbacks en
un mismo arnés, no una caída real de proceso ni una validación de los puntos
de entrada operativos. La reanudación integral aún está pendiente.

Se preparó localmente `202612010012_reconcile_verification.sql`. El
coordinador asigna y guarda un identificador de operación antes de verificar;
la nueva RPC consulta esa operación y observación para la misma identidad
verificadora, devuelve unknown si no es visible y no publica. Una verificación
recuperada queda en revisión porque las atestaciones posteriores podrían no
haberse guardado. Se añadieron esperas exponenciales acotadas y señal de
incertidumbre persistente, sin forzar decisión. `resumeAssociated` mantiene
operaciones inciertas y permite procesar candidatas sin entrada previa.

Una prueba con SIGKILL y proceso nuevo verificó checkpoint y continuidad con
consulta de estado simulada; por separado, dos sesiones PostgreSQL comprobaron
unknown mientras una verificación estaba sin confirmar y confirmed tras
commit. No se ha probado todavía SIGKILL contra PostgreSQL real ni enlazado la
reanudación al punto de entrada operativo. Mientras 010 retenía locks, la RPC
011 de solo lectura respondió en 97 ms en una observación local; no demuestra
capacidad ni ausencia general de contención. Migraciones 011 y 012 no fueron
aplicadas en staging.

El coordinador registra además `verification_in_flight` antes de llamar al
verificador y `verification_outcome_unknown` si falla o se pierde la respuesta;
no publica ni marca completo el checkpoint en ese caso. Las pruebas unitarias
comprueban que se guarda la intención antes de la llamada y que un fallo de
checkpoint impide el envío. La reconciliación de verificaciones persistidas y
el reinicio de lotes todavía no están implementados.

Una prueba posterior empleó SIGKILL real tras confirmar una verificación en
PostgreSQL local y antes de devolver la respuesta al coordinador. Una nueva
instancia leyó el checkpoint y consultó la RPC 012: recuperó la verificación
en revisión, sin reintento ni publicación. Otra prueba interrumpió un proceso
tras confirmar la publicación; la nueva instancia consultó la RPC 011 y
confirmó un único evento y una única decisión de auditoría. Ambas pruebas usan
lógica compartida e infraestructura local; no ejecutan el punto de entrada
operativo completo ni prueban muerte durante una transacción abierta. Ninguna
migración se aplicó a staging.

El punto de entrada operativo conserva un lock mediante archivo exclusivo:
un SIGKILL impide ejecutar su `finally`, por lo que queda un lock obsoleto y
el reinicio autónomo se detiene. Las pruebas de reinicio anteriores usaron la
lógica compartida, no ese punto de entrada. Resolver el lock con exclusión
mutua resistente a procesos muertos es imprescindible antes de integrar la
reanudación operativa; no eliminar automáticamente un lock sin demostrar que
no pertenece a otro proceso. Tampoco se debe marcar completo un lote cuya
verificación recuperada sigue esperando atestaciones.

El avance posterior sustituye el lock por archivo exclusivo por un `flock`
POSIX gestionado por un ayudante de Python estándar: el archivo no se elimina,
la exclusión pertenece al kernel y la tubería cierra el ayudante al morir el
proceso. Una prueba local observó rechazo simultáneo y readquisición tras
SIGKILL. El punto de entrada llama a `resumeAssociated` si existe un checkpoint
de la misma ejecución, pero las escrituras operativas continúan bloqueadas y
el punto de entrada completo todavía no se ha probado en el entorno aislado.
La solución requiere Python 3 en el runner; debe verificarse expresamente antes
de cualquier ejecución remota. Una verificación recuperada que requiere
atestaciones mantiene el lote incompleto.

Una prueba adicional ejecutó `009` y `010` en sesiones PostgreSQL distintas en
ambos órdenes. Al retener artificialmente la asociación durante dos segundos,
la publicación esperó 1863 ms; al retener la publicación, la asociación esperó
1917 ms. Ambas terminaron sin deadlock en esa ejecución local. Es una muestra,
no una demostración de ausencia de interbloqueos en todas las rutas. Los
escenarios con correcciones editoriales, ingesta y operaciones comerciales
reales aún requieren más pruebas de concurrencia y repeticiones.

La siguiente prueba local terminó con SIGKILL real el coordinador mientras la
transacción de publicación permanecía abierta en PostgreSQL. El checkpoint
conservó `publication_in_flight`; la consulta de reconciliación devolvió
unknown mientras el commit seguía pendiente y, cuando este terminó, confirmó
un único evento y una única decisión de auditoría. La solicitud SQL de prueba
continuó de manera independiente tras la muerte del proceso. No se probó el
punto de entrada operativo completo ni se asume que el comportamiento de una
red HTTP real sea idéntico. Ninguna escritura se ejecutó en staging.

La prueba equivalente para verificación también terminó con SIGKILL al
coordinador mientras la transacción de PostgreSQL local seguía abierta. La RPC
012 devolvió unknown y, tras el commit de la operación independiente,
confirmed para una sola verificación. La prueba usa una solicitud SQL local
controlada; no sustituye la prueba pendiente del punto de entrada HTTP completo.

En una repetición posterior, tanto la verificación como la publicación se
recuperaron desde procesos nuevos mediante `resumeAssociated` y las RPC locales
012 y 011 después de sus commits tardíos; se verificó unicidad y no se
reintentaron escrituras. El coordinador de pruebas y el cliente SQL siguen
siendo infraestructura local, no el ejecutor HTTP operativo completo.

### C.2: atestaciones y alcance de los bloqueos locales

El motor 006 exige que el enlace de compra corresponda a un registro de
`event_verified_ticket_links` vinculado a una verificación independiente
vigente. Esa atestación acredita que el verificador obtuvo ese enlace para la
observación; no es un año confirmado ni autoriza publicación por sí sola.
Cuando una verificación se recupera tras una interrupción podría haberse
confirmado antes de guardar el enlace, de modo que debe permanecer en revisión
hasta una comprobación autorizada de esa etapa. El coordinador preparado pasa
ahora la opción de registrar el enlace solo cuando la escritura está habilitada
y el verificador independiente devuelve un enlace; no inventa uno. El modo de
escritura del coordinador permanece bloqueado.

El motor recuperado 006 ya no exige `year_inferred`,
`independent_year_support_missing` ni atestación anual por ausencia de año;
mantiene los controles de fecha original, función próxima y antecedentes. La
atestación opcional de año explícito es evidencia adicional para otros
contextos, no un requisito de la inferencia autorizada. No se cambiaron las
políticas temporales ni se aplicaron migraciones en staging.

El `flock` POSIX protege procesos que comparten el mismo inodo y sistema de
archivos; no coordina runners independientes. La integridad entre runners
depende de las transacciones, RPC y bloqueos de PostgreSQL, además de la
concurrencia configurada en GitHub. Continúa pendiente verificar el flujo
operativo completo y las carreras distribuidas.

La cartelera unificada generada con manifiesto conserva ahora el identificador
de la ejecución; el constructor de observaciones rechaza un feed de otra
ejecución cuando existe el manifiesto nuevo. Las pruebas locales cubren feeds
ausentes y antiguos. Esta comprobación de procedencia no autentica contenido
externo ni concede permiso de publicación; siguen pendientes el encadenamiento
de artefactos de todas las etapas y su integración con workflows.

En una medición PostgreSQL local posterior se sustituyeron las sentencias sin
filas afectadas por actualizaciones sin cambio sobre filas sintéticas reales
de verificación, enlace, candidata y evento. Con la transacción `010`
retenida artificialmente unos dos segundos, verificación, enlace y edición de
la misma candidata esperaron 1914, 1913 y 1908 ms; la actualización del evento
terminó en 84 ms y la lectura de reconciliación en 79 ms. Esta prueba usa
acceso privilegiado local, una sola muestra y no es una medición de producción
ni prueba todas las RPC, rutas o interbloqueos.

### C.2: punto de entrada con adaptador local aislado

El ejecutable `verify-and-evaluate-associated-staging.mjs` acepta ahora
`--isolated-local` mediante un adaptador de prueba separado. Este exige un
socket Docker Unix, un contenedor PostgreSQL efímero con nombre, imagen y etiqueta
aleatoria esperados, directorio temporal aislado y ausencia de variables de
credenciales Supabase; rechaza URLs de staging y producción, claves y Docker
remoto. No modifica la ruta de staging, cuya escritura sigue bloqueada.

Con ese punto de entrada y una cartelera HTTP sintética local se verificó que
la función no existía y se ejecutaron parser, normalización, RPC reales de
ingesta y evidencia, asociación, comparación independiente, verificación,
enlace de compra, motor 010 y auditoría. El run
`40be56c4-47d2-40a9-b372-936fd60a33f8` produjo un evento y una decisión; la
segunda invocación encontró candidata y observación existentes y conservó un
evento y una auditoría. Se probaron rechazos de configuración prohibida con
el resto de parámetros locales válidos. Todo ocurrió en PostgreSQL Docker local.

Limitación importante: `--isolated-local` entra en un adaptador de pruebas que
compone las etapas y usa PostgreSQL mediante Docker/psql; comparte el motor,
parsers y coordinador, pero no ejecuta la rama normal de autenticación y
transporte del ejecutor de staging ni los scripts operativos previos. Las
URLs y el `fetched_url` de la fixture representan una fuente sintética, no
evidencia obtenida de una ticketera real. No se considera validación completa
de los workflows. Siguen pendientes recuperación en esa rama, escenarios
inferidos y negativos integrales, concurrencia distribuida y workflows.

Una prueba adicional ejecutó el mismo archivo con `--isolated-local`, terminó
ese proceso mediante SIGKILL después de confirmar una publicación y lo inició
nuevamente con el mismo run y checkpoint. La nueva instancia consultó la RPC
011 y recuperó una publicación con una sola auditoría; run sintético
`7095e04d-e394-45f0-8836-e4a2f1ccf446`. No se trata de la rama HTTP normal de
staging. El adaptador continuó limitado al Docker local etiquetado y no hubo
escrituras remotas.

### C.2 — integridad del checkpoint y validación local (2026-12-05)

El coordinador verifica contra la auditoría persistida que una publicación
marcada como terminada en un checkpoint corresponda al mismo run, candidata,
observación y verificación. Si la consulta falla o los vínculos discrepan,
detiene la reanudación sin repetir la publicación. Las pruebas comprueban un
checkpoint alterado y su rechazo, tanto con dobles unitarios como con las RPC
en PostgreSQL local. La prueba de integración volvió a confirmar publicación
sintética única, reingesta idempotente y recuperación tras SIGKILL. Las pruebas
de bloqueos mostraron contención esperable durante una transacción retenida
deliberadamente; no deben interpretarse como latencia normal ni como prueba
exhaustiva contra interbloqueos.

Resultado local: 114 pruebas unitarias, integración PostgreSQL, ESLint,
TypeScript, build Webpack y `git diff --check` satisfactorios. `actionlint` no
está instalado en el entorno actual, por lo que no se ha repetido. La rama
`--isolated-local` sigue siendo un adaptador con autenticación y transporte
simulados; no demuestra los contratos HTTP ni la orquestación completa de
GitHub Actions. Permanecen pendientes los escenarios integrales de inferencia,
workflows, coordinación entre procesos y el control previo a staging. La
publicación operativa sigue deshabilitada; C.2 y el incidente OAuth continúan
abiertos. No se escribió en staging ni producción.

Continuación: se recuperó `actionlint` 1.7.12 desde la release oficial, se
contrastó el SHA-256 con su lista de checksums y el análisis de los workflows
actuales terminó sin errores. La copia utilizada anteriormente estaba en un
directorio temporal inexistente y no estaba en PATH. No se ejecutó un workflow
remoto ni se considera terminada su integración local.

La investigación de la prueba integral inferida encontró una incompatibilidad
concreta: el adaptador usa Club San Miguel, cuya fixture y verificador esperan
`fechaHoraISO` completa; si falta, `compareClubListing` devuelve `unavailable`.
Además, `structuredEvidence` no registra `active_upcoming_listing` a partir de
una cartelera. Se agregó una regresión para asegurar que una fecha incompleta
no produzca una atestación de año ni de compra inventada. Queda pendiente
conectar evidencia real de una cartelera de funciones próximas y ejecutar la
cadena íntegra inferida en HYBRID y EXTENDED; no se presentan las pruebas SQL
existentes como prueba integral del coordinador. No se usaron credenciales ni
se escribieron datos remotos. El incidente OAuth y C.2 continúan abiertos.

En la continuación se comprobó el checkpoint existente de Comedy Pass: contiene
fichas con día y mes y `year=null`, que `build-review-feed.mjs` entrega como
fecha original a `structuredEvidence`. La prueba unitaria comprueba ahora que
esa fecha se preserva y que no se crea una evidencia de función próxima sin
datos adicionales. Una consulta pública puntual a la página regional mostró
una cartelera, pero no confirmó que todas las fichas estén vigentes; no se
usaron fechas de subida de imágenes como evidencia del año. No se procesó de
nuevo el catálogo completo.

La integración PostgreSQL aislada volvió a pasar, incluidas publicación
sintética con fecha explícita, reingesta, SIGKILL, reconciliación, permisos y
carreras. En cinco muestras de publicaciones nuevas por tamaño (250, 1000 y
5000 candidatas sintéticas), las medianas fueron 1,49–2,44 ms; es una prueba
local reducida, no una caracterización de producción. `actionlint` 1.7.12
volvió a pasar. La prueba integral de año inferido y la conexión de workflows
siguen pendientes; C.2 no está cerrada y no hubo escrituras remotas.

Continuación de workflows: se conectó la construcción de observaciones al
workflow manual de descubrimiento, exigiendo la identidad y los recibos de la
misma ejecución. El registro se invoca únicamente con escrituras desactivadas
y se conserva el artefacto para inspección. Una prueba local verifica el orden,
el bloqueo de escritura y la ausencia de credenciales de ingesta en ese paso;
actionlint 1.7.12 pasa. No se cambió la frecuencia ni el workflow comercial.
El modo dry-run no devuelve identificadores persistidos: asociación,
verificación independiente y evaluación desde workflows continúan pendientes,
así como los escenarios integrales de fecha inferida. No se ejecutó el workflow
remotamente ni se escribió en staging o producción; C.2 y el incidente OAuth
permanecen abiertos.

Preparación de staging autorizada: Supabase CLI 3.4.0 y Docker disponibles.
La procedencia de la credencial administrativa local de la CLI no pudo
vincularse de forma verificable a una credencial independiente del incidente
OAuth/sesión; por esa razón no se usó ni se estableció conexión remota. No se
verificaron el estado ni la cohorte actuales, ni se creó un respaldo nuevo,
aplicó migraciones o instaló la guardia en staging. La siguiente intervención
necesaria es identificar una credencial administrativa existente de staging,
independiente y no expuesta, y su canal local seguro sin compartir el secreto.
La guardia sintética local también bloquea temporalmente aprobaciones manuales
y altas de eventos no autorizadas. Se extendió la prueba local para ejecutarla
después de 009–013 y verificar el rechazo de la RPC vinculada para una
candidata fuera de la lista. No hubo cambios de credenciales, ni revocaciones,
escrituras remotas, push o merge; el incidente OAuth sigue abierto.

Continuación de preparación: los metadatos locales muestran entradas
independientes de CLI y PostgreSQL creadas antes del incidente y no modificadas
desde entonces; no se mostró ningún valor. Consultas de solo lectura dirigidas
al proyecto staging confirmaron MANUAL/apagado/sin fuentes, 240 candidatas,
39 eventos, 238 observaciones, 28 decisiones y migraciones hasta 008. Las
huellas de 14 tablas coincidieron con la referencia; las identidades de ingesta
y verificación no son compartidas. El repositorio sigue enlazado a producción,
por lo que la referencia staging explícita es obligatoria.

Se generó el respaldo privado `c2-before-RZD74k/staging.dump` para los esquemas
`public`, `private`, `auth` y `supabase_migrations`, protegido 0700/0600. Se
restauró en PostgreSQL aislado con y sin grants: 18 tablas, definición del
motor y permisos seleccionados coincidieron. Las migraciones 009–013 y la
guardia sintética se aplicaron únicamente a la copia; no se alteró la cohorte.
Se eliminó el contenedor desechable y se conservó el respaldo. No incluye otros
esquemas o servicios; la restauración no reprodujo propietarios exactos.

Incidencia: la posterior comprobación de PostgreSQL directo con `verify-full`
falló por una cadena de certificados no confiable. El dump se había realizado
con TLS por defecto y no demuestra autenticación completa del servidor; las
18 huellas comparadas con la API HTTPS solo corroboran esas tablas. Se detuvo
el procedimiento antes de ejecutar migraciones o guardia en staging. Además,
se identificó un informe de versiones antiguas de la CLI sobre posible
rotación de un rol temporal incluso en `db query`; no se ha demostrado si la
versión usada o estas consultas produjeron ese efecto. No se cambiaron
deliberadamente credenciales ni autorizaciones, pero no se afirma ausencia de
ese posible efecto. Se debe aclarar TLS y el comportamiento de la CLI antes de
continuar. El incidente OAuth y C.2 siguen abiertos.

Actualización posterior de preparación de staging: Supabase utiliza una CA
propia para el pooler. Con su certificado público validado se estableció
`verify-full` y se generó `c2-before-RZD74k/staging-verified.dump`, SHA-256
`d465832b078ed5535ce5482f1e394814e365f37e31576c06db2153bca9bbba59`, fuera
del repositorio con permisos 0700/0600. La copia de `public`, `private`,
`auth` y `supabase_migrations` se restauró con grants en PostgreSQL aislado;
18 tablas coincidieron. No se restauraron propietarios originales y quedan
fuera otros esquemas y servicios. La copia contiene información sensible.

En una única sesión de staging, con TLS verificado y bloqueo del motor, se
aplicaron y registraron atómicamente las migraciones 009–013 y se instaló la
protección temporal de lista sintética vacía. Cada historial se comparó con las
sentencias del separador oficial de CLI 3.4.0. El estado final es MANUAL,
apagado y sin fuentes; 240 candidatas, 39 eventos, 238 observaciones y 28
decisiones. Catorce huellas coinciden con la referencia. Las dos guardias están
habilitadas y coinciden con las probadas en la copia aislada; las seis tablas
comprobadas conservan RLS. Los roles anónimo, autenticado e ingesta fueron
rechazados por ambas RPC de publicación en transacciones de solo lectura. No se
publicó ni se modificó ninguna candidata real. La prueba funcional de la
guardia se efectuó solo en local; en staging se comprobaron definición, ACL y
triggers. El contenedor restaurado fue eliminado y el respaldo conservado.

La guardia también bloquea aprobaciones manuales y altas no autorizadas en
staging. No se ejecutaron workflows remotos ni se habilitaron el motor o las
fuentes. El código de CLI 3.4.0 confirma que la ruta de `db query` por
referencia usa la API de gestión y no inicializa el rol temporal de los informes
de versiones antiguas. No se usó ni revocó el OAuth GitHub afectado; el
incidente y C.2 permanecen abiertos. La siguiente prueba positiva requiere
autorización expresa adicional y una recuperación real sobre staging no se ha
ensayado; la restauración verificada fue en infraestructura aislada.

Transparencia sobre la primera exportación: utilizó la contraseña existente de
PostgreSQL de staging con el modo TLS predeterminado de libpq, antes de
configurar la CA de Supabase. No puede acreditarse la autenticación del
servidor ni descartarse una eventual conexión sin TLS para ese primer intento.
No hay evidencia de intercepción. La segunda exportación y las migraciones se
hicieron con `verify-full`; no se cambió ni revocó la contraseña. Este riesgo
debe revisarse separadamente antes de volver a utilizarla.

El propietario informó que rotó la contraseña PostgreSQL de staging y la guardó
en el Llavero. La comprobación `verify-full` quedó pendiente de autorización del
Llavero; no se ha comprobado todavía la conectividad con la nueva contraseña.
La guardia adicional permanece local y el incidente OAuth continúa abierto.

Posteriormente se confirmó una conexión de solo lectura con la contraseña nueva
y `verify-full`: staging sigue MANUAL, apagado, sin fuentes ni entradas en la
allowlist. El paso de ingesta del workflow se fijó en dry-run para impedir que
el parámetro de ejecución ingiera candidatos reales por accidente. Todavía no
existe un flujo remoto sintético completo ni recuperación entre runners probada.
Se preparó `fixtures/c2-synthetic-source` como fuente estática independiente,
con formato de Club San Miguel y casos de fecha válida, contradicción y ausencia;
no se desplegó ni se creó proyecto. El enlace de compra `example.invalid` es
un marcador deliberadamente inválido, no evidencia. Para habilitar la prueba
falta un dominio específico y una URL de compra de prueba verificable. La RPC
012 exige el run ID de verificación: su pérdida con el checkpoint impide resolver
la operación de forma segura. Siguen pendientes modo sintético operativo y
recuperación persistente; nunca reintentar por ausencia de registro.

Continuación: proyecto Vercel independiente iniciado en cuenta Hobby, pendiente
de MFA; todavía no se confirmó creación ni dominio. Añadida página de compra
ficticia, sin transacciones ni formularios. La RPC local propuesta recupera una
verificación inequívoca por vínculo persistido solo para revisión; las respuestas
ausentes o ambiguas no autorizan reintentos ni publicación. Pruebas iniciales
de PostgreSQL aislado y unitarias superadas; faltan pruebas entre procesos y
despliegue SQL autorizado. El modo sintético sigue bloqueado remotamente.

Fuente Vercel independiente desplegada y comprobada: dominio
`radarrisas-c2-synthetic.vercel.app`, origen Drop, sin Git y sin variables
propias ni compartidas. Respuestas HTTPS, contenido, noindex y lecturas
independientes comprobadas. Añadido transporte sintético local limitado al
proyecto staging, host y rutas exactos, conservando los controles existentes.
La integración con RPC y guardia aún no está implementada y permanece bloqueada.
GitHub confirma restricciones de rama en ambos entornos y aprobación para el
verificador; Vercel confirma que RadarRisas sigue conectado al repositorio.
No se puede garantizar el efecto del próximo push sin otra verificación.

Recuperación de checkpoint completo preparada localmente con consulta restringida
por vínculo persistido y sin reenvío: prueba de reinicio independiente sin leer
checkpoint reconcilió una publicación/decisión en PostgreSQL aislado; una
interrupción durante la recuperación conserva todas las parejas como inciertas.
La RPC es un borrador no aplicado. Sigue faltando el flujo sintético integral.
En Vercel productivo, la URL y clave pública de Supabase están asignadas tanto
a Production como Preview; no se revelaron valores ni se modificó configuración.

Flujo sintético HTTPS local: el coordinador en PostgreSQL aislado realizó
descubrimiento, ingesta, asociación, verificación independiente, publicación y
auditoría con un evento y una decisión; repetición idempotente. Contradicción y
ausencia fueron rechazadas por el comparador; 013 rechazó inferidas en pruebas
separadas. El SQL de dominios/guardia es un borrador no aplicado remotamente;
no demuestra todavía el workflow GitHub ni autoriza activarlo. La configuración
Preview comparte variables públicas con Production y exige decisión explícita
de aislamiento antes de cualquier push.
La guardia local también rechaza cambios de imagen, destacado, slug, dirección y
organizador en eventos públicos no incluidos; la integración PostgreSQL local
confirmó bloqueo de imagen y destacado y conservación de cambios comerciales.
Superadas 124 pruebas unitarias, ESLint, TypeScript, build Webpack, actionlint,
integración PostgreSQL aislada con la guardia y `git diff --check`.

Revisión de seguridad de la segunda etapa: la dependencia PostgreSQL de
staging identificada en el repositorio es el runner B.3 y la entrada existente
del Llavero; las identidades de GitHub Actions son cuentas Auth distintas. No
se revisaron secretos externos y no se descartan otros consumidores. La API
de gestión mediante PAT es independiente de la contraseña PostgreSQL, pero la
ausencia de exposición de la credencial existente no está demostrada. No se
usó ni cambió ninguna credencial; la rotación sigue sin autorización.

El runner B.3 exige ahora CA reconocida y `sslmode=verify-full`. Se encontró
que la guardia ya instalada no cubre actualizaciones de visibilidad de eventos
existentes por un rol privilegiado; se preparó el borrador local
`c2_guard_existing_event_visibility.sql` y sus pruebas sin aplicarlo en
staging. Su alcance no impide que un administrador con control del esquema
deshabilite triggers. La prueba positiva remota tampoco está lista: las URLs
sintéticas existentes no son evidencia externa verificable, el helper antiguo
genera una fecha inferida bloqueada por 013, y el runner anterior espera
instalar y retirar una guardia que ahora debe permanecer instalada. Persisten
los bloqueos de workflow/coordinador y la recuperación entre runners no está
demostrada. Los IDs, secuencia, permisos, riesgos de Vercel, interrupciones y
autorizaciones necesarias se registraron en `C2_TASKS.md`; no se ejecutó ninguna
operación remota, push, merge o publicación. OAuth y C.2 siguen abiertos.

Continuación de C.2: se corrigió la reanudación para que una interrupción al
consultar la auditoría conserve la publicación como incierta y permita procesar
otras candidatas, sin reenviar la operación incierta. Una discrepancia de
identificadores sigue deteniendo el proceso. Además, la asociación de un lote
vacío genera ahora un checkpoint completo sin consultar la base de datos. Las
regresiones cubren ambos casos. Se documentó en `C2_TASKS.md` la preparación
de una futura validación segura en staging; no constituye autorización para
realizarla. Siguen pendientes la cadena completa de workflows y las pruebas
integrales con año inferido; el motor remoto permanece bloqueado y C.2 abierta.

Se añadió el workflow manual `c2-isolated-local.yml` para ejecutar la suite
sintética existente en un PostgreSQL desechable, restringida a la rama de
desarrollo y sin secretos ni disparadores automáticos. Sus guardas tienen una
prueba y actionlint valida su sintaxis. Es infraestructura de validación, no la
cadena operativa completa: no se ha ejecutado remotamente y no conecta las
identidades Supabase ni habilita la publicación. Permanecen pendientes tanto
la integración operativa completa como las pruebas de fecha inferida mediante
el coordinador. La ejecución del intervalo de reintento vigente se repitió
contra PostgreSQL local aislado; no se ha escrito en staging ni producción.

Conexión local del workflow operativo: se añadieron los pasos de registro y
asociación de observaciones con identidad de ingesta y un trabajo dependiente
con identidad verificadora separada. El trabajo verifica run y conjuntos de
IDs transferidos antes de invocar el coordinador transaccional existente; los
checkpoints se contemplan como artefactos. Las nuevas escrituras siguen
bloqueadas en el workflow y el coordinador conserva su bloqueo remoto. Un test
ejecuta la comprobación de transferencia con datos sintéticos y rechaza IDs o
runs distintos. Pasaron 121 pruebas unitarias, integración PostgreSQL aislada,
ESLint, TypeScript, build Webpack, actionlint y `git diff --check`. No se
ejecutó el workflow en GitHub ni se verificó la autenticación o la recuperación
entre runners reales; la integración remota requiere autorización posterior y
C.2 permanece abierta. No se trabajó en fechas inferidas ni se hicieron
escrituras remotas. El incidente OAuth sigue abierto.

Verificación parcial de Comedy Pass: se implementó un contraste independiente
del producto primario, su URL canónica, título, día, mes y hora. Las fechas
explícitas contradictorias se rechazan y se ignoran productos relacionados;
si falta la fecha o la hora de la observación el resultado es desconocido. El
resultado sigue siendo `unavailable` cuando la ficha no prueba que la función
sea próxima: no se inventa vigencia ni una atestación de compra o de año. El
fragmento de evidencia utiliza campos permitidos por la RPC de verificación.
Esta mejora todavía no permite publicar una función inferida: no se dispone de
una regla implementada y probada para acreditar su vigencia específica ni de
los escenarios integrales positivos solicitados. C.2 y el incidente OAuth
continúan abiertos; no se modificaron workflows ni entornos remotos.

Consulta pública acotada sobre vigencia: el menú y encabezado de la página
regional de Comedy Pass identifican una cartelera geográfica, no un contrato
explícito de próximas funciones. La tienda general se presenta como tienda y
no se encontró en sus encabezados una garantía equivalente. Un enlace de una
ficha del 1 de diciembre previamente guardada respondió 404; una observación
no basta para deducir una política de expiración. Ticketéalo ofrece un
calendario y sus datos estructurados utilizados por el extractor incluyen año;
Club San Miguel usa `fechaHoraISO` y Palermo fecha completa. Se agregó una
regresión que comprueba que un encabezado genérico de próximos espectáculos en
productos relacionados no acredita vigencia de la ficha principal. No se
encontró en esta revisión una fuente de formato sin año con evidencia
inequívoca de vigencia específica; no se pretende una búsqueda exhaustiva.
Los casos positivos integrales inferidos siguen pendientes; las pruebas SQL
sintéticas anteriores y el flujo integral de fecha explícita no los sustituyen.
No se cambió el motor ni se efectuaron escrituras remotas. C.2 y el incidente
OAuth siguen abiertos.

Control previo MVP: se detectó que la configuración MANUAL y los bloqueos de
workflow no bastan por sí solos si en el futuro se habilita temporalmente el
motor: el rol verificador puede invocar directamente la RPC transaccional.
Se preparó la migración incremental local `202612010013`, que retiene para
revisión automática las observaciones con fecha no confirmada sin alterar la
inferencia ni el evaluador informativo. En PostgreSQL local, fechas inferidas
fueron retenidas en HYBRID y EXTENDED mediante ambas RPC; fechas explícitas se
publicaron sintéticamente y la ruta vinculada fue idempotente. Se comprobaron
permisos de roles no autorizados. La migración NO está aplicada en staging o
producción y no se ha verificado el estado remoto actual en esta ejecución.
Las migraciones 009–013, respaldos, aislamiento, autenticación independiente,
transferencia y recuperación entre runners requieren las comprobaciones y
autorizaciones descritas en `C2_TASKS.md`. La prueba positiva integral con año
inferido se difiere, no se elimina de la política. Incidente OAuth y C.2
permanecen abiertos.
