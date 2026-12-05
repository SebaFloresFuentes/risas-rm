import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseClubShows } from '../lib/club-san-miguel.mjs';

const base=new URL('../../fixtures/c2-synthetic-source/',import.meta.url);
const load=async name=>JSON.parse(await readFile(new URL(name,base),'utf8'));

test('fuente sintética estática conserva identidad y fecha explícita sin secretos',async()=>{
  const [valid,conflict,missing]=await Promise.all(['valid.json','conflict.json','missing.json'].map(load));
  const [first]=parseClubShows(valid), [other]=parseClubShows(conflict);
  assert.match(first.sourceId,/^qa-sandbox-/);
  assert.equal(first.date,'2027-12-20');
  assert.equal(first.time,'20:00');
  assert.equal(other.sourceId,first.sourceId);
  assert.notEqual(other.date,first.date);
  assert.deepEqual(parseClubShows(missing),[]);
  assert.match(await readFile(new URL('robots.txt',base),'utf8'),/Disallow: \//);
  assert.match(await readFile(new URL('index.html',base),'utf8'),/noindex/);
  assert.equal(first.url,'https://radarrisas-c2-synthetic.vercel.app/ticket.html');
  assert.match(await readFile(new URL('ticket.html',base),'utf8'),/COMPRA FICTICIA/);
});
