# PR preparado: `feat/external-scheduler` → `main` (sin push)

Rama local `feat/external-scheduler` (worktree `../risas-rm-scheduler`), commit
`80d5f28` sobre `main` `6e83a01`. **No autorizado todavía:** push, merge ni
activación de Cron Triggers de Cloudflare.

## Resumen

- **Coordinación Cloudflare/GitHub:** job `coordinate` sin secretos ni
  entorno; lee las ejecuciones recientes (`actions: read`) y decide con
  `scheduler/coordination.mjs`. Mientras `RADARRISAS_EXTERNAL_PRIMARY=false`,
  GitHub Cron sigue siendo el programador efectivo; con `true`, un cron de
  GitHub se omite solo si un despacho externo exitoso o en curso cubrió el
  mismo ciclo en los últimos 90 min. Ante cualquier duda (API caída, sin
  evidencia o cron desconocido) GitHub Cron **se ejecuta** (respaldo
  fail-open).
- **Identidad técnica del bot:** solo `radarrisas-scheduler[bot]`
  (`366163256`) puede usar `trigger=external_schedule`; un humano no puede
  usar `slot`; el bot no puede despachar `manual`.
- **Re-ejecuciones sin escrituras no autorizadas:** cualquier reintento
  (`run_attempt>1`) por un actor distinto del original se detiene
  (`rerun_by_other_actor`); los despachos del bot son solo de primer intento
  y las escrituras manuales siguen restringidas al propietario.
- **Idempotencia:** franja `ciclo@AAAA-MM-DDTHH:MMZ` en el título de la
  ejecución; una franja ya cubierta, antigua (>20 min) o futura (>2 min) se
  omite.
- **Recuperación:** si el ciclo comercial completo no tuvo éxito en 210 min,
  el siguiente ciclo amplía el horizonte (`upcoming_hours=0`).
- **Concurrencia:** las ejecuciones con escritura (cron o propietario)
  comparten un grupo `concurrency` sin cancelación; las de solo lectura usan
  un grupo propio por ejecución. Ante despachos duplicados de una misma
  franja continúa solo el de menor ID; una ejecución larga no bloquea ni
  duplica las franjas siguientes (pruebas en `scheduler-coordination.test.mjs`).

## Validación [C, 2026-12-08]

- `npm test`: 70/70.
- `npm run lint`, `npx tsc --noEmit`, `npm run build`: sin errores.
- `actionlint`: sin hallazgos.
- `check-production-promotion.mjs` no existe en `main`; se ejecutará desde
  `codex/fase2-p0` antes de abrir el PR.

## Activación (cada paso con autorización expresa)

1. Push y PR; revisión.
2. Merge a `main` (sin cambiar `RADARRISAS_EXTERNAL_PRIMARY`).
3. Despliegue del Worker sin Cron Triggers y ensayo manual.
4. Cron Triggers con `RADARRISAS_EXTERNAL_PRIMARY=false` (ambos corren; el
   coordinador evita duplicados).
5. Solo tras una semana sana: `RADARRISAS_EXTERNAL_PRIMARY=true`.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
