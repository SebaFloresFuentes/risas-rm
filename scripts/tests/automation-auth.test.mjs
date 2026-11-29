import test from 'node:test';
import assert from 'node:assert/strict';
import { callAutomationRpc } from '../lib/supabase-automation.mjs';

test('renueva el JWT técnico antes de su vencimiento sin usar service_role', async () => {
  const oldFetch = globalThis.fetch;
  const oldNow = Date.now;
  const names = ['RADARRISAS_WRITE_ENABLED','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_PUBLISHABLE_KEY','SUPABASE_AUTOMATION_EMAIL','SUPABASE_AUTOMATION_PASSWORD'];
  const saved = Object.fromEntries(names.map(name => [name, process.env[name]]));
  Object.assign(process.env, { RADARRISAS_WRITE_ENABLED: 'true', NEXT_PUBLIC_SUPABASE_URL: 'https://example.test', SUPABASE_PUBLISHABLE_KEY: 'public-test', SUPABASE_AUTOMATION_EMAIL: 'synthetic@example.test', SUPABASE_AUTOMATION_PASSWORD: 'test-only' });
  let now = 1800000000000, authCalls = 0, rpcCalls = 0;
  Date.now = () => now;
  globalThis.fetch = async url => {
    if (String(url).includes('/auth/v1/')) {
      authCalls++;
      const payload = Buffer.from(JSON.stringify({ role: 'radarrisas_automation', exp: Math.floor(now / 1000) + 120 })).toString('base64url');
      return new Response(JSON.stringify({ access_token: `test.${payload}.test` }), { status: 200 });
    }
    rpcCalls++;
    return new Response(JSON.stringify({ status: 'ok' }), { status: 200 });
  };
  try {
    await callAutomationRpc('test'); await callAutomationRpc('test');
    assert.equal(authCalls, 1);
    now += 61000;
    await callAutomationRpc('test');
    assert.equal(authCalls, 2); assert.equal(rpcCalls, 3);
  } finally {
    globalThis.fetch = oldFetch; Date.now = oldNow;
    for (const name of names) { if (saved[name] === undefined) delete process.env[name]; else process.env[name] = saved[name]; }
  }
});
