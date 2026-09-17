// Pure validation: no provider clients, dotenv, sockets, logging, or mutation.
const net = require('node:net');
class ConfigurationError extends Error {}
const PRODUCTION_ORIGINS = ['https://ultrawaveinteractive.com', 'https://www.ultrawaveinteractive.com'];
const RATE_POLICIES = ['login','logout','authMe','otpStatus','otpInit','otpSend','otpVerify','contact','leads','salesbot','salesbotInit','salesbotChallenge','blogCreate','payment','blog','list','register','registrationVerify','changePassword','authStatus','forgotPasswordEmail','forgotPasswordIp','resetPasswordIp'];
function fail(name, problem) { throw new ConfigurationError(`${name}: ${problem}`); }
function required(env, name) {
  const value = env[name];
  if (typeof value !== 'string' || !value.trim() || value !== value.trim()) fail(name, 'a nonempty value without surrounding whitespace is required');
  return value;
}
function integer(env, name, fallback, min, max) {
  const value = env[name] === undefined ? String(fallback) : env[name];
  if (typeof value !== 'string' || !/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < min || Number(value) > max) fail(name, `must be an integer from ${min} to ${max}`);
  return Number(value);
}
function localHost(host) {
  return host === 'localhost' || host.endsWith('.localhost') || host === '[::1]' || host === '::1' || host === '[::]' || host === '0.0.0.0' || /^127\./.test(host) || host.endsWith('.local');
}
function parseUrl(env, name, protocols) {
  let url;
  try { url = new URL(required(env, name)); } catch { fail(name, 'must be a valid URL'); }
  if (!protocols.includes(url.protocol) || !url.hostname || url.hash) fail(name, 'URL protocol, host, or fragment is invalid');
  return url;
}
function origin(env, name, production, internal = false) {
  const url = parseUrl(env, name, ['https:', 'http:']);
  if (url.username || url.password || url.pathname !== '/' || url.search) fail(name, 'must be an origin without credentials, path, query, or fragment');
  if (production && (localHost(url.hostname) || (!internal && url.protocol !== 'https:'))) fail(name, 'production requires a non-local HTTPS origin (private internal services may use HTTP)');
  return url.origin;
}
function mailbox(env, name, displayName = false) {
  const value = required(env, name);
  const address = displayName && /^[^<>\r\n]+ <[^<>]+>$/.test(value) ? value.slice(value.indexOf('<') + 1, -1) : value;
  if (!/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,}$/.test(address) || /[\r\n]/.test(value)) fail(name, 'must be a valid mailbox');
}
function validateStartupConfig(env = process.env) {
  if (!['development', 'test', 'production'].includes(env.NODE_ENV)) fail('NODE_ENV', 'must be development, test, or production');
  const production = env.NODE_ENV === 'production';
  const port = integer(env, 'PORT', 8080, 1, 65535);
  const db = parseUrl(env, 'DATABASE_URL', ['mysql:']);
  if (!db.username || !/^\/[A-Za-z0-9_-]+$/.test(db.pathname)) fail('DATABASE_URL', 'must select a MySQL user and database');
  const redis = parseUrl(env, 'REDIS_URL', ['redis:', 'rediss:']);
  if (db.port === '0') fail('DATABASE_URL', 'port must be between 1 and 65535');
  if (redis.port === '0') fail('REDIS_URL', 'port must be between 1 and 65535');
  if (!/^\/(?:\d+)?$/.test(redis.pathname || '/') || redis.search) fail('REDIS_URL', 'must select a numeric Redis database without query parameters');
  if (production && (localHost(db.hostname) || db.searchParams.has('socket') || localHost(redis.hostname))) fail('DATABASE_URL/REDIS_URL', 'production dependencies must not use local development endpoints');
  if (Buffer.byteLength(required(env, 'JWT_SECRET'), 'utf8') < 32) fail('JWT_SECRET', 'must contain at least 32 bytes of independently generated secret material');
  required(env, 'RECAPTCHA_SECRET_KEY');
  const hosts = required(env, 'RECAPTCHA_ALLOWED_HOSTNAMES').split(',').map(h => h.trim());
  if (hosts.some(h => h.length > 253 || !h.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) || (production && (localHost(h) || net.isIP(h) || !h.includes('.'))))) fail('RECAPTCHA_ALLOWED_HOSTNAMES', 'must be exact lowercase DNS hostnames, without schemes, ports, wildcards, or production local hosts');
  if (env.RECAPTCHA_MIN_SCORE !== undefined && (!/^(?:0\.\d+|1(?:\.0+)?)$/.test(env.RECAPTCHA_MIN_SCORE) || Number(env.RECAPTCHA_MIN_SCORE) < 0.5 || Number(env.RECAPTCHA_MIN_SCORE) > 1)) fail('RECAPTCHA_MIN_SCORE', 'must be a decimal between 0.5 and 1');
  // These features are always mounted; no pretend feature-disable switches.
  for (const name of ['RESEND_API_KEY','SQUARE_ACCESS_TOKEN','SQUARE_WEBHOOK_SIGNATURE_KEY','OPENAI_API_KEY','LEADS_API_TOKEN']) required(env, name);
  mailbox(env, 'EMAIL_FROM'); mailbox(env, 'SALES_TEAM_EMAIL');
  if (env.RESEND_FROM_EMAIL !== undefined) mailbox(env, 'RESEND_FROM_EMAIL', true);
  if (!/^[a-fA-F0-9]{64}$/.test(required(env, 'PAYMENT_DATA_KEY'))) fail('PAYMENT_DATA_KEY', 'must contain exactly 64 hexadecimal characters');
  const frontendOrigin = origin(env, 'FRONTEND_URL', production);
  if (production && !PRODUCTION_ORIGINS.includes(frontendOrigin)) fail('FRONTEND_URL', 'must match the currently deployed production origin allowlist');
  if (!hosts.includes(new URL(frontendOrigin).hostname)) fail('RECAPTCHA_ALLOWED_HOSTNAMES', 'must include the FRONTEND_URL hostname');
  // One trusted hop; FRONTEND_URL selects the single browser CORS/CSRF origin.
  // Reject misleading legacy settings instead of silently ignoring them.
  for (const name of ['TRUST_PROXY','CORS_ORIGIN','REDIS_HOST','REDIS_PORT','REDIS_PASSWORD','REDIS_USE_TLS','SQUARE_VERSION']) {
    if (env[name] !== undefined) fail(name, 'obsolete setting; see the release configuration contract');
  }
  if (env.OPENAI_MODEL !== undefined) required(env, 'OPENAI_MODEL');
  integer(env, 'AI_COST_TTL_SECONDS', 90000, 86400, 604800);
  for (const name of ['AI_DAILY_BUDGET_CENTS','AI_IP_DAILY_BUDGET_CENTS','AI_USER_DAILY_BUDGET_CENTS']) integer(env, name, 0, 0, 100000000);
  if (['AI_DAILY_BUDGET_CENTS','AI_IP_DAILY_BUDGET_CENTS','AI_USER_DAILY_BUDGET_CENTS'].some(name => Number(env[name]) > 0)) {
    const model = required(env, 'OPENAI_MODEL');
    if (!Object.hasOwn(require('./aiCost.cjs').MODEL_PRICING_PER_1M, model)) fail('OPENAI_MODEL', 'enabled cost limits require a model present in the existing pricing table');
  }
  integer(env, 'SLOW_REQUEST_MS', 1000, 1, 300000);
  if (env.LOG_LEVEL !== undefined && !['error','warn','info','http','verbose','debug','silly'].includes(env.LOG_LEVEL)) fail('LOG_LEVEL', 'invalid logging level');
  if (env.CSP_REPORT_ONLY !== undefined && !['true','false'].includes(env.CSP_REPORT_ONLY)) fail('CSP_REPORT_ONLY', 'must be true or false');
  const rateKeys = new Set();
  for (const name of RATE_POLICIES) {
    for (const [suffix, max] of [['LIMIT',10000],['WINDOW',604800]]) {
      const key = `RL_${name.toUpperCase()}_${suffix}`; rateKeys.add(key);
      if (env[key] !== undefined) integer(env, key, 1, 1, max);
    }
  }
  for (const key of Object.keys(env)) if (key.startsWith('RL_') && !rateKeys.has(key)) fail('RL_*', 'unknown rate-limit setting');
  return Object.freeze({ port, production, frontendOrigin });
}
module.exports = { validateStartupConfig, ConfigurationError, PRODUCTION_ORIGINS, RATE_POLICIES, origin };
