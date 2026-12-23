import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// Vercel despliega una rama si alguna regla que la incluye es true
// (documentación de git.deploymentEnabled).
test('solo main crea despliegues automáticos', async () => {
  const config = JSON.parse(await readFile(new URL('../../vercel.json', import.meta.url), 'utf8'));
  assert.deepEqual(config.git.deploymentEnabled, { '**': false, main: true, 'codex/fase2-p0': false });
});
