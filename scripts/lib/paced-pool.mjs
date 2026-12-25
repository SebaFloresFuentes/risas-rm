// Cola con concurrencia limitada, ritmo mínimo entre solicitudes y presupuesto de tiempo.
// Nunca omite en silencio: lo que no alcanza a procesarse se devuelve como pendiente.
export async function runPacedPool(items, worker, {
  concurrency = 3, minIntervalMs = 300, deadline = Infinity, now = Date.now,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
} = {}) {
  let next = 0;
  let nextStart = 0;
  let limit = concurrency;
  let interval = minIntervalMs;
  let stopReason = null;
  const control = {
    // La fuente pide calma: una solicitud a la vez y el doble de pausa.
    slowDown() { limit = 1; interval = Math.min(Math.max(interval, 500) * 2, 5000); },
    stop(reason) { stopReason ??= reason; },
  };
  async function lane(id) {
    while (!stopReason && next < items.length && id < limit) {
      if (now() >= deadline) { control.stop('time_budget'); break; }
      const item = items[next++];
      const start = Math.max(now(), nextStart);
      nextStart = start + interval;
      if (start > now()) await sleep(start - now());
      await worker(item, control);
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, (_, id) => lane(id)));
  return { pending: items.slice(next), stopReason: next < items.length ? stopReason ?? 'time_budget' : stopReason };
}
