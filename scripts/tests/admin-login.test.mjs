import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LOGIN_MESSAGES, messageForErrorParam, resolveLoginOutcome } from '../../lib/admin-login.mjs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('?error=unauthorized muestra el mensaje de falta de autorización', () => {
  assert.equal(messageForErrorParam('unauthorized'), 'Esta cuenta no tiene permisos de administración.');
  assert.equal(messageForErrorParam(null), '');
  assert.equal(messageForErrorParam(undefined), '');
  assert.equal(messageForErrorParam('otra-cosa'), '');
  assert.equal(messageForErrorParam('<script>'), '');
});

test('distingue credenciales incorrectas de falta de autorización', () => {
  const bad = resolveLoginOutcome({ loginError: { message: 'Invalid login credentials' } });
  assert.deepEqual(bad, { kind: 'invalid_credentials', message: LOGIN_MESSAGES.invalid_credentials, signOut: false });
  const notAdmin = resolveLoginOutcome({ membership: { data: null, error: null } });
  assert.deepEqual(notAdmin, { kind: 'unauthorized', message: LOGIN_MESSAGES.unauthorized, signOut: true });
  assert.notEqual(bad.message, notAdmin.message);
});

test('un fallo al consultar la pertenencia nunca autoriza', () => {
  for (const membership of [null, undefined, { data: { user_id: 'a' }, error: { message: 'timeout' } }, { error: { code: '42501' } }]) {
    const outcome = resolveLoginOutcome({ membership });
    assert.equal(outcome.kind, 'check_failed');
    assert.equal(outcome.signOut, true);
  }
  assert.equal(resolveLoginOutcome().kind, 'check_failed');
});

test('solo una fila propia de admin_users permite navegar a /admin', () => {
  assert.deepEqual(resolveLoginOutcome({ membership: { data: { user_id: 'a' }, error: null } }), { kind: 'ok', message: '', signOut: false });
  assert.equal(resolveLoginOutcome({ loginError: 'x', membership: { data: { user_id: 'a' } } }).kind, 'invalid_credentials');
});

test('el login libera el botón, cierra solo la sesión local y no relaja el servidor', () => {
  const login = read('app/admin/login/page.tsx');
  // Cada resultado distinto de «ok» vuelve a habilitar el botón.
  assert.match(login, /outcome\.kind !== "ok"[\s\S]*?setLoading\(false\)/);
  assert.match(login, /catch \{[\s\S]*?setLoading\(false\)/);
  assert.match(login, /errorParam !== "unauthorized"[\s\S]*?signOut\(\{ scope: "local" \}\)[\s\S]*?setLoading\(false\)/);
  assert.doesNotMatch(login, /signOut\(\)/, 'nunca cierra todas las sesiones de la cuenta desde el login');
  assert.match(login, /useSearchParams/);
  assert.match(login, /<Suspense/);
  // Las guardas del servidor siguen exigiendo admin_users.
  for (const page of ['app/admin/page.tsx', 'app/admin/suggestions/page.tsx']) {
    const source = read(page);
    assert.match(source, /from\("admin_users"\)[\s\S]*?redirect\("\/admin\/login\?error=unauthorized"\)/, page);
  }
});
