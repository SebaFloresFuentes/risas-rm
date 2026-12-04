# C.2 — seguimiento local

No aplicar migraciones ni escribir en staging; no tocar producción. El incidente OAuth continúa abierto. C.2 no está cerrada.

| ID | Tarea y dependencias | Aceptación y pruebas | Estado / evidencia / impedimento |
| --- | --- | --- | --- |
| C2-01 | Proteger avance existente; sin dependencias | Revisar diff, secretos y pruebas; commit local sin artefactos | Completado en commit de avance; 100 unitarias y comprobación de patrones de secretos, sin cierre de C.2 |
| C2-02 | Coordinador operativo; depende de C2-01 | Mismos puntos de entrada operativos en local, separación de identidades, publicación sintética y reejecución | Parcial: lógica compartida, escritura staging bloqueada; arnés sustituye transporte e invocación |
| C2-03 | Seguridad de transporte; independiente | DNS, SSRF, dominios, redirecciones, tamaño, timeout y contenido; pruebas diferenciadas de transporte real y simulado | Parcial: seis pruebas pasan; HTTPS simulado comprueba fijación DNS, límite de tamaño, MIME y timeout; HTTP loopback valida errores y contenido, sin probar TLS real ni toda la ruta operativa |
| C2-04 | Escenarios integrales; depende de C2-02 | Ejecutar todos los casos temporales, identidad, política, errores y concurrencia indicados por el propietario usando coordinador | Pendiente; pruebas SQL independientes no son integración del coordinador |
| C2-05 | Concurrencia de 010; depende de migraciones locales | Caracterizar todas las rutas, orden de locks, deadlocks y percentiles con publicaciones nuevas | Parcial: medición de bloqueos de tabla de varias rutas con sentencias sin filas afectadas; faltan operaciones reales, repeticiones y análisis completo de deadlocks |
| C2-06 | Recuperación e idempotencia; depende de C2-02 | Interrupciones por etapa, resultado incierto y reanudación sin duplicados ni pérdida | Parcial: RPC 011/012 locales consultan resultados persistidos; checkpoint conserva operación y backoff; SIGKILL/reinicio probado con servidor simulado, y transacciones en vuelo probadas por separado en PostgreSQL. Falta unir reinicio real con PostgreSQL y puntos de entrada operativos, completar atestaciones y reconciliar otras etapas |
| C2-07 | Workflows locales; depende de C2-02 y C2-06 | Enlazar trabajos con procedencia e identidades aisladas, sin cambiar cron productivo; actionlint | Pendiente; no push |
| C2-08 | Validación final y recuperación; depende de C2-02 a C2-07 | Pruebas completas, documentación y procedimiento seguro para pedir autorización de staging | Pendiente; sin escrituras remotas |

Siguiente paso concreto: ejecutar `resumeAssociated` desde el punto de entrada operativo en un entorno local aislado, probando SIGKILL y reconciliación contra PostgreSQL real; resolver las atestaciones pendientes sin inferirlas y caracterizar locks con operaciones reales repetidas. No interpretar una decisión ausente como finalización de una transacción. La autorización para infraestructura local no autoriza cambios remotos.
