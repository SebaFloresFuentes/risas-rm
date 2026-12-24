# D6 — Inventario de fuentes de comedia de la Región Metropolitana

Estado: investigación (2026-12-06) y exploración de Atrápalo y Passline
(2026-12-06, ver «Resultado de la exploración»). Ninguna fuente nueva produce
candidatas ni está autorizada para publicación automática. Cada alta exige extractor, fixtures, manifiesto, control de salud,
revisión de términos de uso y `robots.txt`, y la alerta de cobertura de
`scripts/lib/source-coverage.mjs`.

**Decisión del propietario (2026-12-06): Atrápalo y Passline se posponen
hasta después del lanzamiento del MVP.** La investigación de este documento,
`scripts/discover-atrapalo-leads.mjs`, `scripts/lib/atrapalo.mjs` y
`data/atrapalo-leads.json` se conservan sin cambios. Passline sigue
desactivada y Atrápalo no entra en el flujo de descubrimiento.

Leyenda: **[C]** comprobado en esta sesión · **[I]** según resultados de
búsqueda, pendiente de verificar en el sitio.

## Fuentes actuales (6) [C]

| Fuente | Funciones en la última ejecución | ID de ficha | Observaciones |
|---|---|---|---|
| Comedy Pass | 100 | ID de producto principal (D5, solo evidencia) | Año no publicado: inferido; recintos Comedy Restobar, Happy People, Gales 6030 y otros |
| Palermo Teatro Bar | 40 | Sí (API del recinto) | Intérpretes estructurados |
| Ticketéalo | 33 | Sí | Sin intérpretes estructurados |
| PuntoTicket (categoría comedia) | 16 | No (solo URL) | `performer` en JSON-LD |
| Club San Miguel | 13 | Sí | Cartelera oficial |
| Ticketplus (Stand Up y Shows) | 9 | `productID` (D5, solo evidencia) | Máximo 25 fichas por ejecución |

## Candidatas a fuente nueva (por prioridad)

| Prioridad | Fuente | Por qué | Volumen esperado | Riesgos y límites |
|---|---|---|---|---|
| 1 | Atrápalo Chile (sección entradas, Santiago) [I] | Lista funciones recurrentes de Happy People y otros bares de comedia que hoy solo llegan por Comedy Pass | Medio (decenas) | Fichas con vigencia de temporada («hasta el 30 de diciembre») en lugar de función fechada: exigir fecha y hora por función o dejar como evidencia, nunca inventar funciones |
| 2 | Passline [I] | Boletería chilena usada por productoras independientes y bares | Desconocido; medir con una exploración de solo lectura | Revisar términos y límites; identificar ID de evento |
| 3 | Fever, sección stand up de Santiago [I] | Agrega shows de comedia de varios recintos | Bajo a medio | Puede revender o agrupar; posible duplicación con boleterías primarias: solo como corroboración |
| 4 | Ticketmaster Chile [I] | Grandes recintos (giras de comediantes) | Bajo | Volumen pequeño de comedia; protección anti-bots probable: no eludir |
| 5 | Sitios oficiales de recintos (Happy People, Teatro Mori, Teatro Caupolicán, Teatro Coliseo) [I] | Fuente competente para recinto y fecha | Bajo por sitio | Muchos venden a través de las boleterías ya cubiertas; priorizar solo si aportan funciones ausentes |
| 6 | Eventrid y otras boleterías menores [I] | Cobertura de nicho | Desconocido | Evaluar solo si D7 muestra funciones ausentes |

Las páginas personales de comediantes no se proponen como fuente automática:
cubren un intérprete cada una y suelen enlazar a boleterías ya cubiertas.

## Resultado de la exploración de Atrápalo y Passline (2026-12-06) [C]

Solicitudes mínimas (una por URL, pausa de 2–3 s, agente identificado
`RadarRisas-Discovery/1.0`, sin autenticación ni cookies).

| Fuente | `robots.txt` | Acceso real | Decisión |
|---|---|---|---|
| Passline | Permite `/eventos/` (bloquea `/ticket*`, carro) | Portada, fichas y `sitemap.xml`: HTTP 403 con desafío de Cloudflare («Just a moment…», exige JavaScript y cookies). Ya fallaba en el feed del 2026-11-30 (2 × 403, 1 sin JSON-LD) | Desactivada en `data/multi-sources.json` con su motivo. Reactivar solo con acceso autorizado (API o acuerdo con el proveedor) |
| Atrápalo Chile | Permite `/entradas/` | Portada `/entradas/`: contenido (28 fichas enlazadas, 8 de comedia). Categoría `stand-up-comedy`, fichas y `sitemap.xml.gz`: «Client Challenge» | Solo pistas de cobertura de la portada (`scripts/discover-atrapalo-leads.mjs`, fuera del flujo); nunca candidatas: sin ficha no hay fecha, hora, recinto, precio ni disponibilidad verificables |

- `scripts/lib/http-client.mjs` clasifica ahora los desafíos anti-bots y los
  401/403 como `access_restricted`: no se reintentan, no se cambian el agente
  ni las cabeceras y no se usan navegadores sin interfaz. Un 200 con desafío
  tampoco se interpreta como página vacía.
- Cobertura: de las 8 pistas de comedia de Atrápalo, 5 no aparecen en las
  fuentes actuales (funciones recurrentes de Happy People —Guatón Salinas,
  Miguel Sandoval, Sergio Freire, Pank— y un ciclo de improvisación); Felipe
  Izquierdo (PuntoTicket), Gaby del Río (Palermo) y «Chistes del Pi»
  (Comedy Pass) ya están cubiertos. Happy People es el principal hueco y solo
  publica su cartelera en redes sociales y en boleterías protegidas.
- Siguiente paso sugerido (requiere decisión del propietario): solicitar a
  Passline o Atrápalo un acceso autorizado (API o feed para afiliados), o
  acordar con Happy People una fuente oficial legible. Fever y Ticketmaster
  siguen para una ampliación posterior.

## Siguiente paso propuesto (original)

Exploración de solo lectura de Atrápalo y Passline (una solicitud por página,
pausa moderada, sin autenticación) para medir funciones de la RM con fecha y
hora por función, solapamiento con las fuentes actuales e identificadores
disponibles. Requiere autorización; no implica ingesta.

Fuentes de la búsqueda (2026-12-06): https://www.atrapalo.com/entradas/chile/,
https://www.atrapalo.com/entradas/guaton-salinas-en-happy-people_e4948803/,
https://feverup.com/en/santiago/stand-up, https://help.ticketmaster.cl,
https://www.iqmagazine.com/publications/international-ticketing-report-2024/chile/,
https://www.passline.com/recursos/5399-360514.pdf
