import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RESULT_TITLES, isProvisionalValue, responsibleLabel, selectionLabel, summarizeResolutions } from '../../lib/candidate-suggestions.mjs';

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const items = (...statuses) => statuses.map((status, i) => ({ id: id(i + 1), status }));

test('distingue operaciones completas, parciales, sin cambios, sin confirmar y rechazadas', () => {
  assert.equal(summarizeResolutions(items('accepted', 'dismissed'), 2).kind, 'success');
  assert.equal(summarizeResolutions(items('accepted', 'superseded_by_editorial_change'), 2).kind, 'partial');
  assert.equal(summarizeResolutions(items('accepted', 'error'), 2).kind, 'partial');
  assert.equal(summarizeResolutions(items('accepted'), 3).kind, 'partial', 'las no enviadas impiden declarar éxito');
  assert.equal(summarizeResolutions(items('already_resolved'), 1).kind, 'unchanged');
  assert.equal(summarizeResolutions(items('already_resolved', 'superseded_by_editorial_change', 'candidate_not_pending'), 3).kind, 'unchanged');
  assert.equal(summarizeResolutions(items('error'), 1).kind, 'unconfirmed');
  assert.equal(summarizeResolutions(items('permission'), 1).kind, 'rejected');
  assert.equal(summarizeResolutions([], 2).kind, 'unconfirmed');
  for (const kind of ['success', 'partial', 'unchanged', 'unconfirmed', 'rejected']) assert.ok(RESULT_TITLES[kind]);
  assert.match(summarizeResolutions(items('already_resolved'), 1).message, /1 ya resuelta antes/);
  assert.match(summarizeResolutions(items('permission'), 1).message, /rechazada por permisos/);
});

test('solo el nombre provisional del espectáculo se marca como reemplazable', () => {
  assert.equal(isProvisionalValue('show', 'Stand-up comedy'), true);
  assert.equal(isProvisionalValue('show', '  Stand-up comedy '), true);
  assert.equal(isProvisionalValue('show', 'Stand-up comedy en vivo'), false);
  assert.equal(isProvisionalValue('comedian', 'Stand-up comedy'), false);
  assert.equal(isProvisionalValue('show', null), false);
});

test('el responsable es «Tú» o un identificador corto, nunca un correo', () => {
  const me = 'f4a58b36-80fa-4b6b-a090-55af319f131a';
  assert.equal(responsibleLabel(me, me), 'Tú');
  assert.equal(responsibleLabel(me.toUpperCase(), me), 'Tú');
  assert.equal(responsibleLabel(id(7), me), 'Otro administrador (00000000)');
  assert.equal(responsibleLabel(null, me), 'no registrado');
  assert.equal(responsibleLabel(id(7), null), 'Otro administrador (00000000)');
});

test('cada casilla tiene una etiqueta legible, sin el UUID', () => {
  const label = selectionLabel({ field: 'comedian', suggestedValue: 'Ana Pérez', candidate: { label: 'Stand-up comedy', when: '2027-01-11 21:00' } });
  assert.equal(label, 'Seleccionar sugerencia: Comediante «Ana Pérez» para Stand-up comedy, 2027-01-11 21:00');
  assert.match(selectionLabel({ field: 'comuna', suggestedValue: 'Ñuñoa', candidate: null }), /candidata no disponible/);
});

test('el formulario envía desde el estado (sin reinicio automático) y muestra el resultado aunque no queden abiertas', () => {
  const form = read('app/admin/suggestions/SuggestionsForm.tsx');
  assert.match(form, /onSubmit=\{submit\}/);
  assert.doesNotMatch(form, /<form action=/, 'el envío nativo reinicia las casillas tras la acción');
  assert.match(form, /for \(const id of chosen\) data\.append\("ids", id\)/, 'los ids enviados son los mismos que cuenta el contador');
  assert.doesNotMatch(form, /name="ids"/);
  // El mensaje se renderiza antes y fuera de la rama de lista vacía.
  assert.ok(form.indexOf('role="status"') < form.indexOf('No hay sugerencias abiertas.'));
  assert.match(form, /state\.kind !== "rejected"\) \{ setNote\(""\); setConfirmBulk\(false\); \}/);
  assert.match(form, /aria-label=\{selectionLabel\(s\)\}/);
  assert.match(form, /sticky bottom-0/);
  assert.match(form, /data-testid="result-summary"/, 'el resultado también se resume junto a los botones fijos');
  assert.doesNotMatch(form, /text-zinc-500/);
  const page = read('app/admin/suggestions/page.tsx');
  assert.match(page, /<SuggestionsForm suggestions=\{suggestions\} \/>/);
  assert.doesNotMatch(page, /suggestions\.length === 0 \?/, 'la página ya no desmonta el formulario cuando la lista queda vacía');
  assert.match(page, /responsibleLabel\(s\.resolved_by, currentUser\)/);
  assert.equal((page.match(/← Volver a administración/g) ?? []).length, 2);
  assert.doesNotMatch(page, /text-zinc-500/);
});

test('las protecciones del servidor se mantienen', () => {
  const action = read('app/admin/suggestions/actions.ts');
  assert.match(action, /from\("admin_users"\)/);
  assert.match(action, /parseSuggestionDecision\(/);
  assert.match(action, /radarrisas_admin_resolve_candidate_suggestion_v1/);
  assert.match(action, /kind: "rejected", message: parsed\.message/);
  const page = read('app/admin/suggestions/page.tsx');
  assert.match(page, /redirect\("\/admin\/login\?error=unauthorized"\)/);
});
