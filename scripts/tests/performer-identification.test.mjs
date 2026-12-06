import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanPerformerName, structuredPerformerNames, splitPerformerList, titlePerformers,
  confirmedPerformerRegistry, identifyPerformers, cleanStructuredPerformers,
} from '../lib/performer-identification.mjs';

// Títulos públicos reales de la ejecución de staging 47678901783 (dry-run).
const venueTerms = ['Club San Miguel', 'Club de San Miguel', 'Palermo Teatro Bar'];
const communeTerms = ['Santiago', 'Providencia', 'San Miguel', 'Quilicura', 'Puente Alto'];
const catalogue = [{ name: 'Luis Slimming', aliases: ['Luis Slimming', 'Don Comedia'] }, { name: 'Paloma Salas', aliases: ['Paloma Salas'] }];
const ctx = { catalogue, venueTerms, communeTerms };
const ev = (source, name, extra = {}) => ({ source, name, ...extra });

test('limpia nombres publicados sin inventar y rechaza lo que no es un nombre', () => {
  assert.equal(cleanPerformerName('MEY ZAMORA'), 'Mey Zamora');
  assert.equal(cleanPerformerName('Angelo Soul '), 'Angelo Soul');
  assert.equal(cleanPerformerName('GABY DEL RIO'), 'Gaby Del Rio');
  assert.equal(cleanPerformerName('LA KARI'), 'La Kari');
  assert.equal(cleanPerformerName('noestoycreici'), 'noestoycreici');
  for (const bad of ['COMEDIA DE BAR', 'SHOW DE COMEDIA MAL PORTADAS', 'NO ERA NECESARIO', 'INVITADO SORPRESA', 'Stand Up', '15 AÑOS',
    'Pe', 'de la', 'We!@r', '', null, 'Open Mic', 'Especial Navidad', 'Palermo Teatro Bar', 'San Miguel', 'Una noche con todos']) {
    assert.equal(cleanPerformerName(bad, { venueTerms, communeTerms }), null, String(bad));
  }
});

test('lee intérpretes de JSON-LD y listas estructuradas, sin organizaciones', () => {
  assert.deepEqual(structuredPerformerNames({ '@type': 'Person', name: 'Edo Caroe' }), ['Edo Caroe']);
  assert.deepEqual(structuredPerformerNames([{ '@type': 'Person', name: 'A B' }, { '@type': 'Organization', name: 'Productora SpA' }, { name: 'C D' }]), ['A B', 'C D']);
  assert.deepEqual(structuredPerformerNames(['Angelo Soul ', 'Angelo Soul']), ['Angelo Soul']);
  assert.deepEqual(structuredPerformerNames(null), []);
  assert.deepEqual(structuredPerformerNames({ '@type': 'PerformingGroup', name: 'Los Disociados' }), ['Los Disociados']);
});

test('divide listas y descarta invitados genéricos', () => {
  assert.deepEqual(splitPerformerList('CHILEAN GRINCH + INVITADO SORPRESA'), ['CHILEAN GRINCH']);
  assert.deepEqual(splitPerformerList('Rodrigo González, Pato Pimienta y Julio Jung'), ['Rodrigo González', 'Pato Pimienta', 'Julio Jung']);
  assert.deepEqual(splitPerformerList('A + B + más invitados'), ['A', 'B']);
});

test('reglas explícitas de título con fuentes reales', () => {
  const cases = [
    ['Beto Espinoza en Casa Comedia', ['Beto Espinoza'], 'names_en_venue'],
    ['MEY ZAMORA EN EL CLUB', ['Mey Zamora'], 'names_en_venue'],
    ['EL JOTA Y EL FIGUE EN EL CLUB', ['El Jota', 'El Figue'], 'names_en_venue'],
    ['MANU BUSTOS EN EL CLUB SAN MIGUEL 08 DE ENERO 20:00 HRS', ['Manu Bustos'], 'names_en_venue'],
    ['ALEX ORTIZ 12 DICIEMBRE 22:30 HRS. COMEDY RESTOBAR', ['Alex Ortiz'], 'names_before_date'],
    ['«PONTE TÚ» PALOMA ELGUETA 8 DE DICIEMBRE 20:00 HRS. HAPPY PEOPLE – SANTIAGO', ['Paloma Elgueta'], 'names_before_date'],
    ['DALIA GUTMANN «NO ME CALMO NADA» 30 ENERO 20:00 HRS. COMEDY RESTOBAR', ['Dalia Gutmann'], 'names_before_date'],
    ['Luis Slimming / Comadre Lola / Quilicura / 29 de Diciembre / 21:00 hrs', ['Luis Slimming'], 'slash_first_segment'],
    ['Entradas Si Hacemos Uno - Lucho Miranda y Pedro Ruminot en Club San Miguel - 08 de diciembre · mar 8 dic | Instaticket', ['Lucho Miranda', 'Pedro Ruminot'], 'names_en_venue'],
  ];
  for (const [title, names, rule] of cases) {
    const r = titlePerformers(title, { venueTerms, communeTerms });
    assert.ok(r, title);
    assert.deepEqual(r.names, names, title);
    assert.equal(r.rule, rule, title);
  }
  assert.equal(titlePerformers('«PONTE TÚ» PALOMA ELGUETA 8 DE DICIEMBRE 20:00 HRS.', {}).show, 'PONTE TÚ');
  assert.equal(titlePerformers('Entradas Si Hacemos Uno - Lucho Miranda y Pedro Ruminot en Club San Miguel - 08 de diciembre', {}).show, 'Si Hacemos Uno');
});

test('sin coincidencia segura no hay nombre: todo o nada', () => {
  for (const title of [
    'COMEDIA DE BAR EN EL CLUB SAN MIGUEL 19 DE DICIEMBRE 22:00 HRS',
    'NO ERA NECESARIO, PERO AQUÍ ESTAMOS 08 DE DICIEMBRE 20:00 HRS CLUB SAN MIGUEL',
    'Comer, Rezar, We!@r en Hotel Gavina',
    'LA LOQUILLA PAULA STAND UP + TAROT EN EL CLUB SAN MIGUEL 22 DE ENERO 22:00 HRS',
    '«HOY ES HOY, ESPECIAL FIN DE AÑO» 30 DICIEMBRE 19:00 HRS. COMEDY RESTOBAR',
    'PIARE CON PE 29 DE DICIEMBRE 22:00 HRS. COMEDY RESTOBAR',
    'Ambiciosa',
    'TOMAS MELIVILU',
  ]) assert.equal(titlePerformers(title, { venueTerms, communeTerms }), null, title);
});

test('«Espectáculo con A y B» toma los intérpretes después de «con»', () => {
  const r = titlePerformers('COLITAS DE MONO NOESTOYCREICI CON LU NAMOR Y CATA JAQUE 15 DE DICIEMBRE EN PALERMO TEATRO BAR', { venueTerms });
  assert.deepEqual(r.names, ['Lu Namor', 'Cata Jaque']);
  assert.equal(r.rule, 'names_before_date_after_con');
});

test('orden de evidencia: estructurado, catálogo, corroboración, inferencia', () => {
  const palermo = ev('Palermo Teatro Bar', 'Docente Indecente', { sourceEvidence: { artists: ['Angelo Soul '] } });
  const palermo2 = ev('Palermo Teatro Bar', 'Altoyoyo', { sourceEvidence: { artists: ['Altoyoyo'] } });
  const puntoticket = ev('PuntoTicket', 'Edo Caroe en Palermo Teatro Bar', { sourceEvidence: { artists: ['Edo Caroe'] } });
  const registry = confirmedPerformerRegistry([palermo, palermo2, puntoticket], ctx);
  const opts = { ...ctx, registry };

  assert.deepEqual(identifyPerformers(palermo, opts), { status: 'confirmed', names: ['Angelo Soul'], provenance: 'source_structured_artists', show: null });
  assert.equal(identifyPerformers(puntoticket, opts).provenance, 'source_structured_artists');
  const cat = identifyPerformers(ev('Ticketplus', 'Luis Slimming / La Dehesa / Tio Tomate / 16 de Diciembre / 21:00 hrs.'), opts);
  assert.deepEqual([cat.status, cat.names, cat.provenance], ['confirmed', ['Luis Slimming'], 'catalogue_alias']);
  const mention = identifyPerformers(ev('Club San Miguel', 'ANGELO SOUL DOCENTE INDECENTE EN EL CLUB'), opts);
  assert.deepEqual([mention.status, mention.names, mention.provenance], ['confirmed', ['Angelo Soul'], 'title_mentions_structured_performer:Palermo Teatro Bar']);
  const exact = identifyPerformers(ev('Comedy Pass', 'ALTOYOYO 12 DICIEMBRE 20:00 HRS. COMEDY RESTOBAR'), opts);
  assert.deepEqual([exact.status, exact.names, exact.provenance], ['confirmed', ['Altoyoyo'], 'title_names_before_date_corroborated:Palermo Teatro Bar']);
  const inferred = identifyPerformers(ev('Comedy Pass', 'IGNACIO SOCIAS 15 DICIEMBRE 19:30 HRS. COMEDY RESTOBAR'), opts);
  assert.deepEqual([inferred.status, inferred.names, inferred.provenance], ['inferred', ['Ignacio Socias'], 'title_names_before_date']);
  assert.equal(identifyPerformers(ev('Ticketealo', 'COMEDIA DE BAR EN EL CLUB SAN MIGUEL 19 DE DICIEMBRE 22:00 HRS'), opts).status, 'unknown');
});

test('un elenco parcialmente corroborado no se confirma', () => {
  const registry = confirmedPerformerRegistry([ev('Palermo Teatro Bar', 'Colitas de Mono', { sourceEvidence: { artists: ['lu namor'] } })], ctx);
  const r = identifyPerformers(ev('Ticketealo', 'COLITAS DE MONO NOESTOYCREICI CON LU NAMOR Y CATA JAQUE 15 DE DICIEMBRE EN PALERMO TEATRO BAR'), { ...ctx, registry });
  assert.equal(r.status, 'inferred');
  assert.deepEqual(r.names, ['Lu Namor', 'Cata Jaque']);
});

test('un nombre de una sola palabra del registro no confirma por simple mención', () => {
  const registry = confirmedPerformerRegistry([ev('Palermo Teatro Bar', 'El Show del Bunker', { sourceEvidence: { artists: ['Pizarro', 'Quintana'] } })], ctx);
  const r = identifyPerformers(ev('Comedy Pass', 'NOCHE EN QUINTANA 12 DICIEMBRE 20:00 HRS. COMEDY RESTOBAR'), { ...ctx, registry });
  assert.notEqual(r.status, 'confirmed');
});

test('nombres con y sin tilde no se duplican', () => {
  const r = identifyPerformers(ev('Palermo Teatro Bar', 'David Pérez', { sourceEvidence: { artists: ['David Pérez', 'David Perez'] } }), ctx);
  assert.deepEqual(r.names, ['David Pérez']);
});

test('entradas estructuradas reales: separa duplas y quita prefijos de espectáculo', () => {
  assert.deepEqual(cleanStructuredPerformers([{ '@type': 'Person', name: 'RODRIGO GONZALEZ Y MAURICIO FLORES' }]), ['Rodrigo Gonzalez', 'Mauricio Flores']);
  assert.deepEqual(cleanStructuredPerformers(['Adiel y Nacho Venegas']), ['Adiel', 'Nacho Venegas']);
  assert.deepEqual(cleanStructuredPerformers([{ '@type': 'Person', name: 'El Unipersonal de Lucho Mellera' }]), ['Lucho Mellera']);
  assert.deepEqual(cleanStructuredPerformers(['Gaby del Rio']), ['Gaby del Rio'], 'una partícula no divide un nombre');
  assert.deepEqual(cleanStructuredPerformers(['Comedia de bar y amigos']), [], 'si alguna parte no es un nombre se evalúa entera y se rechaza');
});
