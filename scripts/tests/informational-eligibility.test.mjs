import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateInformational } from '../lib/informational-eligibility.mjs';

const claim = value => ({value,status:'confirmed',provenance:'fixture_official_listing'});
const candidate = {id:'test',comedian:'Una artista',show:'Un show de comedia',event_date:'2027-01-03',event_time:'20:00',venue:'Palermo Teatro Bar',comuna:'Providencia'};
const observation = {id:'obs',source:'Palermo Teatro Bar',source_url:'https://palermoteatrobar.cl/event/test',normalized_date:'2027-01-03',normalized_time:'20:00',date_status:'confirmed',observed_at:'2026-11-30T20:00:00Z',evidence:{fields:{title:claim('Un show de comedia'),comedy:claim('Stand Up'),venue:claim('Palermo Teatro Bar'),original_time:claim('20:00')},conflicts:[]}};
const evaluate = (mode, overrides={}) => evaluateInformational({candidate,observation,identity:'source_record',history:'clear',now:new Date('2026-11-30T21:00:00Z'),mode,...overrides});
test('HYBRID acepta fuente competente única y herencia de recinto sin precio ni disponibilidad',()=>{
  assert.equal(evaluate('HYBRID').classification,'eligible');
  assert.equal(evaluate('MANUAL').classification,'review');
});
test('inferencia simple de función próxima se acepta en ambos modos',()=>{
  const inferred={...observation,date_status:'inferred',evidence:{...observation.evidence,fields:{...observation.evidence.fields,original_date:claim(JSON.stringify({day:3,month:1,year:null}))}}};
  assert.equal(evaluate('HYBRID',{observation:inferred}).classification,'review');
  assert.equal(evaluate('EXTENDED',{observation:inferred}).classification,'review');
  inferred.evidence.fields.active_upcoming_listing={...claim('specific_upcoming_performance'),method:'official_active_calendar',evidence:'Función anunciada el 3 de enero'};
  assert.equal(evaluate('EXTENDED',{observation:inferred}).classification,'eligible');
  assert.equal(evaluate('HYBRID',{observation:inferred}).classification,'eligible');
  const manual=evaluate('MANUAL',{observation:inferred});
  assert.equal(manual.classification,'review');
  assert.ok(!manual.reasons.some(r=>r.requirement==='anio_admisible'));
  assert.equal(evaluate('EXTENDED',{observation:inferred,now:new Date('2026-12-05T21:00:00Z')}).classification,'eligible');
});
test('una comprobación independiente vigente puede respaldar el año sin cambiarlo a explícito',()=>{
  const inferred={...observation,payload_hash:'fixture-hash',date_status:'inferred'};
  const verification={observation_id:'obs',observation_hash:'fixture-hash',result:'verified',yearEvidence:'explicit_year_from_source',checked_at:'2026-11-30T20:00:00Z',expires_at:'2026-12-01T20:00:00Z',attributes:{event_date:'2027-01-03',event_time:'20:00'},conflicts:[]};
  assert.equal(evaluate('EXTENDED',{observation:inferred,verification}).classification,'eligible');
  assert.equal(evaluate('EXTENDED',{observation:inferred,verification:{...verification,observation_hash:'other'}}).classification,'review');
  assert.equal(evaluate('EXTENDED',{observation:inferred,verification:{...verification,yearEvidence:null}}).classification,'review');
  assert.equal(evaluate('HYBRID',{observation:inferred,verification}).classification,'eligible');
});
test('ambiguos, históricos, duplicados y contradicciones nunca quedan elegibles',()=>{
  assert.equal(evaluate('HYBRID',{identity:'ambiguous'}).classification,'review');
  assert.equal(evaluate('HYBRID',{history:'ambiguous'}).classification,'review');
  assert.equal(evaluate('HYBRID',{history:'historical_confirmed'}).classification,'blocked');
  assert.equal(evaluate('EXTENDED',{identity:'duplicate_confirmed'}).classification,'blocked');
  assert.equal(evaluate('HYBRID',{candidate:{...candidate,comuna:'Ñuñoa'}}).classification,'review');
});
test('fecha pasada y URL no oficial nunca se aprueban',()=>{
  assert.equal(evaluate('HYBRID',{now:new Date('2027-01-04T12:00:00Z')}).classification,'blocked');
  assert.equal(evaluate('HYBRID',{observation:{...observation,source_url:'https://example.com/'}}).classification,'review');
});
test('fecha explícita no tiene horizonte de 180 días',()=>{
  const c={...candidate,event_date:'2028-01-03'};
  const o={...observation,normalized_date:'2028-01-03'};
  assert.equal(evaluate('EXTENDED',{candidate:c,observation:o}).classification,'eligible');
});
test('inferencia no tiene límite de 180 días y la función conserva su horario',()=>{
  const c={...candidate,event_date:'2027-06-15'};
  const o={...observation,normalized_date:c.event_date,date_status:'inferred',evidence:{fields:{...observation.evidence.fields,original_date:claim(JSON.stringify({day:15,month:6,year:null})),active_upcoming_listing:{...claim('specific_upcoming_performance'),method:'official_active_calendar',evidence:'Función anunciada el 15 de junio'}}}};
  assert.equal(evaluate('EXTENDED',{candidate:c,observation:o}).classification,'eligible');
  const near={...o,normalized_date:candidate.event_date,evidence:{fields:{...o.evidence.fields,original_date:claim(JSON.stringify({day:3,month:1,year:null})),original_time:claim('22:00')}}};
  assert.equal(evaluate('EXTENDED',{observation:near}).classification,'review');
});
test('datos ausentes y discrepancias de función impiden elegibilidad',()=>{
  assert.equal(evaluate('HYBRID',{observation:{...observation,normalized_time:'22:00'}}).classification,'review');
  assert.equal(evaluate('HYBRID',{observation:{...observation,evidence:{fields:{...observation.evidence.fields,comedy:{value:null,status:'unknown'}},conflicts:[]}}}).classification,'review');
  assert.equal(evaluate('HYBRID',{candidate:{...candidate,comedian:'Alguien diferente',show:'Función distinta'}}).classification,'review');
});
