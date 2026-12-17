import { appendFileSync, closeSync, openSync, readFileSync, unlinkSync } from 'node:fs';
import https from 'node:https';
import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';

const HOSTS = Object.freeze({ Ticketplus:'ticketplus.cl', PuntoTicket:'puntoticket.com', 'Comedy Pass':'comedypass.online', 'Club San Miguel':'elclubsanmiguel.com', Ticketealo:'ticketealo.cl', 'Palermo Teatro Bar':'palermoteatrobar.cl' });
export const COMEDYPASS_STORE_API_PATH='/wp-json/wc/store/v1/products';
export function allowedSourceUrl(source, input) {
  let url;
  try { url = new URL(input); } catch { throw new Error('URL inválida'); }
  const host = url.hostname.toLowerCase().replace(/^www\./,'');
  const clubApi = source==='Club San Miguel' && host==='linktree-premium-production.up.railway.app' && url.pathname==='/api/shows' && !url.search;
  const palermoPage = source==='Palermo Teatro Bar' && host==='palermoteatrobar.cl' && url.pathname==='/' && /^\?page=([1-9]|[1-9][0-9]|100)$/.test(url.search);
  // Comedy Pass Store API: one exact public path, query limited to numeric
  // product IDs (max 20) and a matching per_page; nothing else under /wp-json.
  const comedyApi = source==='Comedy Pass' && host==='comedypass.online' && url.pathname===COMEDYPASS_STORE_API_PATH && /^\?include=\d{1,12}(,\d{1,12}){0,19}&per_page=([1-9]|1\d|20)$/.test(url.search);
  if (source==='Comedy Pass' && /^\/(wp-json|wp-admin|wp-login|xmlrpc)/i.test(url.pathname) && !comedyApi) throw new Error('Destino no permitido');
  if (!HOSTS[source] || url.protocol!=='https:' || url.username || url.password || url.port || (host!==HOSTS[source] && !clubApi) || url.hash || (url.search && !palermoPage && !comedyApi)) throw new Error('Destino no autorizado');
  return url;
}

// Only globally routable IPv4 addresses are allowed. IPv6 is never dialled.
export function publicIpv4(ip) {
  if (isIP(ip)!==4) return false;
  const [a,b,c] = ip.split('.').map(Number);
  if (a===0 || a===10 || a===127 || a>=224 || (a===100 && b>=64 && b<=127) || (a===169 && b===254) || (a===172 && b>=16 && b<=31) || (a===192 && (b===168 || b===0 || (b===88 && c===99))) || (a===198 && (b===18 || b===19 || (b===51 && c===100))) || (a===203 && b===0 && c===113)) return false;
  return true;
}

export async function resolveOfficialIpv4(host, resolver=dnsLookup, timeoutMs=10000) {
  let timer;
  const records = await Promise.race([resolver(host,{all:true,verbatim:true}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Tiempo DNS agotado')),timeoutMs);})]).finally(()=>clearTimeout(timer));
  const ipv4 = records.filter(x=>x.family===4).map(x=>x.address);
  if (!ipv4.length || ipv4.some(x=>!publicIpv4(x))) throw new Error('DNS no público o sin IPv4');
  return ipv4[0];
}

// Presupuesto EFECTIVO de peticiones (cada salto de redirección cuenta como una). Estado del proceso respaldado
// por un LIBRO DE CUENTAS en disco (una línea «<ms>\t<fuente>» por petición, añadida de forma síncrona ANTES de
// conectar): el consumo sobrevive a hijos terminados por tiempo o error y a reanudaciones del mismo lote, y nunca se
// recupera. Si el libro no se puede leer o escribir, no se hace ninguna petición. Sin configurar no limita (uso local).
export const REQUEST_BUDGET_HARD = Object.freeze({ total: 100, perSource: 40 });
let requestBudget = null;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export function readRequestLedger(ledgerPath) {
  let text = '';
  try { text = readFileSync(ledgerPath, 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw new Error('Libro de peticiones ilegible'); }
  const bySource = {}; const lastBySource = {}; let used = 0;
  for (const line of text.split('\n')) {
    if (!line) continue;
    const [ts, source] = line.split('\t');
    if (!/^\d{10,}$/.test(ts ?? '') || !source) throw new Error('Libro de peticiones corrupto');
    used++; bySource[source] = (bySource[source] ?? 0) + 1; lastBySource[source] = Math.max(lastBySource[source] ?? 0, Number(ts));
  }
  return { used, bySource, lastBySource };
}
export function setRequestBudget({ total, perSource, ledgerPath, minIntervalMs = 0 } = {}) {
  if (!Number.isInteger(total) || total < 1 || total > REQUEST_BUDGET_HARD.total || !Number.isInteger(perSource) || perSource < 1 || perSource > REQUEST_BUDGET_HARD.perSource) throw new Error('Presupuesto de peticiones fuera de rango');
  if (typeof ledgerPath !== 'string' || !ledgerPath) throw new Error('Libro de peticiones requerido');
  if (!Number.isInteger(minIntervalMs) || minIntervalMs < 0 || minIntervalMs > 60_000) throw new Error('Intervalo mínimo fuera de rango');
  appendFileSync(ledgerPath, '', { mode: 0o600 }); readRequestLedger(ledgerPath);
  requestBudget = { total, perSource, ledgerPath, minIntervalMs, exhausted: null };
}
export function clearRequestBudget() { requestBudget = null; }
export function requestBudgetUsage() {
  if (!requestBudget) return null;
  const { used, bySource } = readRequestLedger(requestBudget.ledgerPath);
  return { total: requestBudget.total, perSource: requestBudget.perSource, used, bySource, exhausted: requestBudget.exhausted };
}
// Sección crítica «leer, comprobar y anotar» SIN esperas dentro: exclusión mutua entre procesos con un archivo de
// cerrojo creado de forma exclusiva (`wx`). Si el cerrojo no se obtiene en ~2 s (o queda uno huérfano) no se hace la
// petición (cierre seguro); nunca se roba un cerrojo ajeno. El lote ya es secuencial (un hijo a la vez bajo el
// cerrojo del lote); esto garantiza además que dos consumidores no gasten el mismo saldo.
async function withLedgerLock(ledgerPath, fn) {
  const lockPath = `${ledgerPath}.lock`; let fd = null;
  for (let attempt = 0; attempt < 40 && fd === null; attempt++) {
    try { fd = openSync(lockPath, 'wx', 0o600); }
    catch (error) { if (error.code !== 'EEXIST') throw new Error('Cerrojo del libro de peticiones no disponible'); await sleep(50); }
  }
  if (fd === null) throw new Error('Cerrojo del libro de peticiones ocupado');
  try { return fn(); } finally { closeSync(fd); try { unlinkSync(lockPath); } catch { /* ya retirado */ } }
}
async function spendRequest(key) {
  if (!requestBudget) return;
  const k = String(key ?? 'unknown').replace(/[\t\n]/g, ' ');
  for (;;) {
    const wait = await withLedgerLock(requestBudget.ledgerPath, () => {
      const { used, bySource, lastBySource } = readRequestLedger(requestBudget.ledgerPath);
      if (used >= requestBudget.total) { requestBudget.exhausted ??= 'total'; throw new Error('Presupuesto de peticiones agotado'); }
      if ((bySource[k] ?? 0) >= requestBudget.perSource) { requestBudget.exhausted ??= `fuente:${k}`; throw new Error('Presupuesto de peticiones agotado'); }
      // Ritmo: nunca dos peticiones a la misma fuente con menos del intervalo aprobado (también entre procesos hijos).
      const pending = (lastBySource[k] ?? 0) + requestBudget.minIntervalMs - Date.now();
      if (pending > 0) return pending;
      try { appendFileSync(requestBudget.ledgerPath, `${Date.now()}\t${k}\n`, { mode: 0o600 }); }
      catch { throw new Error('No se pudo registrar el consumo de peticiones'); }
      return 0;
    });
    if (wait <= 0) return; // anotado: recién ahora se puede conectar
    await sleep(wait);     // la espera ocurre FUERA del cerrojo y se vuelve a comprobar todo
  }
}

async function fetchValidatedSource(input, validate, options={}) {
  const maxBytes=options.maxBytes ?? 1_500_000, timeoutMs=options.timeoutMs ?? 10000, maxRedirects=options.maxRedirects ?? 2;
  if (!Number.isInteger(maxBytes) || maxBytes<1 || maxBytes>2_000_000 || !Number.isInteger(timeoutMs) || timeoutMs<1 || timeoutMs>15000 || !Number.isInteger(maxRedirects) || maxRedirects<0 || maxRedirects>2) throw new Error('Límites inválidos');
  let url=validate(input);
  for (let redirects=0; redirects<=maxRedirects; redirects++) {
    await spendRequest(options.budgetKey);
    const address=await resolveOfficialIpv4(url.hostname,options.resolver,timeoutMs);
    const response=await new Promise((resolve,reject)=>{
      let done=false, size=0; const chunks=[];
      const finish=(error,value)=>{if(done)return;done=true;clearTimeout(timer);if(error)reject(error);else resolve(value);};
      const req=https.request(url,{method:'GET',family:4,autoSelectFamily:false,lookup:(_host,_opts,cb)=>cb(null,address,4),headers:{accept:'text/html, application/json','user-agent':'RadarRisasVerifier/1.0'}},res=>{
        const status=res.statusCode ?? 0;
        if (status>=300 && status<400) { const location=res.headers.location; res.resume(); finish(null,{status,location}); return; }
        if (status!==200) { res.resume(); finish(new Error(`HTTP ${status}`)); return; }
        const type=String(res.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
        if (!['text/html','application/json','application/ld+json'].includes(type)) { res.resume(); finish(new Error('Tipo de respuesta no permitido')); return; }
        if (Number(res.headers['content-length'])>maxBytes) { res.destroy(); finish(new Error('Respuesta demasiado grande')); return; }
        res.on('data',chunk=>{size+=chunk.length;if(size>maxBytes){res.destroy();finish(new Error('Respuesta demasiado grande'));}else chunks.push(chunk);});
        res.on('end',()=>finish(null,{status,type,body:Buffer.concat(chunks).toString('utf8')}));
        res.on('error',error=>finish(error));
      });
      const timer=setTimeout(()=>{req.destroy();finish(new Error('Tiempo de espera agotado'));},timeoutMs);
      req.on('error',error=>finish(error)); req.end();
    });
    if (response.status>=300 && response.status<400) {
      if (!response.location || redirects===maxRedirects) throw new Error('Redirección no permitida');
      url=validate(new URL(response.location,url).href);
      continue;
    }
    return {...response,fetchedUrl:url.href};
  }
  throw new Error('Demasiadas redirecciones');
}

export async function fetchOfficialSource(source, input, options={}) {
  return fetchValidatedSource(input,value=>allowedSourceUrl(source,value),{...options,budgetKey:source});
}

// This host is a separate, synthetic-only Vercel project. It is never added to
// the official-source map, and requires an explicit staging identity and an
// exact path; transport, DNS and redirect checks remain the same as above.
export function allowedStagingSyntheticUrl(input, project) {
  let url;
  try { url=new URL(input); } catch { throw new Error('URL sintética inválida'); }
  if(project!=='stckxqupsgcaifpwpshv' || url.protocol!=='https:' || url.hostname!=='radarrisas-c2-synthetic.vercel.app' || url.username || url.password || url.port || url.search || url.hash || !['/valid.json','/conflict.json','/missing.json','/ticket.html'].includes(url.pathname)) throw new Error('Destino sintético no autorizado');
  return url;
}

export async function fetchStagingSyntheticSource(input, project, options={}) {
  return fetchValidatedSource(input,value=>allowedStagingSyntheticUrl(value,project),{...options,budgetKey:'synthetic'});
}
