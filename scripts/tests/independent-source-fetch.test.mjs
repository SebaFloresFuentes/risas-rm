import test from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';
import { EventEmitter } from 'node:events';
import { allowedSourceUrl, allowedStagingSyntheticUrl, fetchOfficialSource, fetchStagingSyntheticSource, publicIpv4, resolveOfficialIpv4 } from '../lib/independent-source-fetch.mjs';

test('fuente sintética está limitada a staging, dominio y rutas exactos',async()=>{
  const base='https://radarrisas-c2-synthetic.vercel.app';
  assert.equal(allowedStagingSyntheticUrl(`${base}/valid.json`,'stckxqupsgcaifpwpshv').pathname,'/valid.json');
  for(const url of [`${base}/valid.json?x=1`,`${base}/other`,`${base}.evil.test/valid.json`,'http://radarrisas-c2-synthetic.vercel.app/valid.json'])assert.throws(()=>allowedStagingSyntheticUrl(url,'stckxqupsgcaifpwpshv'));
  assert.throws(()=>allowedStagingSyntheticUrl(`${base}/valid.json`,'jfvvawackvodlvhrcndl'));
  assert.throws(()=>allowedSourceUrl('Club San Miguel',`${base}/valid.json`));
  await assert.rejects(fetchStagingSyntheticSource(`${base}/valid.json`,'stckxqupsgcaifpwpshv',{resolver:async()=>[{family:4,address:'127.0.0.1'}]}),/DNS no público/);
});

test('solo HTTPS al dominio exacto y sin puertos ni credenciales',()=>{
  assert.equal(allowedSourceUrl('Ticketplus','https://www.ticketplus.cl/events/1').hostname,'www.ticketplus.cl');
  for (const url of ['http://ticketplus.cl/x','https://ticketplus.cl.evil.test/x','https://ticketplus.cl@evil.test/x','https://ticketplus.cl:8443/x','https://127.0.0.1/x','https://ticketplus.cl/x#secret','https://ticketplus.cl/x?token=private']) assert.throws(()=>allowedSourceUrl('Ticketplus',url));
  assert.throws(()=>allowedSourceUrl('PuntoTicket','https://ticketplus.cl/x'));
  assert.equal(allowedSourceUrl('Club San Miguel','https://linktree-premium-production.up.railway.app/api/shows').pathname,'/api/shows');
  assert.throws(()=>allowedSourceUrl('Club San Miguel','https://linktree-premium-production.up.railway.app/api/shows/123'));
  assert.throws(()=>allowedSourceUrl('Club San Miguel','https://linktree-premium-production.up.railway.app/api/shows?url=http://localhost'));
  assert.equal(allowedSourceUrl('Palermo Teatro Bar','https://palermoteatrobar.cl/?page=2').search,'?page=2');
  assert.throws(()=>allowedSourceUrl('Palermo Teatro Bar','https://palermoteatrobar.cl/?page=2&url=http://localhost'));
});
test('la redirección a localhost se rechaza antes de una segunda conexión',async()=>{
  const previous=https.request; let requests=0;
  https.request=(_url,_options,callback)=>{
    requests++; const request=new EventEmitter();
    request.end=()=>queueMicrotask(()=>{const response=new EventEmitter();response.statusCode=302;response.headers={location:'https://127.0.0.1/private'};response.resume=()=>{};callback(response);});
    request.destroy=()=>{}; return request;
  };
  try { await assert.rejects(fetchOfficialSource('Ticketplus','https://ticketplus.cl/show',{resolver:async()=>[{family:4,address:'8.8.8.8'}]}),/Destino no autorizado/); assert.equal(requests,1); }
  finally { https.request=previous; }
});
test('rechaza loopback, redes privadas, documentación, multicast e IPv6',()=>{
  for (const ip of ['127.0.0.1','10.1.2.3','172.16.1.1','192.168.1.1','169.254.169.254','100.64.0.1','198.18.0.1','192.0.2.1','198.51.100.1','203.0.113.1','224.0.0.1','::1','::ffff:127.0.0.1']) assert.equal(publicIpv4(ip),false,ip);
  assert.equal(publicIpv4('8.8.8.8'),true);
});
test('DNS con dirección privada mezclada o sin IPv4 aborta y DNS lento tiene límite',async()=>{
  await assert.rejects(resolveOfficialIpv4('ticketplus.cl',async()=>[{address:'8.8.8.8',family:4},{address:'10.0.0.1',family:4}]));
  await assert.rejects(resolveOfficialIpv4('ticketplus.cl',async()=>[{address:'::1',family:6}]));
  await assert.rejects(resolveOfficialIpv4('ticketplus.cl',()=>new Promise(()=>{}),10),/DNS agotado/);
  assert.equal(await resolveOfficialIpv4('ticketplus.cl',async()=>[{address:'8.8.8.8',family:4}]),'8.8.8.8');
});

test('transporte HTTPS rechaza exceso, MIME incorrecto y espera agotada con DNS fijado',async()=>{
  const previous=https.request;
  const resolver=async()=>[{address:'8.8.8.8',family:4}];
  let mode='ok', chosenAddress=null;
  https.request=(_url,options,callback)=>{
    const request=new EventEmitter();
    options.lookup('ticketplus.cl',{},(_err,address)=>{chosenAddress=address;});
    request.destroy=()=>{};
    request.end=()=>queueMicrotask(()=>{
      if(mode==='timeout')return;
      const response=new EventEmitter();response.statusCode=200;
      response.headers={'content-type':mode==='mime'?'text/plain':'application/json',...(mode==='length'?{'content-length':'100'}:{})};
      response.resume=()=>{};response.destroy=()=>{};callback(response);
      if(mode==='stream')queueMicrotask(()=>response.emit('data',Buffer.alloc(20)));
      else if(mode==='ok')queueMicrotask(()=>{response.emit('data',Buffer.from('{}'));response.emit('end');});
    });
    return request;
  };
  try {
    const ok=await fetchOfficialSource('Ticketplus','https://ticketplus.cl/show',{resolver,maxBytes:10});
    assert.equal(ok.body,'{}');assert.equal(chosenAddress,'8.8.8.8');
    mode='length';await assert.rejects(fetchOfficialSource('Ticketplus','https://ticketplus.cl/show',{resolver,maxBytes:10}),/demasiado grande/);
    mode='stream';await assert.rejects(fetchOfficialSource('Ticketplus','https://ticketplus.cl/show',{resolver,maxBytes:10}),/demasiado grande/);
    mode='mime';await assert.rejects(fetchOfficialSource('Ticketplus','https://ticketplus.cl/show',{resolver}),/Tipo de respuesta/);
    mode='timeout';await assert.rejects(fetchOfficialSource('Ticketplus','https://ticketplus.cl/show',{resolver,timeoutMs:20}),/Tiempo de espera/);
  } finally { https.request=previous; }
});

test('presupuesto efectivo de peticiones: libro compartido, redirecciones, ritmo, agotamiento y sin recuperación',async()=>{
  const { mkdtempSync, appendFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { setRequestBudget, clearRequestBudget, requestBudgetUsage, readRequestLedger, REQUEST_BUDGET_HARD } = await import('../lib/independent-source-fetch.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'rr-ledger-')); const ledger = join(dir, 'l');
  assert.deepEqual(REQUEST_BUDGET_HARD,{ total:100, perSource:40 });
  for (const bad of [{total:101,perSource:40},{total:100,perSource:41},{total:0,perSource:1},{total:1.5,perSource:1}]) assert.throws(()=>setRequestBudget({...bad,ledgerPath:ledger}),/fuera de rango/);
  assert.throws(()=>setRequestBudget({total:10,perSource:5}),/Libro de peticiones requerido/);
  assert.throws(()=>setRequestBudget({total:10,perSource:5,ledgerPath:ledger,minIntervalMs:-1}),/Intervalo/);
  const previous=https.request; let connections=0; const stamps=[];
  https.request=(url,_options,callback)=>{
    connections++; stamps.push(Date.now()); const request=new EventEmitter();
    request.end=()=>queueMicrotask(()=>{const response=new EventEmitter();response.statusCode=url.href.endsWith('/')?200:301;response.headers=url.href.endsWith('/')?{'content-type':'text/html'}:{location:url.href+'/'};response.resume=()=>{};callback(response);if(response.statusCode===200){response.emit('data',Buffer.from('ok'));response.emit('end');}});
    request.destroy=()=>{}; return request;
  };
  const resolver=async()=>[{family:4,address:'93.184.216.34'}];
  try {
    // cada redirección cuenta y entre dos peticiones a la misma fuente se respeta el intervalo
    setRequestBudget({ total:10, perSource:10, ledgerPath:ledger, minIntervalMs:60 });
    const ok=await fetchOfficialSource('Comedy Pass','https://comedypass.online/tienda/x',{resolver,maxRedirects:2});
    assert.equal(ok.status,200);
    assert.equal(connections,2); assert.equal(requestBudgetUsage().used,2);
    assert.ok(stamps[1]-stamps[0]>=55,'intervalo mínimo entre peticiones de la misma fuente');
    // "otro proceso" (hijo) consume 8 y termina por tiempo/error: el consumo está en el libro y no se recupera
    for (let n=0;n<8;n++) appendFileSync(ledger,`${Date.now()}\tComedy Pass\n`);
    clearRequestBudget(); setRequestBudget({ total:10, perSource:10, ledgerPath:ledger });
    assert.equal(requestBudgetUsage().used,10);
    const before=connections;
    await assert.rejects(fetchOfficialSource('Comedy Pass','https://comedypass.online/tienda/y',{resolver}),/Presupuesto de peticiones agotado/);
    assert.equal(connections,before,'agotado: ninguna conexión nueva');
    assert.equal(requestBudgetUsage().exhausted,'total');
    // tope por fuente independiente del total
    const l2=join(dir,'l2'); appendFileSync(l2,`${Date.now()}\tComedy Pass\n${Date.now()}\tComedy Pass\n`);
    setRequestBudget({ total:50, perSource:2, ledgerPath:l2 });
    await assert.rejects(fetchOfficialSource('Comedy Pass','https://comedypass.online/tienda/z',{resolver}),/Presupuesto de peticiones agotado/);
    assert.equal(requestBudgetUsage().exhausted,'fuente:Comedy Pass');
    // otra fuente sigue disponible en ese libro
    assert.equal((await fetchOfficialSource('Ticketplus','https://www.ticketplus.cl/events/1/',{resolver})).status,200);
    // libro corrupto: fail-closed
    const l3=join(dir,'l3'); appendFileSync(l3,'basura\n');
    assert.throws(()=>setRequestBudget({ total:5, perSource:5, ledgerPath:l3 }),/corrupto/);
    assert.throws(()=>readRequestLedger(join(dir)),/ilegible/);
  } finally { https.request=previous; clearRequestBudget(); rmSync(dir,{recursive:true,force:true}); }
});

test('presupuesto agotado: el verificador no produce verified y no abre conexiones',async()=>{
  const { mkdtempSync, appendFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os'); const { join } = await import('node:path');
  const { setRequestBudget, clearRequestBudget } = await import('../lib/independent-source-fetch.mjs');
  const { verifySourceObservation } = await import('../lib/independent-source-verifier.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'rr-ledger-')); const ledger = join(dir, 'l');
  for (let n=0;n<3;n++) appendFileSync(ledger,`${Date.now()}\tComedy Pass\n`);
  const previous=https.request; let connections=0; https.request=()=>{connections++;throw new Error('no debe conectar');};
  try {
    setRequestBudget({ total:3, perSource:3, ledgerPath:ledger });
    const slug='qa-comica-17-de-diciembre-1930-hrs-palermo-teatro-bar';
    const result=await verifySourceObservation({ source:'Comedy Pass', source_url:`https://comedypass.online/tienda/${slug}/`, normalized_date:'2026-12-17', normalized_time:'19:30', date_status:'inferred', source_record_id:'1145377', evidence:{ fields:{ title:{ value:'QA CÓMICA 17 DE DICIEMBRE 19:30 HRS. PALERMO TEATRO BAR' } } } },{ now:new Date('2026-12-07T23:00:00Z'), listingCache:new Map() });
    assert.notEqual(result.result,'verified');
    assert.equal(connections,0);
  } finally { https.request=previous; clearRequestBudget(); rmSync(dir,{recursive:true,force:true}); }
});

test('libro de peticiones: sin carrera entre consumidores concurrentes y sin conexión si el registro falla',async()=>{
  const { mkdtempSync, writeFileSync, rmSync, chmodSync, existsSync } = await import('node:fs');
  const { tmpdir } = await import('node:os'); const { join } = await import('node:path');
  const { setRequestBudget, clearRequestBudget, requestBudgetUsage } = await import('../lib/independent-source-fetch.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'rr-ledger-')); const ledger = join(dir, 'l');
  const previous=https.request; let connections=0;
  https.request=(url,_o,callback)=>{connections++;const r=new EventEmitter();r.end=()=>queueMicrotask(()=>{const x=new EventEmitter();x.statusCode=200;x.headers={'content-type':'text/html'};x.resume=()=>{};callback(x);x.emit('data',Buffer.from('ok'));x.emit('end');});r.destroy=()=>{};return r;};
  const resolver=async()=>[{family:4,address:'93.184.216.34'}];
  try {
    // 12 lecturas concurrentes con saldo 5: exactamente 5 conexiones, las demás agotadas
    setRequestBudget({ total:5, perSource:5, ledgerPath:ledger, minIntervalMs:0 });
    const out = await Promise.allSettled(Array.from({length:12},(_,n)=>fetchOfficialSource('Comedy Pass',`https://comedypass.online/tienda/c${n}/`,{resolver})));
    assert.equal(out.filter(x=>x.status==='fulfilled').length,5);
    assert.equal(out.filter(x=>x.status==='rejected'&&/agotado/.test(x.reason.message)).length,7);
    assert.equal(connections,5); assert.equal(requestBudgetUsage().used,5);
    assert.equal(existsSync(`${ledger}.lock`),false,'el cerrojo se libera siempre');
    // cerrojo ajeno y vivo: no se conecta
    clearRequestBudget(); const l2=join(dir,'l2'); setRequestBudget({ total:5, perSource:5, ledgerPath:l2 });
    writeFileSync(`${l2}.lock`,'');
    const before=connections;
    await assert.rejects(fetchOfficialSource('Comedy Pass','https://comedypass.online/tienda/k/',{resolver}),/Cerrojo/);
    assert.equal(connections,before); rmSync(`${l2}.lock`);
    // el registro falla (libro de solo lectura): no hay conexión
    chmodSync(l2,0o400);
    if (process.getuid?.() !== 0) {
      await assert.rejects(fetchOfficialSource('Comedy Pass','https://comedypass.online/tienda/w/',{resolver}),/No se pudo registrar/);
      assert.equal(connections,before);
    }
    // libro desaparecido o ilegible a mitad de camino: no hay conexión
    clearRequestBudget(); setRequestBudget({ total:5, perSource:5, ledgerPath:join(dir,'l3') }); rmSync(join(dir,'l3'));
    rmSync(dir,{recursive:true,force:true});
    await assert.rejects(fetchOfficialSource('Comedy Pass','https://comedypass.online/tienda/v/',{resolver}));
    assert.equal(connections,before);
  } finally { https.request=previous; clearRequestBudget(); rmSync(dir,{recursive:true,force:true}); }
});
