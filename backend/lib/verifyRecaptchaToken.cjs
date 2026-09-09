const ACTIONS = new Set(['login','otp','register','contact_form','payment','forgot_password','change_password','reset_password']);
function makeVerifier({ fetchImpl = (...args) => fetch(...args), env = process.env, timeoutMs = 5000 } = {}) {
  return async function verifyRecaptchaToken(token, expectedAction) {
    const failure = { success: false, error: 'verification-failed' };
    if (typeof token !== 'string' || !token.length || token.length > 8192 || !ACTIONS.has(expectedAction)) return failure;
    const secret = env.RECAPTCHA_SECRET_KEY;
    const threshold = env.RECAPTCHA_MIN_SCORE === undefined ? 0.5 : Number(env.RECAPTCHA_MIN_SCORE);
    const configured = env.RECAPTCHA_ALLOWED_HOSTNAMES;
    if (configured !== undefined && typeof configured !== 'string') return failure;
    const hosts = configured === undefined ? ['ultrawaveinteractive.com','www.ultrawaveinteractive.com'] : configured.split(',').map(h=>h.trim());
    if (typeof secret !== 'string' || !secret.length || !Number.isFinite(threshold) || threshold < 0.5 || threshold > 1 ||
        !hosts.length || hosts.some(h=>!h || !/^[a-z0-9.-]+$/.test(h) || h.includes('*') || (env.NODE_ENV === 'production' && ['localhost','127.0.0.1'].includes(h)))) return failure;
    try {
      const response = await fetchImpl('https://www.google.com/recaptcha/api/siteverify', {
        method: 'POST', headers: {'Content-Type':'application/x-www-form-urlencoded'},
        body: new URLSearchParams({secret,response:token}).toString(), signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) return failure;
      const data = await response.json();
      if (!data || typeof data !== 'object' || Array.isArray(data) || data.success !== true || data.action !== expectedAction ||
          typeof data.score !== 'number' || !Number.isFinite(data.score) || data.score < threshold || data.score > 1 ||
          typeof data.hostname !== 'string' || !hosts.includes(data.hostname)) return failure;
      return {success:true,action:data.action,score:data.score,hostname:data.hostname};
    } catch { return failure; }
  };
}
module.exports = makeVerifier();
module.exports.makeVerifier = makeVerifier;
