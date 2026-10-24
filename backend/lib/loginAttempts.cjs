const { comparePassword, DUMMY_PASSWORD_HASH } = require('./passwords.cjs');
const MAX_FAILED_ATTEMPTS = 5;
const FAILURE_WINDOW_SECONDS = 15 * 60;

async function completeAttempt(prisma, checked, passwordMatches) {
  return prisma.$transaction(async tx => {
    // Locking read sees current committed state, including credential replacement.
    // Bcrypt has already completed, outside this short transaction.
    const [current] = await tx.$queryRaw`
      SELECT id, email, passwordHash, isActive, failedLoginAttempts, lockoutUntil
      FROM User WHERE id = ${checked.id} FOR UPDATE`;
    if (!current || !current.isActive || current.passwordHash !== checked.passwordHash ||
        current.email !== checked.email) return null;
    const [{ now }] = await tx.$queryRaw`SELECT UTC_TIMESTAMP(3) AS now`;
    const windowActive = current.lockoutUntil && current.lockoutUntil > now;
    const expired = current.lockoutUntil && !windowActive;
    if (!passwordMatches) {
      // Count each current-credential failure, including in-flight attempts that
      // arrive after the threshold. Never extend an already active failure window.
      const failures = Math.min((expired ? 0 : current.failedLoginAttempts) + 1, 2147483647);
      await tx.user.update({ where: { id: current.id }, data: {
        failedLoginAttempts: failures,
        lockoutUntil: windowActive ? current.lockoutUntil : failures >= MAX_FAILED_ATTEMPTS
          ? new Date(now.getTime() + FAILURE_WINDOW_SECONDS * 1000) : null,
      } });
      return null;
    }
    // Request throttles and the account lockout are independent controls.
    if (windowActive) {
      require('./logger.cjs').info('Authentication rejected', { category: 'account_locked', operation: 'login_password' });
      return null;
    }
    await tx.user.update({ where: { id: current.id }, data: { failedLoginAttempts: 0, lockoutUntil: null } });
    return current;
  }, { maxWait: 3000, timeout: 5000 });
}

async function authenticatePassword(prisma, email, password) {
  const checked = await prisma.user.findUnique({ where: { email } });
  // Unknown, inactive and locked accounts all execute exactly one comparison.
  const matches = await comparePassword(password, checked?.passwordHash || DUMMY_PASSWORD_HASH);
  if (!checked) return null;
  return completeAttempt(prisma, checked, matches);
}

module.exports = { authenticatePassword, completeAttempt, MAX_FAILED_ATTEMPTS, FAILURE_WINDOW_SECONDS };
