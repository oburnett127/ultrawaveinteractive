class SecurityError extends Error {
  constructor(message, status = 400, retryAfter = 0) { super(message); this.status = status; this.retryAfter = retryAfter; }
}
function email(value) {
  if (typeof value !== 'string' || value.length > 254) throw new SecurityError('Invalid email.');
  const normalized = value.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) throw new SecurityError('Invalid email.');
  return normalized;
}
function uuid(value) {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) throw new SecurityError('Invalid session or request token.', 401);
  return value;
}
function userId(value) {
  if (!Number.isSafeInteger(value) || value <= 0) throw new SecurityError('Invalid identity.', 401);
  return value;
}
function securityHandler(fn) {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    try { await fn(req, res); }
    catch (error) {
      if (error instanceof SecurityError) {
        if (error.retryAfter) res.setHeader('Retry-After', String(error.retryAfter));
        return res.status(error.status).json({ ok: false, error: error.message });
      }
      require('./logger.cjs').error('Security operation unavailable', { category: 'authentication_unavailable', operation: req.authOperation || 'security_operation' });
      return res.status(503).json({ ok: false, error: 'Authentication service temporarily unavailable.' });
    }
  };
}
module.exports = { email, uuid, userId, SecurityError, securityHandler };
