const express = require('express');
const { getRedis } = require('../lib/redis.cjs');
const prisma = require('../lib/prisma.cjs');
const { consumeOtp } = require('../utils/otpSessions.cjs');
const { saveAuthSession } = require('../lib/authSession.cjs');
const { setAuthCookie, clearPreAuthCookie } = require('../lib/authCookies.cjs');
const verifyRecaptchaToken = require('../lib/verifyRecaptchaToken.cjs');
const { uuid, SecurityError, securityHandler } = require('../lib/securityInput.cjs');
const { matchesCredential } = require('../lib/credential.cjs');
const router = express.Router();
router.post('/', securityHandler(async (req,res) => {
  req.authOperation = 'otp_input';
  const sid = uuid(req.cookies?.otp_session);
  if (typeof req.body?.code !== 'string' || !/^\d{6}$/.test(req.body.code)) throw new SecurityError('Enter the 6-digit code.');
  req.authOperation = 'otp_recaptcha';
  const verification = await verifyRecaptchaToken(req.body?.recaptchaToken,'otp');
  if (!verification.success) throw new SecurityError(verification.error === 'verification-unavailable' ? 'Authentication service temporarily unavailable.' : 'Failed reCAPTCHA verification.', verification.error === 'verification-unavailable' ? 503 : 400);
  const redis = await getRedis();
  // This deletes the ceremony atomically before any session issuance. A lost
  // response or subsequent failure requires a new password-authenticated login.
  req.authOperation = 'otp_consume';
  const ceremony = await consumeOtp(redis,sid,req.body.code,req);
  req.authOperation = 'otp_account';
  const user = await prisma.user.findUnique({where:{id:ceremony.userId},select:{id:true,isActive:true,passwordHash:true}});
  if (!matchesCredential(ceremony, user)) throw new SecurityError('Account unavailable.',401);
  req.authOperation = 'otp_session';
  const token = await saveAuthSession(user.id,ceremony.epoch,redis,ceremony.credential);
  setAuthCookie(res,token);
  clearPreAuthCookie(res);
  res.json({ok:true,authenticated:true});
}));
module.exports = router;
