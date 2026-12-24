import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

test('adaptador local rechaza staging, producción y credenciales sin conectar',()=>{
  const target=new URL('../verify-and-evaluate-associated-staging.mjs',import.meta.url).pathname;
  for(const env of [
    {NEXT_PUBLIC_SUPABASE_URL:'https://stckxqupsgcaifpwpshv.supabase.co'},
    {NEXT_PUBLIC_SUPABASE_URL:'https://jfvvawackvodlvhrcndl.supabase.co'},
    {SUPABASE_SERVICE_ROLE_KEY:'dummy'},
    {DOCKER_HOST:'tcp://example.invalid:2375'},
  ]) {
    const r=spawnSync(process.execPath,[target,'--isolated-local'],{encoding:'utf8',timeout:3000,env:{PATH:process.env.PATH,...env}});
    assert.notEqual(r.status,0);assert.match(r.stderr,/Configuración local rechazada/);
  }
});
