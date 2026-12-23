import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { SAVE_MESSAGES, createSaveGuard, parseCandidateForm, persistCandidate } from '../../lib/candidate-save.mjs';

const ID = '00000000-0000-4000-8000-000000000001';
const form = (extra = {}) => {
  const data = new FormData();
  const base = { id: ID, comedian: ' Ana ', show: 'Show', event_date: '2027-01-10', event_time: '21:00', venue: 'Sala', comuna: 'Providencia', price_from: '9000', ticket_url: 'https://example.test/a', source_url: '', editorial_notes: '' };
  for (const [k, v] of Object.entries({ ...base, ...extra })) data.set(k, v);
  return data;
};

/** Sustituto mínimo de Supabase: registra cada actualización enviada. */
function fakeSupabase({ claims = { sub: 'u1' }, admin = { user_id: 'u1' }, current = { editorial_notes: null }, updated = { id: ID }, updateError = null } = {}) {
  const updates = [];
  return {
    updates,
    auth: { getClaims: async () => ({ data: claims ? { claims } : null, error: null }) },
    from(table) {
      let mode = 'select';
      const filters = [];
      const q = {
        select: () => q,
        update: (values) => { mode = 'update'; updates.push({ values, filters }); return q; },
        eq: (column, value) => { filters.push([column, value]); return q; },
        maybeSingle: async () => {
          if (table === 'admin_users') return { data: admin, error: null };
          if (mode === 'update') return { data: updated, error: updateError };
          return { data: current, error: null };
        },
      };
      return q;
    },
  };
}

test('la validación devuelve un mensaje en vez de lanzar', () => {
  assert.match(parseCandidateForm(form({ id: 'x' })).error, /identificador/);
  assert.match(parseCandidateForm(form({ event_date: '10-01-2027' })).error, /fecha/);
  assert.match(parseCandidateForm(form({ event_time: '25:00' })).error, /hora/);
  assert.match(parseCandidateForm(form({ price_from: '-1' })).error, /precio/);
  assert.match(parseCandidateForm(form({ ticket_url: 'javascript:alert(1)' })).error, /enlace de entradas/);
  assert.match(parseCandidateForm(form({ source_url: 'no-es-url' })).error, /fuente oficial/);
  assert.match(parseCandidateForm(form({ show: 'a'.repeat(201) })).error, /largo/);
  const ok = parseCandidateForm(form());
  assert.equal(ok.values.comedian, 'Ana');
  assert.equal(ok.values.price_from, 9000);
  assert.equal(ok.values.source_url, null);
});

test('guarda una sola vez, solo si la candidata sigue pendiente', async () => {
  const db = fakeSupabase({ current: { editorial_notes: 'año inferido, verificar antes de publicar' } });
  assert.deepEqual(await persistCandidate(db, parseCandidateForm(form())), { ok: true, message: SAVE_MESSAGES.saved });
  assert.equal(db.updates.length, 1);
  assert.deepEqual(db.updates[0].filters, [['id', ID], ['review_status', 'pending']]);
  assert.match(db.updates[0].values.editorial_notes, /año inferido/);
});

test('cada fallo previsible informa y los de acceso no escriben', async () => {
  const run = async (options) => { const db = fakeSupabase(options); return [await persistCandidate(db, parseCandidateForm(form())), db.updates.length]; };
  assert.deepEqual(await run({ claims: null }), [{ ok: false, message: SAVE_MESSAGES.session }, 0]);
  assert.deepEqual(await run({ admin: null }), [{ ok: false, message: SAVE_MESSAGES.denied }, 0]);
  assert.deepEqual(await run({ current: null }), [{ ok: false, message: SAVE_MESSAGES.read }, 0]);
  assert.deepEqual(await run({ updated: null }), [{ ok: false, message: SAVE_MESSAGES.write }, 1]);
  assert.deepEqual(await run({ updateError: { code: '42501' } }), [{ ok: false, message: SAVE_MESSAGES.write }, 1]);
});

test('un segundo envío se descarta mientras hay otro en curso y luego se puede reintentar', async () => {
  let calls = 0;
  let release;
  const guard = createSaveGuard(() => { calls += 1; return new Promise((resolve) => { release = resolve; }); });
  assert.equal(guard.begin(), true);
  const first = guard.run({}, form());
  assert.equal(guard.begin(), false);
  release({ ok: true, message: 'x' });
  await first;
  assert.equal(calls, 1);
  assert.equal(guard.begin(), true);
});

test('un fallo de red se convierte en mensaje y libera el reintento', async () => {
  const guard = createSaveGuard(async () => { throw new TypeError('fetch failed'); });
  guard.begin();
  assert.deepEqual(await guard.run({}, form()), { ok: false, message: SAVE_MESSAGES.unconfirmed });
  assert.equal(guard.begin(), true);
});

test('el formulario no se reinicia al fallar y usa la protección de doble envío', async () => {
  const read = (p) => readFile(new URL(`../../${p}`, import.meta.url), 'utf8');
  const component = await read('components/admin/CandidateEditForm.tsx');
  assert.match(component, /event\.preventDefault\(\);\s*if \(!guard\.begin\(\)\) return;/);
  assert.match(component, /if \(state\.ok\) formRef\.current\?\.reset\(\)/);
  assert.doesNotMatch(component, /<form[^>]*\saction=/);
  assert.match(await read('app/admin/page.tsx'), /<CandidateEditForm candidateId=\{candidate\.id\}/);
});
