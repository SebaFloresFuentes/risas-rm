import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { CONTACT_EMAIL, CONTACT_MAILTO } from '../../lib/contact.mjs';

const read = (p) => readFile(new URL(`../../${p}`, import.meta.url), 'utf8');

test('Contacto y Privacidad enlazan el correo oficial', async () => {
  assert.equal(CONTACT_EMAIL, 'contacto.radarrisas@gmail.com');
  assert.equal(CONTACT_MAILTO, `mailto:${CONTACT_EMAIL}`);
  for (const page of ['app/contacto/page.tsx', 'app/privacidad/page.tsx']) {
    assert.match(await read(page), /href=\{CONTACT_MAILTO\}[\s\S]{0,200}\{CONTACT_EMAIL\}/, page);
  }
});

test('no quedan mensajes de contacto pendiente', async () => {
  assert.doesNotMatch(await read('app/contacto/page.tsx'), /Próximamente|podrás contactarnos/i);
});
