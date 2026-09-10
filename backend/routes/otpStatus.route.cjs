const express = require('express');
const prisma = require('../lib/prisma.cjs');
const { getRedis } = require('../lib/redis.cjs');
const { getUserEpoch } = require('../lib/authSession.cjs');
const { getOtpSession } = require('../utils/otpSessions.cjs');
const { matchesCredential } = require('../lib/credential.cjs');
const { securityHandler, SecurityError } = require('../lib/securityInput.cjs');
const router = express.Router();
router.get('/', securityHandler(async (req, res) => {
  const redis = await getRedis();
  const ceremony = await getOtpSession(redis, req.cookies?.otp_session, req);
  const user = await prisma.user.findUnique({ where: { id: ceremony.userId }, select: { id: true, isActive: true, passwordHash: true } });
  if (!matchesCredential(ceremony, user) || ceremony.epoch !== await getUserEpoch(user.id, redis)) throw new SecurityError('Sign in again to request a code.', 401);
  const time = await redis.sendCommand(['TIME']);
  const now = Number(time[0]) * 1000 + Math.floor(Number(time[1]) / 1000);
  res.json({ ok: true, codeSent: ceremony.lastSentAt > 0, cooldownRemaining: Math.max(0, Math.ceil((ceremony.lastSentAt + 30000 - now) / 1000)) });
}));
module.exports = router;
