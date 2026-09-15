const express = require('express');
const prisma = require('../lib/prisma.cjs');
const { getRedis } = require('../lib/redis.cjs');
const { completeRegistration } = require('../lib/pendingRegistration.cjs');
const { clearRegistrationCookie } = require('../lib/authCookies.cjs');
const { email, SecurityError, securityHandler } = require('../lib/securityInput.cjs');
const verifyRecaptcha = require('../lib/verifyRecaptchaToken.cjs');
const router = express.Router();
router.post('/', securityHandler(async (req, res) => {
  const address = email(req.body?.emailText);
  if (!(await verifyRecaptcha(req.body?.recaptchaToken, 'register')).success) throw new SecurityError('Unable to verify this request. Please try again.');
  await completeRegistration(await getRedis(), prisma, req.cookies?.registration_session, req.body?.code, address);
  clearRegistrationCookie(res);
  res.json({ ok: true, message: 'Email verified. Continue to sign in or use password recovery if needed.' });
}));
module.exports = router;
