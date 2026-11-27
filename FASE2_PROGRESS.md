# Fase 2 P0 — avances locales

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
