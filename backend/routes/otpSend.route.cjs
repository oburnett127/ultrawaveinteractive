const express = require('express');
const { getRedis } = require('../lib/redis.cjs');
const { prepareSend } = require('../utils/otpSessions.cjs');
const { sendOtpEmail } = require('../lib/sendOtpEmail.cjs');
const verifyRecaptchaToken = require('../lib/verifyRecaptchaToken.cjs');
const { uuid, SecurityError, securityHandler } = require('../lib/securityInput.cjs');
const router = express.Router();
router.post('/', securityHandler(async (req,res) => {
  const sid = uuid(req.cookies?.otp_session), nonce = uuid(req.body?.nonce);
  if (!(await verifyRecaptchaToken(req.body?.recaptchaToken,'otp')).success) throw new SecurityError('Failed reCAPTCHA verification.');
  const {session,code} = await prepareSend(await getRedis(),sid,nonce,req);
  // Cooldown and code are committed first; delivery uncertainty never restores
  // a consumed nonce or allows concurrent sends through the same cooldown.
  const response = await sendOtpEmail(session.email,code);
  if (response?.error || !response?.data?.id) throw new Error('OTP delivery unconfirmed');
  res.json({ok:true,message:'OTP sent.',cooldownRemaining:30});
}));
module.exports = router;
