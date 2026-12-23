import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('la portada y Locales no muestran espacios publicitarios de relleno', async () => {
  for (const path of ['app/page.tsx', 'app/locales/page.tsx']) {
    const text = await readFile(new URL(`../../${path}`, import.meta.url), 'utf8');
    assert.doesNotMatch(text, /AdSense|PUBLICIDAD|Publicidad|Espacio publicitario|adsbygoogle/, path);
  }
});
