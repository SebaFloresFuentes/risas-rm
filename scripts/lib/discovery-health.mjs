export function assessDiscovery({ exitCode, timedOut, fresh, report }) {
  const failures = Array.isArray(report?.failures) ? report.failures.length : Number(report?.coverage?.errors ?? 0);
  const partial = failures > 0 || report?.coverage?.complete === false || report?.coverage?.paginationComplete === false;
  const usable = !timedOut && exitCode === 0 && fresh && Array.isArray(report?.events);
  return { usable, status: !usable ? 'error' : partial ? 'incomplete' : report.events.length ? 'success' : 'empty_unverified', errors: failures };
}
