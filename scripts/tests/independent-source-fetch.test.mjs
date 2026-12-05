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
