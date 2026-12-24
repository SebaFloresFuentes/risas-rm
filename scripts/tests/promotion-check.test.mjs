import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCatalogue, extractUsage, analyse, workflowEntryScripts, relativeImports } from '../lib/promotion-check.mjs';

const BASE = `
CREATE TABLE IF NOT EXISTS "public"."events" ("id" "uuid" NOT NULL, "title" "text", CONSTRAINT "events_pk" PRIMARY KEY ("id"));
CREATE OR REPLACE FUNCTION "public"."ingest_detected_candidate"("p" "jsonb") RETURNS "uuid" LANGUAGE "plpgsql" AS $$ begin insert into public.events(id) values (gen_random_uuid()); return null; end $$;
`;
const BRANCH = `
create table private.audit (id bigint, note text);
create function private.radarrisas_write_audit_v1(p text) returns void language sql as $$ insert into private.audit(note) values (p) $$;
create function public.radarrisas_new_rpc_v1(p jsonb) returns void language plpgsql as $fn$ begin perform private.radarrisas_write_audit_v1('x'); end $fn$;
create function public.publish_reviewed(p uuid) returns void language plpgsql as $$ begin execute format('select 1'); end $$;
alter table public.events add column if not exists status text;
create or replace function public.ingest_detected_candidate(p jsonb) returns uuid language plpgsql as $$ begin return null; end $$;
`;
const migrations = (withBranch) => [{ file: '001_base.sql', sql: BASE }, ...(withBranch ? [{ file: '002_branch.sql', sql: BRANCH }] : [])];
const catalogues = () => ({ production: buildCatalogue(migrations(false)), branch: buildCatalogue(migrations(true)) });
const known = (branch) => new Set([...branch.functions.keys()].map((k) => k.split('.')[1]));
const run = (source, file = 'app/x.ts', extra = {}) => {
  const { production, branch } = catalogues();
  return analyse({ usage: extractUsage(file, source, known(branch)), production, branch, ...extra });
};

test('caso compatible: RPC y columnas existentes en producción', () => {
  const r = run(`await supabase.rpc("ingest_detected_candidate", { p }); await supabase.from("events").select("id, title").eq("id", x);`);
  assert.equal(r.missing.length, 0);
  assert.equal(r.unresolved.length, 0);
  assert.equal(r.compatible, true);
  assert.deepEqual(r.modified.map((m) => m.name), ['public.ingest_detected_candidate']);
});

test('RPC directa definida solo en la rama bloquea la promoción', () => {
  const r = run(`await callAutomationRpc('radarrisas_new_rpc_v1', {});`, 'scripts/a.mjs');
  assert.equal(r.compatible, false);
  assert.ok(r.missing.some((m) => m.name === 'public.radarrisas_new_rpc_v1' && m.definedIn === '002_branch.sql'));
});

test('dependencia transitiva función → función privada → tabla', () => {
  const r = run(`supabase.rpc('radarrisas_new_rpc_v1')`);
  const names = r.missing.map((m) => m.name);
  assert.ok(names.includes('private.radarrisas_write_audit_v1'));
  assert.ok(names.includes('private.audit'));
});

test('funciones sin prefijo radarrisas_ también se detectan', () => {
  const r = run(`await supabase.rpc(\n  "publish_reviewed",\n  { p }\n);`);
  assert.ok(r.missing.some((m) => m.name === 'public.publish_reviewed'));
  assert.ok(r.unresolved.some((u) => /SQL dinámico/.test(u.reason)), 'execute en el cuerpo queda sin resolver');
});

test('nombre de RPC no literal queda sin resolver, nunca compatible', () => {
  const r = run(`await supabase.rpc(name, {}); await fetch(\`\${url}/rest/v1/rpc/\${fn}\`);`);
  assert.equal(r.compatible, false);
  assert.equal(r.unresolved.length, 2);
});

test('un despachador revisado no bloquea, pero queda informado', () => {
  const r = run(`fetch(\`\${url}/rest/v1/rpc/\${name}\`)`, 'scripts/lib/d.mjs', { reviewedDispatchers: [{ file: 'scripts/lib/d.mjs', justification: 'revisado' }] });
  assert.equal(r.unresolved.length, 0);
  assert.equal(r.reviewedDispatchers.length, 1);
});

test('columna añadida por la rama y columna inexistente', () => {
  const r = run(`supabase.from('events').select('id,status').order('nope'); supabase.from('events').update({ title, status: 1 });`);
  assert.ok(r.missing.some((m) => m.name === 'public.events.status'));
  assert.ok(r.unknown.some((m) => m.name === 'public.events.nope'));
  assert.equal(r.compatible, false);
});

test('Array.from no se interpreta como tabla', () => {
  const r = run(`const a = Array.from(map.values()); const b = Array.from("abc");`);
  assert.equal(r.compatible, true);
});

test('renombrado de funciones conserva la nueva identidad', () => {
  const production = buildCatalogue([{ file: 'a.sql', sql: 'create function public.old_fn() returns void language sql as $$ select 1 $$;' }]);
  const branch = buildCatalogue([{ file: 'a.sql', sql: 'create function public.old_fn() returns void language sql as $$ select 1 $$;' }, { file: 'b.sql', sql: 'alter function public.old_fn() rename to new_fn;' }]);
  assert.ok(branch.functions.has('public.new_fn') && !branch.functions.has('public.old_fn'));
  const r = analyse({ usage: extractUsage('x.ts', `rpc('new_fn')`, new Set(['new_fn'])), production, branch });
  assert.ok(r.missing.some((m) => m.name === 'public.new_fn'));
});

test('scripts de workflows: sigue npm run anidado e ignora node --test', () => {
  const wf = `steps:\n      - run: npm test\n      - run: npm run automation:a\n      - run: |\n          node scripts/b.mjs\n          echo ok\n`;
  const scripts = { test: 'node --test scripts/tests/*.test.mjs', 'automation:a': 'node scripts/a.mjs && npm run automation:c', 'automation:c': 'RADARRISAS_X=true node scripts/c.mjs' };
  assert.deepEqual(workflowEntryScripts(wf, scripts), ['scripts/a.mjs', 'scripts/b.mjs', 'scripts/c.mjs']);
});

test('importaciones relativas estáticas, dinámicas y por URL', () => {
  const src = `import { a } from './lib/a.mjs';\nexport * from "../b.mjs";\nawait import('./c.mjs');\nnew URL('./d.mjs', import.meta.url);\nimport x from 'node:fs';`;
  assert.deepEqual(relativeImports(src).sort(), ['../b.mjs', './c.mjs', './d.mjs', './lib/a.mjs']);
});
