# C.2 — seguimiento local

No aplicar migraciones ni escribir en staging; no tocar producción. El incidente OAuth continúa abierto. C.2 no está cerrada.

| ID | Tarea y dependencias | Aceptación y pruebas | Estado / evidencia / impedimento |
| --- | --- | --- | --- |
| C2-01 | Proteger avance existente; sin dependencias | Revisar diff, secretos y pruebas; commit local sin artefactos | Completado en commit de avance; 100 unitarias y comprobación de patrones de secretos, sin cierre de C.2 |
| C2-02 | Coordinador operativo; depende de C2-01 | Mismos puntos de entrada operativos en local, separación de identidades, publicación sintética y reejecución | Parcial: lógica compartida, escritura staging bloqueada; arnés sustituye transporte e invocación |
| C2-03 | Seguridad de transporte; independiente | DNS, SSRF, dominios, redirecciones, tamaño, timeout y contenido; pruebas diferenciadas de transporte real y simulado | Parcial: seis pruebas pasan; HTTPS simulado comprueba fijación DNS, límite de tamaño, MIME y timeout; HTTP loopback valida errores y contenido, sin probar TLS real ni toda la ruta operativa |
| C2-04 | Escenarios integrales; depende de C2-02 | Ejecutar todos los casos temporales, identidad, política, errores y concurrencia indicados por el propietario usando coordinador | Pendiente; pruebas SQL independientes no son integración del coordinador |
| C2-05 | Concurrencia de 010; depende de migraciones locales | Caracterizar todas las rutas, orden de locks, deadlocks y percentiles con publicaciones nuevas | Parcial: 010 bloquea escritura de verificación y 009 bloquea inserción de candidatas; ambas esperas medidas en pruebas de dos segundos; falta caracterizar otras rutas y deadlocks |
| C2-06 | Recuperación e idempotencia; depende de C2-02 | Interrupciones por etapa, resultado incierto y reanudación sin duplicados ni pérdida | Parcial: checkpoint registra intención antes de publicar y no reintenta timeout; falta reconciliación y recuperación integral |
| C2-07 | Workflows locales; depende de C2-02 y C2-06 | Enlazar trabajos con procedencia e identidades aisladas, sin cambiar cron productivo; actionlint | Pendiente; no push |
| C2-08 | Validación final y recuperación; depende de C2-02 a C2-07 | Pruebas completas, documentación y procedimiento seguro para pedir autorización de staging | Pendiente; sin escrituras remotas |

Siguiente paso concreto: conectar los mismos puntos de entrada al entorno local aislado y completar la caracterización de locks con transacciones independientes. La autorización para crear infraestructura local no autoriza credenciales nuevas ni cambios remotos.
