# M — Simulación local de la incorporación de los 37 nombres aprobados (17-12-2026) — `data/comedians.json` NO modificado

Base: `decisiones-catalogo-comediantes.json` (37 de 37 «aprobar», sin correcciones), `identifyPerformers` real del repositorio, catálogo actual (30 nombres) + los nuevos en memoria, corpus de 259 eventos descubiertos en R4 y las 82 candidatas. Guion y datos en `~/RadarRisas-backups/staging/verificador-cp-api-fase0/catalogo/` (0700). **[C]**

| Comprobación | Resultado |
|---|---|
| Colisiones de alias (existentes y nuevos, claves normalizadas) | **0** |
| Un alias contenido como palabra completa en otro alias de otra persona | **0** |
| Variantes redundantes (misma clave tras quitar tildes/mayúsculas) | 2: «Héctor Monki» = Hector Monki, «Ivan Arenas» = Iván Arenas (inocuas; se puede omitir) |
| Normalización (tildes, mayúsculas, «Pao»/«Paola», «Güero/Guero») | 10 de 10 casos esperados; «Alexander Ortiz», «Paolas Molinas», «Manuel Bustos» **no** coinciden (la coincidencia es por palabras completas) |
| Regresión sobre el catálogo actual (259 eventos) | **0 nombres previos perdidos**; ningún cambio sobre eventos ya identificados; 106 eventos ganan artista confirmado (Comedy Pass 68, Club 14, Ticketealo 15, Palermo 9: en Palermo el origen ya trae artistas estructurados) |
| Nombres fuera del catálogo propuesto producidos | 0 |
| **Candidatas (82) que recuperan artista y espectáculo por alias** | **46** (hoy 0); **+10** recuperan artista pero el recinto/comuna sigue sin confirmar; ver abajo lo que no depende del catálogo |

Lo que **no** resuelve el catálogo (separado): **recintos 10**, **historial de Palermo 9** (el origen ya entrega artistas), **extracción 6** (de los cuales **3 son los nombres a mantener fuera**: «Claudio Moreno y su Pájaro», «Amandisima + Carla», «Tres Tristes Giles + Cumpleaños Kote Silva»; con o sin esos 3 nombres el resultado es el mismo: 46/10), y **no estándar 11**. Los 3 nombres de extracción **no se incorporarían** hasta cambiar el extractor (recomendado: simular la incorporación con 34 nombres).

## Ambigüedades concretas a decidir antes de incorporar
1. **«PATO BAEZA Y ELÍAS YUYO «ESTELAR DE COMEDIA» (Barbones Comedy, Viña)»** → quedaría `confirmed: Pato Baeza`; **Elías Yuyo** (segundo intérprete) quedaría omitido sin aviso. ¿Se añade Elías Yuyo al catálogo o se acepta una lista parcial?
2. **«CHILEAN GRINCH + ANDRÉS POZO» y «+ INVITADOS»** (Ticketealo, 2 fichas) → `confirmed: Chilean Grinch`; Andrés Pozo omitido. Mismo dilema.
3. **«Matías Hernández»** (nombre muy común): 2 coincidencias, ambas del mismo espectáculo «Mi chanchito y yo» (Antofagasta y Casa Irarrázabal); sin evidencia de un homónimo. Confianza Baja aprobada.
4. **Baja restantes** (nombre corto o genérico que puede coincidir con otro título): **El Rulo** (1 coincidencia), **Popin** (2), **El Manu** (1), **La Escapadita** (1), **Tres Tristes Tigres** (1; ¿mismo grupo que «Giles»? sin evidencia). Hoy no hay falsos positivos en el corpus; el riesgo es futuro (p. ej. un título con «El Manu» que sea otra persona).
5. Dúos «Mati Agurto y Pancho Rebolledo» y «Erwin Padilla y Claudio Merlin»: ambos nombres confirmados (correcto).

Propuesta [P]: incorporar 34 nombres (sin los 3 de extracción), con «Elías Yuyo» y «Andrés Pozo» **solo si el propietario confirma que son intérpretes** (no hay evidencia adicional en el repositorio), y vigilar las 5 Baja de nombre corto en la revisión editorial. Cualquier alta exige un commit nuevo (no autorizado todavía).
