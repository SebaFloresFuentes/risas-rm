// Vista previa AISLADA con fichas sintéticas: levanta un simulador mínimo de la
// API pública de Supabase (PostgREST) en 127.0.0.1 y arranca `next dev` con
// NEXT_PUBLIC_SUPABASE_URL apuntando a él (las variables del proceso prevalecen
// sobre .env.local). No contacta staging ni producción ni usa credenciales.
//
//   node scripts/dev/synthetic-preview.mjs        (Next en :3100, simulador en :54329)
//
// Fichas:
//   /eventos/sintetica-finalizada  → terminada por hora (sin archivar): la tabla la devuelve
//   /eventos/sintetica-archivada   → archivada: la tabla no la devuelve (RLS); la RPC sí
//   /eventos/sintetica-activa      → próxima función con compra
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';

const MOCK_PORT = 54329;
const NEXT_PORT = process.env.SYNTHETIC_NEXT_PORT ?? '3100';

const santiagoDate = (offsetDays) => {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(d);
};
const base = {
  comedian: 'Comediante Sintético', venue: 'Sala de Prueba', venue_address: 'Calle Ficticia 123, Providencia',
  comuna: 'Providencia', price_from: 9000, ticket_provider: 'Boletería de prueba', ticket_url: 'https://example.test/entradas',
  image_url: null, featured: false, sold_out: false, availability_status: 'available',
  availability_verified_at: new Date().toISOString(), verified: true, updated_at: new Date().toISOString(),
};
const EVENTS = [
  { ...base, id: '00000000-0000-4000-8000-00000000f001', slug: 'sintetica-finalizada', show: 'Función de ayer (sin archivar)', event_date: santiagoDate(-1), event_time: '21:00:00', archived_at: null },
  { ...base, id: '00000000-0000-4000-8000-00000000f002', slug: 'sintetica-archivada', show: 'Función archivada', event_date: santiagoDate(-3), event_time: '20:30:00', archived_at: new Date(Date.now() - 2 * 86_400_000).toISOString(), sold_out: true, availability_status: 'sold_out' },
  { ...base, id: '00000000-0000-4000-8000-00000000f003', slug: 'sintetica-activa', show: 'Próxima función', event_date: santiagoDate(5), event_time: '21:00:00', archived_at: null },
];

function filterRows(url) {
  // RLS pública: solo verificadas y no archivadas.
  let rows = EVENTS.filter((e) => e.verified && !e.archived_at);
  for (const [k, v] of url.searchParams) {
    const m = /^(eq|neq|gte)\.(.*)$/.exec(v);
    if (!m || !(k in base || ['slug', 'id', 'event_date', 'comedian', 'verified'].includes(k))) continue;
    const [, op, raw] = m;
    rows = rows.filter((r) => {
      const val = String(r[k]);
      return op === 'eq' ? val === raw : op === 'neq' ? val !== raw : val >= raw;
    });
  }
  return rows;
}

function reply(req, res, rows) {
  const wantsObject = String(req.headers.accept ?? '').includes('vnd.pgrst.object');
  res.setHeader('content-type', 'application/json');
  res.setHeader('access-control-allow-origin', '*');
  if (!wantsObject) return res.end(JSON.stringify(rows));
  if (rows.length === 1) return res.end(JSON.stringify(rows[0]));
  res.statusCode = 406;
  res.end(JSON.stringify({ code: 'PGRST116', details: `The result contains ${rows.length} rows`, hint: null, message: 'JSON object requested, multiple (or no) rows returned' }));
}

const mock = createServer((req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${MOCK_PORT}`);
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,HEAD,OPTIONS' });
    return res.end();
  }
  if (url.pathname === '/rest/v1/events') return reply(req, res, filterRows(url));
  if (url.pathname === '/rest/v1/rpc/radarrisas_public_event_v1') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const slug = JSON.parse(body || '{}').p_slug;
      reply(req, res, EVENTS.filter((e) => e.verified && e.slug === slug));
    });
    return;
  }
  res.writeHead(url.pathname.startsWith('/auth/') ? 401 : 404, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
  res.end('{}');
});

mock.listen(MOCK_PORT, '127.0.0.1', () => {
  console.log(`Simulador sintético en http://127.0.0.1:${MOCK_PORT}`);
  const next = spawn('npx', ['next', 'dev', '-p', NEXT_PORT], {
    stdio: 'inherit',
    env: { ...process.env, NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${MOCK_PORT}`, NEXT_PUBLIC_SUPABASE_ANON_KEY: 'sintetica-sin-valor' },
  });
  const stop = () => { next.kill('SIGTERM'); mock.close(); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  next.on('exit', (code) => { mock.close(); process.exit(code ?? 0); });
});
