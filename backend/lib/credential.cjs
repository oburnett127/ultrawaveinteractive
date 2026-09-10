const { createHash } = require('node:crypto');
// Internal only: bind authority to the exact salted hash actually verified at login.
function credentialFingerprint(passwordHash) {
  if (typeof passwordHash !== 'string' || !passwordHash.length) throw new Error('Credential unavailable');
  return createHash('sha256').update(passwordHash).digest('hex');
}
function validFingerprint(value) { return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value); }
function matchesCredential(authority, user) {
  return Boolean(user?.isActive && validFingerprint(authority?.credential) && authority.credential === credentialFingerprint(user.passwordHash));
}
module.exports = { credentialFingerprint, validFingerprint, matchesCredential };
