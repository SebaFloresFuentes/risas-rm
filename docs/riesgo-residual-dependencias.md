# Riesgo residual de dependencias (20-12-2026, commit de referencia `f910ef5`)

Estado tras `npm update cross-spawn typescript-eslint` (sin tocar `package.json`, sin `overrides`, sin `npm audit fix`): `npm audit` informa **4 avisos moderados**,
todos de la misma cadena de producción: `cheerio` → `cheerio-select` → `css-select` 5.2.2 → `css-what` 6.2.2. Antes eran 12 (1 crítico). [C]

## Avisos (fuente: GitHub Advisories, publicados el 10-12-2026)
| Aviso | Resumen | Rango afectado | Parche |
|---|---|---|---|
| GHSA-4x64-245j-54h4 (CVE-2026-141401, CVSS 5.3) | acepta y reemite delimitadores estructurales CSS en selectores | css-what ≥3.0.0 <8.1.0 | 8.1.0 |
| GHSA-2xp8-p559-r942 (CVE-2026-141400, CVSS 5.3) | selectores muy anidados desbordan la pila del analizador | ≥2.0.0 <8.1.0 | 8.1.0 |
| GHSA-9j36-46c5-8qff (CVE-2026-141399, CVSS 5.3) | serializar árboles de selectores muy anidados agota la pila | ≥3.0.0 <8.1.0 | 8.1.0 |
`cheerio`, `cheerio-select` y `css-select` aparecen en `npm audit` solo por depender de `css-what`.

## Por qué no se corrigen ahora
No hay corrección compatible: la última `cheerio-select` (2.1.0) exige `css-select ^5`, que exige `css-what ^6`; `css-what` 8.1.0 requiere `css-select` 7. `npm audit` solo
sugiere bajar a `cheerio` 0.22.0 (cambio mayor y regresivo). Un `overrides` forzaría una combinación no probada por sus mantenedores. Decisión del propietario (20-12): ni overrides ni downgrades.

## Exposición real [C]
- `css-what` **analiza cadenas de selectores**, no HTML. El HTML ajeno lo analiza otro componente (parse5/htmlparser2).
- `cheerio` no se importa en `app/`, `lib/` ni `components/`: no está en el tiempo de ejecución de Vercel. Solo lo usan 12 scripts de `scripts/` (descubrimiento y verificación) que se ejecutan en GitHub Actions.
- Los selectores del proyecto son literales (`$('h1')`, `a[href]`, `link[rel="canonical"]`…); no hay selectores con interpolación de datos externos.
- Impacto máximo realista: denegación de servicio de una ejecución de CI (pila agotada) si un selector patológico llegara al analizador; no hay ejecución de código, fuga de datos ni escritura.

## Mitigaciones existentes
Selectores constantes revisados en código; descargas con tiempo máximo y reintentos acotados (`scripts/lib/http-client.mjs`); ejecuciones de CI aisladas, con 14 días de artefactos y ruta de fallo
que produce estado `unknown` sin sobrescribir el último estado comercial confirmado; `RADARRISAS_WRITE_ENABLED=false` ante una regresión crítica.

## Riesgo residual: BAJO (moderado en el informe, acotado por la exposición)
## Condiciones para reconsiderarlo
1. Aparece una `cheerio-select`/`cheerio` publicada que dependa de `css-what` ≥8.1.0 (`npm view cheerio-select dist-tags`; probar `npm update cheerio` dentro de `^1`).
2. Cualquier uso de `cheerio` en código servido por Vercel, o un selector construido con datos externos.
3. Un aviso nuevo con ejecución de código, fuga de datos o gravedad ≥ alta, o un exploit público para estos.
4. Antes del lanzamiento y en cada renovación de evidencia (28-12): repetir `npm audit` y registrar el resultado.
