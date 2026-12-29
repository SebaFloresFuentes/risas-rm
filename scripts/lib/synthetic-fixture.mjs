const PRODUCTION = 'jfvvawackvodlvhrcndl';

// Solo dominios reservados por la IANA, que nunca pueden ser una ticketera, y nunca en producción.
export function isSyntheticFixture(url, supabaseUrl) {
  try {
    if (new URL(supabaseUrl).hostname.startsWith(PRODUCTION)) return false;
    return /(^|\.)(example\.(com|net|org)|example|test|invalid)$/.test(new URL(url).hostname);
  } catch { return false; }
}
