const { hashPassword } = require('./passwords.cjs');
const { revokeUserSessions } = require('./authSession.cjs');
const { SecurityError } = require('./securityInput.cjs');
const logger = require('./logger.cjs');
async function replacePassword(prisma, redis, user, password) {
  const passwordHash = await hashPassword(password);
  // Compare-and-swap prevents stale change/reset authority from overwriting a
  // competing credential change, and checks active immutable identity at commit.
  const updated = await prisma.user.updateMany({
    where: { id: user.id, isActive: true, passwordHash: user.passwordHash },
    data: { passwordHash, failedLoginAttempts: 0, lockoutUntil: null },
  });
  if (updated.count !== 1) throw new SecurityError('Account or credential changed. Sign in again or request a new reset link.', 409);
  // Every authorization guard compares the session fingerprint with the live
  // database credential. Redis cleanup is defense in depth, not the commit fence.
  try { await revokeUserSessions(user.id, redis); }
  catch { logger.error('Credential replaced; session cleanup unavailable'); }
}
module.exports = { replacePassword };
