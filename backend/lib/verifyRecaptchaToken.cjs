const logger = require('./logger.cjs');
const ACTIONS = new Set(['login','otp','register','contact_form','payment','forgot_password','change_password','reset_password']);
function makeVerifier({ fetchImpl = (...args) => fetch(...args), env = process.env, timeoutMs = 5000 } = {}) {
  return async function verifyRecaptchaToken(token, expectedAction) {
    const failure = { success: false, error: 'verification-failed' };
    const unavailable = (errorCode) => {
      logger.warn('Verification dependency unavailable', { category: 'recaptcha_unavailable', operation: expectedAction, errorCode });
      return { success: false, error: 'verification-unavailable' };
    };
    if (typeof token !== 'string' || !token.length || token.length > 8192 || !ACTIONS.has(expectedAction)) return failure;
    const secret = env.RECAPTCHA_SECRET_KEY;
    const threshold = env.RECAPTCHA_MIN_SCORE === undefined ? 0.5 : Number(env.RECAPTCHA_MIN_SCORE);
    const configured = env.RECAPTCHA_ALLOWED_HOSTNAMES;
    if (configured !== undefined && typeof configured !== 'string') return unavailable('configuration');
    const hosts = configured === undefined ? ['ultrawaveinteractive.com','www.ultrawaveinteractive.com'] : configured.split(',').map(h=>h.trim());
    if (typeof secret !== 'string' || !secret.length || !Number.isFinite(threshold) || threshold < 0.5 || threshold > 1 ||
        !hosts.length || hosts.some(h=>!h || !/^[a-z0-9.-]+$/.test(h) || h.includes('*') || (env.NODE_ENV === 'production' && ['localhost','127.0.0.1'].includes(h)))) return unavailable('configuration');
    try {
      const response = await fetchImpl('https://www.google.com/recaptcha/api/siteverify', {
        method: 'POST', headers: {'Content-Type':'application/x-www-form-urlencoded'},
        body: new URLSearchParams({secret,response:token}).toString(), signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) return unavailable('provider_http');
      const data = await response.json();
      if (data?.['error-codes']?.some?.(code => ['missing-input-secret', 'invalid-input-secret', 'internal-error'].includes(code))) return unavailable('provider_configuration');
      if (!data || typeof data !== 'object' || Array.isArray(data) || data.success !== true || data.action !== expectedAction ||
          typeof data.score !== 'number' || !Number.isFinite(data.score) || data.score < threshold || data.score > 1 ||
          typeof data.hostname !== 'string' || !hosts.includes(data.hostname)) {
        const errorCode = data?.success !== true ? 'token_rejected' : data.action !== expectedAction ? 'action_mismatch' : !hosts.includes(data.hostname) ? 'hostname_mismatch' : 'score_rejected';
        logger.info('Verification rejected', { category: 'recaptcha_rejected', operation: expectedAction, errorCode });
        return failure;
      }
      return {success:true,action:data.action,score:data.score,hostname:data.hostname};
    } catch { return unavailable('provider_transport_or_json'); }
  };
}
module.exports = makeVerifier();
module.exports.makeVerifier = makeVerifier;
