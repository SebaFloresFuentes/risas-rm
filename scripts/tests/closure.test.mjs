import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { load } from 'cheerio';

const discovery = await readFile(new URL('../discover-comedypass.mjs', import.meta.url), 'utf8');
const normalizer = await readFile(new URL('../normalize-candidates.mjs', import.meta.url), 'utf8');
const geography = JSON.parse(await readFile(new URL('../../data/rm-communes.json', import.meta.url), 'utf8'));

test('geografía distingue ciudad, comuna y direcciones contradictorias', () => {
  const code = normalizer.slice(normalizer.indexOf('function normalize(value)'), normalizer.indexOf('function todayChile()')) +
    normalizer.slice(normalizer.indexOf('const communeNames'), normalizer.indexOf('function normalizeVenue')) +
    '\nglobalThis.detect = detectCommune;';
  const context = { geography };
  vm.runInNewContext(code, context);
  assert.equal(context.detect({ address: 'Seminario 614, Providencia, Santiago.' }), 'Providencia');
  assert.equal(context.detect({ address: 'Calle 1, Santiago' }), null);
  assert.equal(context.detect({ address: 'Calle 1, Providencia, Ñuñoa' }), null);
  assert.equal(Object.values(geography.provinces).flat().length, 52);
});

test('paginación recorre enlaces sin repetir productos ni páginas', async () => {
  const code = discovery.slice(discovery.indexOf('const links = new Set()'), discovery.indexOf('console.log(`Fichas encontradas:')) +
    '\nreturn { urls, listingVisited, listingFailures, listingQueue };';
  const requested = [];
  const pages = {
    'https://comedypass.online/santiago/': '<a href="/tienda/show/">Show</a>',
    'https://comedypass.online/tienda/': '<div class="product-grid-item"><a href="/tienda/show/">Show</a></div><a href="/tienda/page/2/">2</a>',
    'https://comedypass.online/tienda/page/2/': '<div class="product-grid-item"><a href="/tienda/otro/">Otro</a></div><a href="/tienda/page/2/">2</a>',
  };
  const run = vm.runInNewContext(`(async () => { ${code} })`, { load, URL, Set, LISTING_URL: 'https://comedypass.online/santiago/', MAX_LISTING_PAGES: 50, download: async url => { requested.push(url); if (!pages[url]) throw Error('unexpected URL'); return { html: pages[url] }; } });
  const result = await run();
  assert.equal(result.urls.length, 2);
  assert.equal(result.listingVisited.size, 3);
  assert.equal(result.listingFailures.length, 0);
  assert.equal(requested.length, 3);
});

test('checkpoint reanudado conserva fichas y se reemplaza de forma atómica', async () => {
  const code = discovery.slice(discovery.indexOf('let checkpoint ='), discovery.indexOf('async function processDetail')) + '\nreturn checkpoint;';
  const calls = [];
  const existing = { version: 1, events: { 'https://example.com/a': { name: 'A' } }, failures: {} };
  const run = vm.runInNewContext(`(async () => { ${code} })`, { process: { env: { COMEDYPASS_RESUME: 'true' } }, checkpointUrl: new URL('file:///tmp/checkpoint.json'), URL, readFile: async () => JSON.stringify(existing), writeFile: async (path, data) => calls.push(['write', path.href, JSON.parse(data)]), rename: async (from, to) => calls.push(['rename', from.href, to.href]) });
  const result = await run();
  assert.equal(result.events['https://example.com/a'].name, 'A');
  assert.equal(calls[0][0], 'write');
  assert.deepEqual(calls[1], ['rename', 'file:///tmp/checkpoint.json.tmp', 'file:///tmp/checkpoint.json']);
});
