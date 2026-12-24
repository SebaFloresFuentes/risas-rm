import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

test('prueba administrativa de staging exige verify-full y no acepta ausencia de CA',()=>{
  const target=new URL('../test-b3-same-candidate-staging.mjs',import.meta.url);
  const code=readFileSync(target,'utf8');
  assert.match(code,/sslmode=verify-full/);
  assert.doesNotMatch(code,/sslmode=require/);
  assert.match(code,/fingerprint256/);
  const env={PATH:process.env.PATH,RADARRISAS_B3_STAGING:'true',RADARRISAS_EXPECTED_SUPABASE_PROJECT:'stckxqupsgcaifpwpshv',NEXT_PUBLIC_SUPABASE_URL:'https://stckxqupsgcaifpwpshv.supabase.co',SUPABASE_PUBLISHABLE_KEY:'fixture',SUPABASE_STAGING_ADMIN_EMAIL:'admin@example.invalid',SUPABASE_STAGING_ADMIN_PASSWORD:'fixture',SUPABASE_VERIFIER_EMAIL:'verifier@example.invalid',SUPABASE_VERIFIER_PASSWORD:'fixture',RADARRISAS_STAGING_DB_PASSWORD:'fixture',RADARRISAS_SYNTHETIC_INVENTORY:'/tmp/radarrisas-motor-synthetic-abc/inventory.json',RADARRISAS_B3_ARTIFACT:'/tmp/RadarRisas/Staging Backups/b3-fixtures-abc/same-candidate.json'};
  const p=spawnSync(process.execPath,[target.pathname],{env,encoding:'utf8',timeout:5000});
  assert.notEqual(p.status,0);
  assert.match(p.stderr,/Destino, identidades o rutas no autorizadas/);
});
