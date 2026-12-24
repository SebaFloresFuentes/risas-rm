# Informe 11 — ¿Pueden el respaldo o el kit terminar en Git?

Comprobación [C] (solo lectura) el 2026-12-15.

- `~/RadarRisas-backups/` está **fuera** de cualquier repositorio (`git rev-parse` falla: no es repo; `git check-ignore` confirma que queda fuera del árbol de `risas-rm`). El pendrive es un volumen distinto.
- Archivos rastreados con extensión sensible (`.pem .p7m .dump .key .p12`): **0** en `risas-rm` y en los worktrees `risas-rm-f1-batch`, `risas-rm-scheduler`, `risas-rm-e-promotion`. Los únicos rastreados que coinciden por nombre (`STAGING_MOTOR_RECOVERY.md`, un test y una migración «recovery») no son material de respaldo.
- Historial (`git log --all -S`): ninguna aparición de `BEGIN ENCRYPTED PRIVATE KEY`. Las 2 de `BEGIN PRIVATE KEY`/`BEGIN RSA PRIVATE KEY` son cadenas del código y de la prueba del Worker (`dispatcher.mjs`, `external-scheduler.test.mjs`), no claves.
- `.gitignore` cubre `*.pem` y `.env*`, pero **no** `*.p7m`, `*.mac`, `*.dump`, `backup.conf`, `*.key` ni `radarrisas-recovery-kit/`. Hoy no hay nada de eso dentro del repo; la defensa es solo la ubicación.
- Los informes versionables (`docs/informes-2026-12-15/`, `STATUS.md`) contienen solo sha256, tamaños y nombres de archivo; sin contraseñas ni claves. Los archivos de `docs/` no contienen valores del Llavero.
- El `git archive` copiado al pendrive sale de `929c61f` y no incluye `.env*` ni `node_modules`.

## Aplicado el 2026-12-15 (autorizado; solo local, sin commit)
Se añadieron a `.gitignore` `*.p7m`, `*.mac`, `*.dump`, `*.key`, `backup.conf` y `radarrisas-recovery-kit/`. `git check-ignore` confirma que ignoran esos nombres y que no ocultan `scripts/backup/*.sh`, `docs/` ni `STATUS.md`; `git ls-files -ci` y la búsqueda por extensión: 0 archivos rastreados afectados.

## Recomendación original
Añadir a `.gitignore`: `*.p7m`, `*.mac`, `*.dump`, `*.key`, `backup.conf`, `radarrisas-recovery-kit/`, `RadarRisas-backups/`. Cinturón y tirantes; no cambia nada rastreado.
