import test from 'node:test';
import assert from 'node:assert/strict';
import { compareClubListing, compareStructuredDetail, comparePalermoItem, inspectComedyPassPartialDate, verifySourceObservation } from '../lib/independent-source-verifier.mjs';

const observation={source:'Club San Miguel',source_url:'https://elclubsanmiguel.com/shows',source_record_id:'a1',normalized_date:'2029-12-11',normalized_time:'20:00',evidence:{fields:{title:{value:'Show de comedia'},venue:{value:'Club San Miguel'}}}};
const item={_id:'a1',activo:true,titulo:'Show de comedia',categoria:'Stand Up',fechaHoraISO:'2029-12-11T20:00:00',hora:'20:00',urlDestino:'https://example.com/show',comuna:'San Miguel',region:'Región Metropolitana'};
test('verifica únicamente la función específica y conserva evidencia geográfica',()=>{
  const result=compareClubListing(observation,[item]);
  assert.equal(result.result,'verified');
  assert.equal(result.attributes.source_record_id,'a1');
  assert.equal(result.attributes.commune,'San Miguel');
});
test('herencia del catálogo es trazable y las contradicciones no verifican',()=>{
  assert.match(compareClubListing(observation,[{...item,comuna:null}]).attributes.evidence_excerpt,/catálogo de recintos/);
  assert.equal(compareClubListing(observation,[{...item,comuna:'Ñuñoa'}]).result,'mismatch');
  assert.equal(compareClubListing(observation,[item,item]).result,'unavailable');
  assert.equal(compareClubListing(observation,[{...item,fechaHoraISO:'2029-12-11T22:00:00',hora:'22:00'}]).result,'mismatch');
  assert.equal(compareClubListing(observation,[{...item,categoria:'Música'}]).result,'mismatch');
});
test('la cartelera del Club sin fecha ISO completa no fabrica una verificación ni atestación de año',()=>{
  const inferred={...observation,date_status:'inferred'};
  const result=compareClubListing(inferred,[{...item,fechaHoraISO:null,fecha:'11 de diciembre'}]);
  assert.equal(result.result,'unavailable');
  assert.ok(result.conflicts.includes('required_source_fields_missing'));
  assert.equal(result.yearEvidence,undefined);
  assert.equal(result.ticketUrl,undefined);
});
test('error de red conserva desconocido y un dominio ajeno se rechaza',async()=>{
  assert.equal((await verifySourceObservation({source:'Ticketplus',source_url:'https://ticketplus.cl/events/1'},{resolver:async()=>[{family:4,address:'127.0.0.1'}]})).result,'unavailable');
  await assert.rejects(verifySourceObservation({...observation,source_url:'https://evil.example/'}));
});
test('JSON-LD debe identificar la función primaria y una categoría explícita',()=>{
  const o={source_url:'https://ticketplus.cl/events/1',source_record_id:null,normalized_date:'2029-12-11',normalized_time:'20:00',evidence:{fields:{title:{value:'Show de comedia'},venue:{value:'Palermo Teatro Bar'}}}};
  const event={'@type':'ComedyEvent',url:o.source_url,name:'Show de comedia',startDate:'2029-12-11T20:00:00',location:{name:'Palermo Teatro Bar'}};
  const html=`<script type="application/ld+json">${JSON.stringify(event)}</script>`;
  assert.equal(compareStructuredDetail(o,html).result,'verified');
  assert.equal(compareStructuredDetail(o,html+html).result,'unavailable');
  assert.equal(compareStructuredDetail({...o,source_record_id:'missing'},html).result,'unavailable');
  const other={...event,location:{name:'Sala ajena al catálogo',address:{addressLocality:'Ñuñoa',addressRegion:'Región Metropolitana',addressCountry:'CL'}}};
  const otherObservation={...o,evidence:{fields:{...o.evidence.fields,venue:{value:'Sala ajena al catálogo'}}}};
  const page=value=>`<script type="application/ld+json">${JSON.stringify(value)}</script>`;
  assert.equal(compareStructuredDetail(otherObservation,page(other)).result,'verified');
  assert.equal(compareStructuredDetail(otherObservation,page({...other,location:{...other.location,address:{...other.location.address,addressLocality:'Santiago'}}})).result,'unavailable');
});
test('Palermo exige identidad, fecha y hora de la ficha',()=>{
  const item={documentId:'abc',slug:'show-1',name:'Show de comedia',date:'2029-12-11',time:'20:00',category:'StandUp',local:{name:'Palermo Teatro Bar'}};
  const o={source_record_id:'abc',source_url:'https://www.palermoteatrobar.cl/event/show-1',normalized_date:'2029-12-11',normalized_time:'20:00',evidence:{fields:{title:{value:'Show de comedia'}}}};
  assert.equal(comparePalermoItem(o,item).result,'verified');
  assert.equal(comparePalermoItem({...o,normalized_time:'22:00'},item).result,'mismatch');
});
test('Comedy Pass contrasta día y mes sin atribuir vigencia ni año explícito',()=>{
  const url='https://comedypass.online/tienda/show-prueba/';
  const title='Show de comedia 5 enero 20:00 hrs';
  const o={source_url:url,normalized_date:'2027-01-05',normalized_time:'20:00',date_status:'inferred',evidence:{fields:{title:{value:title}}}};
  const html=`<link rel="canonical" href="${url}"><h1 class="product_title">${title}</h1><section class="related"><h2>Otro show 6 enero 21:00 hrs</h2></section>`;
  const result=inspectComedyPassPartialDate(o,html);
  assert.equal(result.result,'unavailable');assert.match(result.attributes.evidence_excerpt,/5\/1; año no indicado/);
  assert.deepEqual(Object.keys(result.attributes).sort(),['event_time','evidence_excerpt','title']);
  assert.deepEqual(result.conflicts,['upcoming_performance_not_independently_established']);assert.equal(result.ticketUrl,undefined);
  assert.equal(inspectComedyPassPartialDate({...o,normalized_date:'2027-01-06'},html).result,'mismatch');
  assert.equal(inspectComedyPassPartialDate({...o,normalized_date:null},html).result,'unavailable');
  assert.equal(inspectComedyPassPartialDate({...o,source_url:url+'otra'},html).result,'unavailable');
  const genericUpcoming=html.replace('<section class="related">','<section class="related"><h2>Próximos espectáculos</h2>');
  assert.equal(inspectComedyPassPartialDate(o,genericUpcoming).result,'unavailable');
  const explicit=html.replaceAll(title,'Show de comedia 5 enero 2026 20:00 hrs');
  assert.equal(inspectComedyPassPartialDate({...o,evidence:{fields:{title:{value:'Show de comedia 5 enero 2026 20:00 hrs'}}}},explicit).result,'mismatch');
});
