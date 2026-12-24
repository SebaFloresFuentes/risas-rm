# Informe 8 — Por qué `public.events` pasó de 28 a 29 filas (solo lectura)

Método [C]: restauración local aislada (Docker `--network none`) del respaldo de las 14:31Z y comparación de identificadores con el export del 14-12 (28 eventos). No se consultó producción. Visibilidad pública comprobada con GET a páginas públicas.

## Resultado
- Eventos nuevos: 1. Desaparecidos: 0.
- **Evento `7f64350c-84c6-4007-9545-9b59b4810de1`**: Luis Slimming — Stand-up comedy, **2027-01-13 20:30**, Distrito San Ignacio, San Miguel, Ticketplus, desde CLP 13.200, `verified = true`, slug `luis-slimming-stand-up-comedy-2027-01-13-ffccc3c8`.
- Creado `2026-12-14 13:38:34Z` (10:38 en Santiago), 90 minutos después de la fusión del PR #8 y del export parcial de las 12:07Z (por eso ese export tenía 28).
- Origen: candidata `ffccc3c8-3137-4734-8ff9-4e26ad9648a8` (creada por descubrimiento el 2026-12-11 05:51Z, `review_status = approved`, `updated_at` = misma hora que el evento, `published_event_id` apunta al evento).
- Mecanismo: **aprobación administrativa manual** de la candidata (flujo existente). La base no guarda el actor; solo existe `admin_users` con 1 persona, y la hora es compatible con una acción suya, pero no puedo confirmarlo desde los datos. Los ciclos comerciales posteriores solo actualizaron disponibilidad (12-15 12:14Z), que es lo permitido para eventos publicados.

## Cumplimiento de las reglas vigentes [C/I]
- Cada función con fecha propia: el nuevo evento no fusiona ni reemplaza a ningún otro Luis Slimming (hay 9 funciones distintas, fechas y sedes distintas).
- **URL reutilizada:** su `ticket_url` es la de la función del 10-12 en el mismo recinto (`…10-de-diciembre-20-30-hrs`, evento `5d1e6484…`, ya archivado). La clave de descubrimiento incluye fecha y hora (`url|…|2027-01-13|20:30`) y la nota editorial conserva el título original «13 de Enero / 20:30 hrs». Es el caso previsto por la regla: una URL compartida no prueba identidad, y se trató como función distinta. Riesgo residual: la URL dice «10 de diciembre» y el evento «13 de enero»; solo la página de la fuente puede confirmar cuál es cierta.
- Año 2027 inferido (próxima ocurrencia desde el 11-12): permitido, sin requisitos adicionales.
- Comuna San Miguel confirmada por la dirección; disponibilidad `available` con evidencia `json_ld:instock` verificada el 12-15 12:14Z.
- No hay evidencia en los datos de duplicado confirmado ni de conflicto horario/fecha con otra función.

## Visibilidad pública [C]
- `https://www.radarrisas.cl/eventos/luis-slimming-stand-up-comedy-2027-01-13-ffccc3c8` → HTTP 200, `startDate 2027-01-13T20:30:00-03:00`.
- Figura en `sitemap.xml`. No aparece en el HTML inicial de `/` (el listado es dinámico en cliente; no verificado).

## Hallazgo lateral (no relacionado con el evento 29)
- La excepción de revisión manual vigente de AGENTS.md («Luis Slimming en Patio Bulnes: la hora de la URL discrepa») sigue publicada como evento activo `32d7e973…`, 2026-12-22 **21:00**, mientras su URL dice «22-00 hrs». Aprobada el 26-11 (anterior a la excepción documentada). Pendiente de verificación independiente; no tocar sin su decisión.

## Decisión pendiente
¿Quiere que se verifique contra la página de la fuente (solo lectura) la fecha real del evento 29 y la hora del evento de Patio Bulnes?
