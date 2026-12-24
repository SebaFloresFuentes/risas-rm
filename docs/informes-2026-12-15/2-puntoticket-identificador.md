# Informe 2 — PuntoTicket: identificador por función (solo lectura pública)

Método: 4 GET a páginas públicas `/evento/…` (permitidas por robots.txt), UA genérico, 3 s entre solicitudes, sin sesión ni compra.

## Hallazgos [C]
- Cada página trae el identificador de evento (`eventoIdResena = 'CCM015'`; también `EventoId`).
- Cada función trae `EventoCalendarioId` (en `var horasPorFecha`, con `Fecha` y enlace `…/comprar/evento/CCM015/cal/1` o `…EventoID=LEI001&CalID=2`). La pareja (EventoId, EventoCalendarioId) identifica la función.
- El JSON-LD solo trae `startDate`, sin ID.
- Probado en 3 páginas: Yerko Puchento (CCM015/cal 1), Vicho Viciani (CCM012/cal 1), Comer Rezar Antay (LEI001/cal 2: el calendario no siempre es 1).
- Una cuarta página (EDO152, Fuentecarrasco) tiene `horasPorFecha = {}` y carga el calendario por AJAX: ahí el ID por función no está en el HTML inicial.
- Hoy el extractor no guarda ningún ID (10 observaciones de R2 con `source_record_id` nulo).

## Riesgos
- El ID por función es un identificador de la fuente, no una verificación del contenido; seguiría necesitando revisión de identidad.
- Estructura no documentada: puede cambiar sin aviso. El caso AJAX requeriría otra solicitud (no probada).
- Un ID compuesto exigiría ajustar `source-record-identity` y la asociación; hoy `radarrisas_resolve_source_observation_v1` solo compara `source_record_id`.

## Decisión pendiente
- ¿Autoriza diseñar localmente un extractor (con fixtures de estas páginas, sin código de red nuevo) y su pareja de pruebas? No se hizo nada de eso.
