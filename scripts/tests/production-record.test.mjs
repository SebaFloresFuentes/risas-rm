import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const json = async (p) => JSON.parse(await readFile(new URL(`../../${p}`, import.meta.url), 'utf8'));

test('el registro informativo coincide con las versiones previstas y no altera «applied»', async () => {
  const record = await json('supabase/production-migrations.json');
  const gates = await json('supabase/production-promotion-gates.json');
  assert.deepEqual(record.recordedAfterPromotion.registryVersions, [gates.consolidation.registryVersion, ...gates.individual.map((i) => i.version)]);
  const applied = record.applied.map((f) => f.slice(0, 12));
  assert.equal(applied.length, 6);
  for (const v of record.recordedAfterPromotion.registryVersions) assert.ok(!applied.includes(v), v);
});

test('ninguna migración absorbida figura como registrada por separado', async () => {
  const record = await json('supabase/production-migrations.json');
  const gates = await json('supabase/production-promotion-gates.json');
  const consolidated = await readFile(new URL(`../../${gates.consolidation.file}`, import.meta.url), 'utf8');
  const absorbed = [...consolidated.matchAll(/^-- ===== (\d{12})_\S+\.sql/gm)].map((m) => m[1]);
  assert.equal(absorbed.length, 45);
  const declared = [...record.recordedAfterPromotion.registryVersions, ...record.applied.map((f) => f.slice(0, 12))];
  assert.equal(new Set(declared).size, 11);
  for (const version of absorbed) assert.ok(!declared.includes(version), version);
});
