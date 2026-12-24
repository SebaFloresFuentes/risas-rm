import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const root = new URL('../../supabase/', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const migrations = readdirSync(new URL('migrations/', root));
const staging = readdirSync(new URL('staging/', root));
const manifest = JSON.parse(read('production-migrations.json'));

test('el andamiaje C.2 de staging nunca entra en migraciones ni en el manifiesto productivo', () => {
  assert.deepEqual(staging.sort(), ['c2_synthetic_apply.sql', 'c2_synthetic_enable.sql', 'c2_synthetic_remove.sql']);
  for (const file of staging) {
    assert.ok(!migrations.includes(file), file);
    assert.ok(!JSON.stringify(manifest).includes(file), file);
    assert.match(read(`staging/${file}`), /stckxqupsgcaifpwpshv/);
  }
  for (const file of migrations) {
    const sql = read(`migrations/${file}`);
    assert.doesNotMatch(sql, /radarrisas-c2-synthetic|qa-sandbox-6b1026a1|radarrisas_c2_original_defs/, file);
  }
  assert.ok(!manifest.applied.includes('202612010014_verifier_claims_and_recovery.sql'));
});

test('aplicación y reversión son transaccionales y conservan definiciones, ACL e historial', () => {
  const apply = read('staging/c2_synthetic_apply.sql');
  const remove = read('staging/c2_synthetic_remove.sql');
  for (const sql of [apply, remove]) {
    assert.match(sql, /^begin;$/m);
    assert.match(sql.trimEnd(), /commit;$/);
    assert.match(sql, /mode<>'MANUAL' or cfg\.enabled or cfg\.authorized_sources<>'\{\}'::jsonb/);
  }
  // Exact identity only: no prefix authorizes the new domain.
  assert.match(apply, /source_record_id='qa-sandbox-6b1026a1-5847-4fa1-b2cc-921ba1466241'/);
  assert.match(apply, /source_namespace='club san miguel'/);
  assert.match(apply, /radarrisas_c2_patch_once/);
  assert.match(apply, /mvp_date_not_confirmed/);
  assert.match(apply, /ACL alterada/);
  assert.match(apply, /radarrisas_c2_guard_existing_event_visibility/);
  assert.doesNotMatch(apply, /drop |delete from|truncate/i);
  assert.match(remove, /Restauración no idéntica/);
  assert.match(remove, /ACL no restaurada/);
  assert.match(remove, /Vacíe antes la allowlist/);
  assert.doesNotMatch(remove, /delete from|truncate|drop table private\.radarrisas_b3|drop table public\./i);
  const enable = read('staging/c2_synthetic_enable.sql');
  assert.match(enable, /^begin;$/m);
  assert.match(enable, /x\.source_record_id='qa-sandbox-6b1026a1-5847-4fa1-b2cc-921ba1466241'/);
  assert.match(enable, /x\.review_status='pending'/);
  assert.match(enable, /if n<>1 then raise exception/);
  assert.doesNotMatch(enable, /automatic_publishing_config|delete from|drop /i);
});
