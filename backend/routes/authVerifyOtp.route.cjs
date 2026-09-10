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
  const sid = uuid(req.cookies?.otp_session);
  if (typeof req.body?.code !== 'string' || !/^\d{6}$/.test(req.body.code)) throw new SecurityError('Enter the 6-digit code.');
  if (!(await verifyRecaptchaToken(req.body?.recaptchaToken,'otp')).success) throw new SecurityError('Failed reCAPTCHA verification.');
  const redis = await getRedis();
  // This deletes the ceremony atomically before any session issuance. A lost
  // response or subsequent failure requires a new password-authenticated login.
  const ceremony = await consumeOtp(redis,sid,req.body.code,req);
  const user = await prisma.user.findUnique({where:{id:ceremony.userId},select:{id:true,isActive:true,passwordHash:true}});
  if (!matchesCredential(ceremony, user)) throw new SecurityError('Account unavailable.',401);
  const token = await saveAuthSession(user.id,ceremony.epoch,redis,ceremony.credential);
  setAuthCookie(res,token);
  clearPreAuthCookie(res);
  res.json({ok:true,authenticated:true});
}));
module.exports = router;
