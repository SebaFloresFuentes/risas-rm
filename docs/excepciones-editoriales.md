# Registro de excepciones editoriales

Registro documental (no es control técnico: no hay barrera en la base de datos; ver `docs/informes-2026-12-15/13-diseno-excepciones-persistentes.md`). Se conserva el historial; nada se borra. Las verificaciones son de solo lectura y no modifican eventos.

## EX-001 — Luis Slimming, Patio Bulnes (22-12-2026)
- **Estado:** RESUELTA documentalmente el 2026-12-15 por decisión del propietario.
- **Redacción original** (AGENTS.md, commit `4f86624`, 2026-11-26 02:06:37Z): «Luis Slimming at Patio Bulnes (URL time conflicts with page evidence) must remain unapproved until independently verified.»
- **Candidata / evento:** `860988f0-5ce1-47e2-af6a-6dfa7d8002c9` → evento `32d7e973-eaa4-44c9-9896-89ba35740958` (22-12-2026 21:00, Buin).
- **Aprobación:** 2026-11-26 02:16:09Z, en un lote de 9 aprobaciones en 85 s, 9 min 32 s después del commit de la excepción. La base no registra el actor; no se atribuye a ninguna persona. En esa fecha la excepción ya constaba en el repositorio, pero no existía ninguna barrera técnica.
- **Evidencia de resolución (2026-12-15, solo lectura):** página oficial de Ticketplus (`…patio-bulnes-22-de-diciembre-22-00-hrs`): título «… 22 de Diciembre / 21:00 hrs», `startDate 2026-12-22T21:00-03:00`, PATIO BULNES, Buin (RM), `InStock`, CLP 16.500, `productID 1f05798c-51c0-4303-ab1a-1a07d6253764`. RadarRisas coincide en fecha, hora, comuna, precio y disponibilidad. Solo el slug de la URL conserva «22-00». Informe: `docs/informes-2026-12-15/12-hallazgos-cloudflare-y-fuentes.md` §A.

## EX-002 — Paloma Salas, Ruta 78 (16-12-2026)
- **Estado:** RESUELTA documentalmente el 2026-12-15 por decisión del propietario (estuvo abierta desde 2026-11-26). Verificada en solo lectura, sin cambios en producción.
- **Redacción original:** «Paloma Salas (source URL date conflicts with page evidence) … must remain unapproved until independently verified.»
- **Candidata / evento:** `1b568272-3615-4f64-a13e-8807e91d40aa` → evento `29432d9d-bf53-473c-93ca-8faeb367926d`; aprobada 2026-11-26 02:15:37Z (mismo lote que EX-001).
- **Evidencia (2026-12-15):** página oficial `…paloma-salas-pte-alto-ruta-78-13-de-noviembre-20-00-hrs`: título «PALOMA SALAS / PTE ALTO / RUTA 78 / 16 DE DICIEMBRE / 20:00 HRS», `startDate 2026-12-16T20:00-03:00`, RUTA 78, Puente Alto (RM), `InStock`, CLP 14.300, `productID 1ba702e8-d59a-4c23-9c3c-d5ce9afe8c5d`. RadarRisas: 2026-12-16 20:00, Ruta 78, Puente Alto, CLP 14.300, `available`: coincide en todo. El slug conserva «13 de noviembre» (desfasado).
- **Resolución:** igual que EX-001; la redacción original, las fechas y la evidencia se conservan arriba.
