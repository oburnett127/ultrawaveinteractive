const cors = require('cors');
const { origin, PRODUCTION_ORIGINS, ConfigurationError } = require('./startupConfig.cjs');

// One configured browser application, shared by CORS and request enforcement.
function browserOrigins(env = process.env) {
  const production = env.NODE_ENV === 'production';
  const configured = origin({ ...env, FRONTEND_URL: env.FRONTEND_URL ?? (production ? undefined : 'http://localhost:3000') }, 'FRONTEND_URL', production);
  if (production && !PRODUCTION_ORIGINS.includes(configured)) throw new ConfigurationError('FRONTEND_URL: unsupported production application origin');
  return Object.freeze([configured]);
}

// Origin headers use serialized origin syntax, never URL paths or credentials.
function parseOrigin(value) {
  if (typeof value !== 'string' || value === 'null') return null;
  try {
    const parsed = new URL(value);
    return ['https:', 'http:'].includes(parsed.protocol) && parsed.origin === value ? parsed.origin : null;
  } catch { return null; }
}
const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
// These public/token routes do not derive authority from browser cookies.
// Square is mounted separately, before this guard and before JSON parsing.
const EXEMPT = new Set(['/api/contact', '/api/leads', '/api/salesbot', '/api/salesbot/init', '/api/salesbot/challenge']);
function makeBrowserSecurity(env = process.env) {
  const allowed = new Set(browserOrigins(env));
  const approved = value => allowed.has(parseOrigin(value));
  const corsMiddleware = cors({
    origin(value, callback) { callback(null, approved(value)); },
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'X-Salesbot-Session', 'X-Salesbot-Token'],
    optionsSuccessStatus: 204,
  });
  return {
    cors(req, res, next) {
      // Include denied/absent origins so caches cannot reuse an approved response.
      res.vary('Origin');
      corsMiddleware(req, res, () => req.method === 'OPTIONS' ? res.status(204).end() : next());
    },
    csrf(req, res, next) {
      const path = req.path.replace(/\/+$/, '').toLowerCase();
      if (!UNSAFE.has(req.method) || EXEMPT.has(path)) return next();
      const site = req.get('Sec-Fetch-Site');
      if (!approved(req.get('Origin')) || (site !== undefined && !['same-origin', 'same-site'].includes(site))) {
        return res.status(403).set('Cache-Control', 'private, no-store').json({ code: 'CSRF_ORIGIN_REJECTED', error: 'Request origin rejected.' });
      }
      return next();
    },
  };
}
module.exports = { browserOrigins, parseOrigin, makeBrowserSecurity };
