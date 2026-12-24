import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { fetchJson } from '../lib/http-client.mjs';
import { parseClubShows } from '../lib/club-san-miguel.mjs';
import { compareClubListing } from '../lib/independent-source-verifier.mjs';

test('cartelera HTTP controlada: lectura independiente, errores y cambios', async () => {
  let mode='ok', requests=0;
  const show={_id:'test-http-1',activo:true,titulo:'Comedia Sintética',fechaHoraISO:'2027-01-05T20:00:00',hora:'20:00',categoria:'Stand Up',urlDestino:'https://ticketealo.cl/evento/test-http-1'};
  const server=createServer((req,res)=>{
    requests++;
    if(mode==='timeout')return;
    if(mode==='error'){res.writeHead(503);res.end();return;}
    res.writeHead(200,{'content-type':'application/json'});
    res.end(mode==='invalid'?'{':JSON.stringify([{...show,...(mode==='changed'?{hora:'21:00'}:{})}]));
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const url=`http://127.0.0.1:${server.address().port}/shows`;
  try {
    const first=await fetchJson(url,{retries:0,timeoutMs:1000});
    const found=parseClubShows(first.json);
    assert.equal(found.length,1);
    const observation={source_record_id:'test-http-1',normalized_date:'2027-01-05',normalized_time:'20:00',evidence:{fields:{title:{value:'Comedia Sintética'},venue:{value:'Club San Miguel'}}}};
    const second=await fetchJson(url,{retries:0,timeoutMs:1000});
    assert.equal(compareClubListing(observation,second.json).result,'verified');
    mode='changed';const changed=await fetchJson(url,{retries:0,timeoutMs:1000});
    assert.equal(compareClubListing(observation,changed.json).result,'mismatch');
    mode='error';await assert.rejects(fetchJson(url,{retries:0,timeoutMs:1000}),/HTTP 503/);
    mode='invalid';await assert.rejects(fetchJson(url,{retries:0,timeoutMs:1000}),SyntaxError);
    mode='timeout';await assert.rejects(fetchJson(url,{retries:0,timeoutMs:30}));
    assert.equal(requests,6);
  } finally { server.closeAllConnections();await new Promise(resolve=>server.close(resolve)); }
});
