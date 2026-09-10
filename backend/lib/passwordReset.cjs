const { randomBytes, createHash } = require('node:crypto');
const { userId, SecurityError } = require('./securityInput.cjs');
const { credentialFingerprint, validFingerprint } = require('./credential.cjs');
const RESET_TTL_SECONDS = 1800;
const invalid = () => new SecurityError('This reset link is invalid, expired, or already used. Request a new link.');
function resetKey(token) {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) throw invalid();
  return `passwordReset:v2:${createHash('sha256').update(token).digest('hex')}`;
}
function createResetToken() { return randomBytes(32).toString('hex'); }
async function storeResetToken(redis, token, user) {
  const stored = await redis.set(resetKey(token), JSON.stringify({ userId: userId(user.id), credential: credentialFingerprint(user.passwordHash) }), { EX: RESET_TTL_SECONDS, NX: true });
  if (stored !== 'OK') throw new Error('Reset authority unavailable');
}
// A failed/uncertain database result never restores consumed authority.
async function consumeResetToken(redis, token) {
  const raw = await redis.eval("local v = redis.call('GET', KEYS[1]); if v then redis.call('DEL', KEYS[1]) end; return v", { keys: [resetKey(token)], arguments: [] });
  if (!raw) throw invalid();
  let authority;
  try { authority = JSON.parse(raw); userId(authority.userId); } catch { throw invalid(); }
  if (!validFingerprint(authority.credential)) throw invalid();
  return authority;
}
module.exports = { RESET_TTL_SECONDS, resetKey, createResetToken, storeResetToken, consumeResetToken, invalid };
