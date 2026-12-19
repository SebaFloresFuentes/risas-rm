# Fase 2 — cierre del ciclo sombra 2, hash de versión y criterio de mismatch (19-12-2026)

Etiquetas: **[C]** comprobado · **[I]** informado/propuesta.

## 1. Cierre: VALIDADO CON SALVEDADES (decisión del propietario)
Se distinguen dos resultados:
- **Resultado técnico del verificador: satisfactorio.** [C] Intento 2 (run 50344303004, relanzado 18-12 23:32 Santiago, commit `7c7c6ca`): 25/25 pares procesados; 22 `verified`, 2 `unavailable`, 1 `mismatch` legítimo; 51 GET totales (CP 32 ≤ 40; total ≤ 100), `exhausted=null`, intervalo mínimo 3001 ms, 0 infracciones; 0 publicaciones; huellas de `events` y de decididas sin cambios; motor MANUAL|false|{} (rev54).
- **Resultado operativo del ciclo completo: NO limpio.** [C] El intento 1 falló por cobertura incompleta de Comedy Pass (una ficha con HTTP 404) y no verificó nada; el intento 2 fue un relanzamiento. **No cuenta como ciclo operativo limpio ni como parte de una secuencia de días consecutivos satisfactorios para v1.1.**
Artefacto analizado: `~/RadarRisas-backups/staging/fase2-ciclo2/artefacto-verifier-26-2/`.

## 2. Contradicción de Iván Arenas
[C] Ficha 1188957, 26-12, Comedy Restobar: título 20:00, descripción «a las 22:00 hrs» ⇒ `description_time_conflict`. Detección **correcta** del verificador (aceptada por el propietario). La candidata permanece **pendiente**: sin modificarla, sin publicar y sin renovar su verificación, hasta confirmar la hora con evidencia suficiente. Se conserva el incumplimiento literal del criterio original «0 mismatch».

### Propuesta [I] de criterio para futuros ciclos (sin relajar controles de seguridad ni elegibilidad)
Clasificar cada `mismatch` tras revisión humana:
| Clase | Definición | Efecto en el criterio |
|---|---|---|
| Contradicción legítima | La fuente se contradice o contradice a la observación y la revisión lo confirma | Esperada; no falla el ciclo; la candidata queda en revisión. Se registra |
| Falso positivo | El verificador marca conflicto donde no lo hay | **Falla** el ciclo: 0 tolerados; corrección y reprueba |
| Verificación incorrecta | `verified` o `unavailable` equivocados frente a la evidencia | **Falla** (crítico si `verified` erróneo) |
| Contradicción ignorada | Un conflicto real que no produjo `mismatch` o que no frenó la candidata | **Falla** (crítico): detiene la aprobación del verificador |
Criterio propuesto: 0 falsos positivos, 0 verificaciones incorrectas y 0 contradicciones ignoradas; los mismatch legítimos se aceptan solo con clasificación documentada del propietario. Requiere su aprobación para sustituir al criterio original.

## 3. Hash de versión: `e094366b` vs `d8d24a5f` [C, solo lectura]
Dos hashes distintos **por diseño**, ambos reproducidos a partir del commit `7c7c6ca` (`git show`, SHA-256 sobre el contenido concatenado, en el orden del código):
- **`e094366b…` = `verifier_version` guardado en la base** (hijo `scripts/verify-independent-source-staging.mjs`, línea 32): 11 archivos: el propio hijo, `independent-source-verifier`, `independent-source-fetch`, `comedypass-store-api`, `c2-synthetic`, `club-san-miguel`, `palermo`, `event-normalization`, `evidence-assessment`, `data/rm-communes.json`, `package-lock.json`. Reproducido: `e094366b`.
- **`d8d24a5f…` = `verifierVersion` del lote** (resumen, evidencias y punto de control; `verify-independent-batch-staging.mjs`, líneas 53-57): 12 archivos: añade `verify-independent-batch-staging.mjs` y `lib/independent-batch.mjs` y **no** incluye `c2-synthetic`. Reproducido: `d8d24a5f`.
- Las 50 verificaciones de ambos ciclos (25 el 17-12 y 25 el 18-12) guardan `e094366b`; el resumen de ambos ciclos declara `d8d24a5f`: **coherentes y estables entre ciclos**.
- Correspondencia con el código ejecutado: ambos hashes coinciden con el árbol de `7c7c6ca`, el commit despachado (`headSha`). **Sin inconsistencia de trazabilidad.** [I] Salvedad de diseño: la base solo ve el hash del hijo; el hash del lote (que cubre el planificador) no se persiste en la fila. Mejora opcional: guardar ambos o derivar uno solo.
- Cualquier cambio en esos archivos (incluida C: añade `coverage-scope.mjs` y modifica el lote) cambia los hashes; las verificaciones previas dejarían de ser «de la misma versión».

## 4. Tolerancia a cobertura incompleta por fuente (C) — estado
Implementada **localmente, sin commit** (rama `local/c-source-coverage`, worktree `~/Desktop/risas-rm-cobertura`). Diff en `~/RadarRisas-backups/staging/fase2-ciclo2/C-tolerancia-cobertura*.diff`. Verificación: `npm test` 522/522, lint limpio, `tsc` 0, build OK, `workflow-separation` 28/28, actionlint sin avisos nuevos (4 SC2337 previos). CLI contra el artefacto real de R4: `partial`, Ticketplus excluida; válido; rechaza otra corrida, resumen distinto, estado distinto, archivo alterado y alcance ausente (salida 1). Ciclo 2: reconstruido desde el registro (artefacto `discovery-26` no descargado): Comedy Pass excluida, 5 fuentes verificables. Sin push ni despacho.
