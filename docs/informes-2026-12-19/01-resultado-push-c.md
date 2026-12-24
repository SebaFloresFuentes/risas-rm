# Resultado del push de C (19-12-2026)

**[C]** comprobado hoy.

**Autorizado:** únicamente el commit `ec7762a37262c084e8d841675a15723ff9028c40` (`local/integracion-c-cobertura`) → `origin/codex/fase2-p0`.

## Comprobaciones previas (todas cumplidas)
| Condición | Resultado |
|---|---|
| Hash completo | `ec7762a37262c084e8d841675a15723ff9028c40` (= HEAD de la rama local) |
| Remoto real (`git ls-remote`) | `codex/fase2-p0` = `7c7c6caa964e92932792ca38930420c3919ee0b4`; `main` = `1cff3d302927a541ed2b6c6d7ee8cd07dfc555e8` |
| Fast-forward | `7c7c6ca` es ancestro de `ec7762a` (`merge-base --is-ancestor`) |
| Ejecuciones activas o en cola | 0 (`gh run list --status in_progress/queued` → vacío); las últimas son `schedule` en `main`, todas `success` |
| Archivos del diff | 11: el workflow de staging, 6 scripts de C y 4 pruebas; sin `supabase/`, `package*.json`, `.env*` ni workflows de producción |
| Triggers del push | `staging-discover-events.yml` conserva el disparador `push` de registro (solo `codex/fase2-p0` y su ruta; el diff de C no lo cambia). Todos sus jobs exigen `workflow_dispatch`. `verify-source-staging.yml` solo se dispara si cambia su propio archivo (no cambió). Los workflows de producción tienen `schedule` y se ejecutan sobre `main`. |
| Checkout principal | 23 cambios, HEAD `c30bfe4bb523…`, sin tocar |

## Push
`git push origin ec7762a37262c084e8d841675a15723ff9028c40:refs/heads/codex/fase2-p0` (sin force) → `7c7c6ca..ec7762a`.

## Verificación posterior
- Remoto: `codex/fase2-p0` = `ec7762a37262c084e8d841675a15723ff9028c40` **[C]**; `main` sigue en `1cff3d3` **[C]**.
- Workflows activados: una sola ejecución `push` de «[staging] Descubrimiento de eventos» (id 50497807084) con conclusión **skipped** (todos los jobs omitidos: sin pasos, sin secretos, sin aprobaciones, sin escrituras) **[C]**. Ninguna otra.
- Vercel: 0 despliegues para ese SHA; los últimos despliegues de producción siguen siendo los de `main` (`1cff3d3`, `d3576f4`) **[C]**.
- Escrituras inesperadas: ninguna (no hubo ejecución de pasos; no se consultó ni escribió en bases en este paso).
- Revertir (si hiciera falta): `git revert ec7762a 84afa51` + push autorizado; sin migraciones ni datos.

## Ventana de validación propuesta: 14:00 (Chile) del 19-12 — despacho PREPARADO, NO ejecutado ni programado
Se despacha solo cuando confirmes este resultado del push.
1. Línea base previa: recuentos y huellas de staging (eventos 43 `98c9c5b1e4353c5646510912108bf0aa`, decididas 40 `364833ad2bf2e50149f4c0d1ccfb9445`, pendientes 342, observaciones 1921, verificaciones 205, motor MANUAL|false|{} rev54), consulta de solo lectura con la misma lista que `~/RadarRisas-backups/staging/fase2-ciclo2/linea-base-pre-despacho.txt`, y copia en `~/RadarRisas-backups/staging/fase2-ciclo3/`.
2. Sin ejecuciones activas; remoto = `ec7762a`; reloj ≥ 14:00 hora de Chile.
3. Despacho (solo con tu orden):
```
gh workflow run staging-discover-events.yml --ref codex/fase2-p0 -f write_enabled=true -f shadow_mode=true -f source_id_transition=true -f c2_synthetic_run=false -f trigger=manual
```
4. `staging-verifier` pide tu aprobación; no se aprueba nada por tu cuenta.
5. Aceptación A (completa): 6 fuentes `success`, `coverage_state=complete`, `resultado-global` success, ≤25 pares, ≤100 GET / ≤40 por fuente, intervalo ≥3 s, `exhausted=null`, 0 publicaciones, huellas intactas, hash del hijo `e094366b…` y del lote `46e955b6…`.
   Aceptación B (parcial aislada, solo si ocurre de forma natural): `discover` falla únicamente en «Señalar cobertura incompleta», `ingest_ok=true`, fuente excluida sin pares, `resultado-global` failure, Healthchecks `/fail`; se registra como «parcial aislada» y no cuenta como ciclo limpio.
   Parada: `shadow-verify` con `ingest_ok≠true`, petición a una fuente excluida, límites superados, cambio de huellas o de motor, o ausencia de `/fail`.
6. Nota: las verificaciones del ciclo 2 (hasta 02:32Z del 20-12) siguen frescas; el lote seleccionará otras funciones o repetirá según su regla de frescura (24 h). Eso es esperado.
