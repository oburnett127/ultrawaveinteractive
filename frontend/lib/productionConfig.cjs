// Server/build-only configuration. Never import this module from a client component.
function validateFrontendConfig(env = process.env) {
  const production = env.NODE_ENV === 'production';
  function fail(name, reason) { throw new Error(`${name}: ${reason}`); }
  function value(name, fallback) {
    const result = env[name] === undefined && !production ? fallback : env[name];
    if (typeof result !== 'string' || !result.trim() || result !== result.trim()) fail(name, 'a nonempty value is required');
    return result;
  }
  function origin(name, internal, fallback) {
    let url;
    try { url = new URL(value(name, fallback)); } catch { fail(name, 'must be a valid origin'); }
    if (!['http:','https:'].includes(url.protocol) || !url.hostname || url.username || url.password || url.pathname !== '/' || url.search || url.hash) fail(name, 'must be an HTTP(S) origin without credentials, path, query, or fragment');
    const local = url.hostname === 'localhost' || url.hostname.endsWith('.localhost') || url.hostname.endsWith('.local') || ['[::1]','[::]','0.0.0.0'].includes(url.hostname) || /^127\./.test(url.hostname);
    if (production && (local || (!internal && url.protocol !== 'https:'))) fail(name, 'production must use a non-local origin; public origins require HTTPS');
    return url.origin;
  }
  if (env.NODE_ENV !== undefined && !['production','development','test'].includes(env.NODE_ENV)) fail('NODE_ENV', 'invalid environment');
  const backendOrigin = origin('BACKEND_INTERNAL_URL', true, 'http://localhost:8080');
  const siteOrigin = origin('NEXT_PUBLIC_SITE_URL', false, 'http://localhost:3000');
  for (const name of ['NEXT_PUBLIC_RECAPTCHA_SITE_KEY','NEXT_PUBLIC_SQUARE_APPLICATION_ID','NEXT_PUBLIC_SQUARE_LOCATION_ID']) {
    const text = value(name, 'synthetic-development-only');
    if (!/^[A-Za-z0-9_-]+$/.test(text)) fail(name, 'must be a public provider identifier');
  }
  // Browser API calls are relative /api; this private origin drives the rewrite
  // and server-side blog reads. Reject obsolete URL knobs rather than ignore them.
  for (const name of ['NEXT_PUBLIC_BACKEND_URL','NEXT_PUBLIC_API_URL','NEXT_PUBLIC_API_BASE_URL','NEXT_PUBLIC_ENV']) if (env[name] !== undefined) fail(name, 'obsolete; use the documented same-origin API contract');
  const allowedPublic = new Set(['NEXT_PUBLIC_SITE_URL','NEXT_PUBLIC_RECAPTCHA_SITE_KEY','NEXT_PUBLIC_SQUARE_APPLICATION_ID','NEXT_PUBLIC_SQUARE_LOCATION_ID']);
  for (const name of Object.keys(env)) if (name.startsWith('NEXT_PUBLIC_') && !allowedPublic.has(name)) fail('NEXT_PUBLIC_*', 'unrecognized public setting; backend secrets must never be public');
  return { backendOrigin, siteOrigin };
}
module.exports = { validateFrontendConfig };
