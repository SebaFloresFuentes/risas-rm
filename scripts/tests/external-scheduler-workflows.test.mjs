// Compatibilidad entre el Worker (recentRun/runCoverage) y los workflows productivos:
// el Worker identifica el trabajo de coordinación por su nombre visible; si un YAML
// lo renombra, la cobertura dejaría de verse (y se despacharía de más o de menos).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { COORDINATE_JOB } from '../../scheduler/cloudflare-worker/dispatcher.mjs';

const root = new URL('../../', import.meta.url);
const WORKFLOWS = ['verify-commercial.yml', 'discover-events.yml'];
const read = (path) => readFileSync(new URL(path, root), 'utf8');

/** Nombre visible de `jobs.coordinate` (null si no existe). */
export function coordinateJobName(yaml) {
  const jobs = /^jobs:\s*\n([\s\S]*)$/m.exec(yaml)?.[1] ?? '';
  const block = /^ {2}coordinate:\s*\n((?: {4}.*\n|\s*\n|(?: {4,}.*))*)/m.exec(jobs)?.[1] ?? '';
  const name = /^ {4}name:\s*(.+?)\s*$/m.exec(block)?.[1] ?? null;
  return name?.replace(/^(['"])(.*)\1$/, '$2') ?? null;
}

for (const file of WORKFLOWS) {
  test(`${file}: el trabajo de coordinación se llama como espera el Worker`, () => {
    assert.equal(coordinateJobName(read(`.github/workflows/${file}`)), COORDINATE_JOB);
  });
}

test('el nombre fijado es el esperado y una modificación incompatible se detecta', () => {
  assert.equal(COORDINATE_JOB, 'Coordinar ciclo');
  for (const file of WORKFLOWS) {
    const yaml = read(`.github/workflows/${file}`);
    for (const renamed of [yaml.replace('name: Coordinar ciclo', 'name: Coordinate cycle'), yaml.replace('name: Coordinar ciclo', 'name: "Coordinar  ciclo"'), yaml.replace(/^  coordinate:/m, '  coordinador:')]) {
      assert.notEqual(coordinateJobName(renamed), COORDINATE_JOB, `${file}: la prueba no detecta el cambio`);
    }
  }
});

test('el trabajo principal del Worker depende del de coordinación en ambos workflows', () => {
  for (const file of WORKFLOWS) {
    assert.match(read(`.github/workflows/${file}`), /needs:\s*(\[?\s*coordinate\b|\n\s*- coordinate\b)/, `${file}: ningún trabajo depende de coordinate`);
  }
});

test('el punto de entrada del Worker solo exporta el manejador y wrangler.example.toml lo usa', () => {
  const entry = read('scheduler/cloudflare-worker/entry.mjs');
  assert.match(entry, /^export default worker;$/m);
  assert.doesNotMatch(entry, /^export (?!default)/m);
  assert.match(read('scheduler/cloudflare-worker/wrangler.example.toml'), /^main = "entry\.mjs"$/m);
});
